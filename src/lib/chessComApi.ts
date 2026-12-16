import type { ChessComGame, GameOutcome, GameSummaryItem, PlayerColor, TimeClass } from '../types/chess';

const API_BASE = 'https://api.chess.com/pub/player';
const SUPPORTED_TIME_CLASSES = new Set<TimeClass>(['bullet', 'blitz', 'rapid', 'daily']);

export type ApiErrorKind = 'not_found' | 'rate_limited' | 'network' | 'no_games' | 'invalid';

export class ChessComApiError extends Error {
  kind: ApiErrorKind;
  status?: number;

  constructor(kind: ApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'ChessComApiError';
    this.kind = kind;
    this.status = status;
  }
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function formatTimeControl(tc: string, timeClass: TimeClass): string {
  if (timeClass === 'daily') {
    const parts = tc.split('/');
    const seconds = Number(parts[parts.length - 1]);
    if (!Number.isFinite(seconds) || seconds <= 0) return 'Daily';
    const days = Math.round(seconds / 86400);
    return days === 1 ? '1 day' : `${days} days`;
  }
  const [baseStr, incStr] = tc.split('+');
  const baseSec = Number(baseStr);
  if (!Number.isFinite(baseSec) || baseSec <= 0) return tc;
  const baseMin = baseSec >= 60 ? `${Math.floor(baseSec / 60)}${baseSec % 60 ? `:${String(baseSec % 60).padStart(2, '0')}` : ''}` : `${baseSec}s`;
  const inc = Number(incStr);
  return inc > 0 ? `${baseMin}+${inc}` : baseMin;
}

const WIN_RESULTS = new Set(['win']);
const DRAW_RESULTS = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);

function deriveOutcome(myResult: string, oppResult: string): { outcome: GameOutcome; text: string } {
  if (WIN_RESULTS.has(myResult)) {
    const reason =
      oppResult === 'checkmated'
        ? 'by checkmate'
        : oppResult === 'timeout'
          ? 'on time'
          : oppResult === 'resigned'
            ? 'by resignation'
            : oppResult === 'abandoned'
              ? 'by abandonment'
              : '';
    return { outcome: 'win', text: reason ? `Won ${reason}` : 'Won' };
  }
  if (DRAW_RESULTS.has(myResult)) {
    const reason =
      myResult === 'repetition'
        ? 'by repetition'
        : myResult === 'stalemate'
          ? 'by stalemate'
          : myResult === 'insufficient'
            ? 'insufficient material'
            : myResult === 'agreed'
              ? 'by agreement'
              : myResult === '50move'
                ? '50-move rule'
                : 'on time vs insufficient';
    return { outcome: 'draw', text: `Draw (${reason})` };
  }
  const reason =
    myResult === 'checkmated'
      ? 'by checkmate'
      : myResult === 'timeout'
        ? 'on time'
        : myResult === 'resigned'
          ? 'by resignation'
          : myResult === 'abandoned'
            ? 'by abandonment'
            : '';
  return { outcome: 'loss', text: reason ? `Lost ${reason}` : 'Lost' };
}

function pgnResultFor(outcome: GameOutcome, myColor: PlayerColor): string {
  if (outcome === 'draw') return '½-½';
  const whiteWon = (outcome === 'win' && myColor === 'w') || (outcome === 'loss' && myColor === 'b');
  return whiteWon ? '1-0' : '0-1';
}

export function mapChessComGame(game: ChessComGame, username: string): GameSummaryItem | null {
  // Standard chess only; hide variants
  if (game.rules !== 'chess') return null;
  if (!game.pgn || game.pgn.trim().length === 0) return null;
  if (!SUPPORTED_TIME_CLASSES.has(game.time_class as TimeClass)) return null;

  const target = normalizeUsername(username);
  const isWhite = game.white.username.toLowerCase() === target;
  const isBlack = game.black.username.toLowerCase() === target;
  if (!isWhite && !isBlack) return null;

  const myColor: PlayerColor = isWhite ? 'w' : 'b';
  const me = isWhite ? game.white : game.black;
  const opp = isWhite ? game.black : game.white;
  const { outcome, text } = deriveOutcome(me.result, opp.result);
  const timeClass = game.time_class as TimeClass;

  return {
    id: game.url,
    url: game.url,
    pgn: game.pgn,
    timeClass,
    timeControlLabel: formatTimeControl(game.time_control, timeClass),
    endTime: game.end_time,
    rated: game.rated,
    myColor,
    myUsername: me.username,
    myRating: me.rating,
    opponentUsername: opp.username,
    opponentRating: opp.rating,
    whiteUsername: game.white.username,
    whiteRating: game.white.rating,
    blackUsername: game.black.username,
    blackRating: game.black.rating,
    outcome,
    resultText: text,
    pgnResult: pgnResultFor(outcome, myColor),
    whiteResultRaw: game.white.result,
    blackResultRaw: game.black.result,
  };
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal,
      headers: {
        Accept: 'application/json',
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ChessComApiError(
      'network',
      'Could not reach the game archive. Check your connection and try again.',
    );
  }

  if (response.status === 404) {
    throw new ChessComApiError('not_found', 'Player not found. Check the username spelling.', 404);
  }
  if (response.status === 429) {
    throw new ChessComApiError(
      'rate_limited',
      'Too many requests right now (rate limit). Wait a few seconds and try again.',
      429,
    );
  }
  if (!response.ok) {
    throw new ChessComApiError(
      'network',
      `Failed to load games (HTTP ${response.status}). Please try again.`,
      response.status,
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ChessComApiError('network', 'Received an unexpected response from the server.');
  }
}

/**
 * Fetches archive URLs for a user and returns them sorted NEWEST first.
 */
export async function fetchArchives(username: string, signal?: AbortSignal): Promise<string[]> {
  const clean = normalizeUsername(username);
  if (!clean || !/^[a-z0-9_-]{2,40}$/i.test(clean)) {
    throw new ChessComApiError('invalid', 'Enter a valid username (letters, numbers, _ or -).');
  }

  const data = await fetchJson<{ archives?: string[] }>(
    `${API_BASE}/${encodeURIComponent(clean)}/games/archives`,
    signal,
  );

  const archives = Array.isArray(data.archives) ? [...data.archives] : [];
  if (archives.length === 0) {
    throw new ChessComApiError('no_games', `No games found for "${username.trim()}".`);
  }

  // API returns oldest -> newest; reverse so we load newest month first
  return archives.reverse();
}

/**
 * Fetches a single archive month and returns standard chess games sorted newest first.
 */
export async function fetchArchiveMonth(
  archiveUrl: string,
  username: string,
  signal?: AbortSignal,
): Promise<GameSummaryItem[]> {
  const data = await fetchJson<{ games?: ChessComGame[] }>(archiveUrl, signal);
  const rawGames = Array.isArray(data.games) ? data.games : [];

  const mapped: GameSummaryItem[] = [];
  for (const g of rawGames) {
    const item = mapChessComGame(g, username);
    if (item) mapped.push(item);
  }

  mapped.sort((a, b) => b.endTime - a.endTime);
  return mapped;
}

export function formatArchiveLabel(archiveUrl: string): string {
  const match = archiveUrl.match(/\/(\d{4})\/(\d{2})$/);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = new Date(Date.UTC(year, month - 1, 1));
  return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
