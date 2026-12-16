import { Chess } from 'chess.js';
import type { ParsedMove, PlayerColor } from '../types/chess';

export interface ParsedGame {
  initialFen: string;
  fens: string[]; // length = moves.length + 1
  moves: ParsedMove[];
  headers: Record<string, string>;
}

/**
 * Parse a PGN string using chess.js and produce all intermediate FENs and moves.
 */
export function parsePgnGame(pgn: string): ParsedGame {
  const chess = new Chess();
  chess.loadPgn(pgn, { strict: false });

  const headers = chess.header();
  const history = chess.history({ verbose: true });

  // Reset to starting position (supports custom SetUp FEN if present)
  const startFen = headers.SetUp === '1' && headers.FEN ? headers.FEN : undefined;
  const replay = startFen ? new Chess(startFen) : new Chess();
  const initialFen = replay.fen();

  const fens: string[] = [initialFen];
  const moves: ParsedMove[] = [];

  for (let i = 0; i < history.length; i++) {
    const h = history[i]!;
    const fenBefore = replay.fen();
    const applied = replay.move(h.san);
    const fenAfter = replay.fen();
    const uci = `${applied.from}${applied.to}${applied.promotion ?? ''}`;
    const ply = i + 1;
    const moveNumber = Math.floor(i / 2) + 1;

    moves.push({
      ply,
      moveNumber,
      color: applied.color as PlayerColor,
      san: applied.san,
      uci,
      from: applied.from,
      to: applied.to,
      piece: applied.piece,
      captured: applied.captured,
      promotion: applied.promotion,
      fenBefore,
      fenAfter,
      isCheck: replay.inCheck(),
      isCheckmate: replay.isCheckmate(),
    });
    fens.push(fenAfter);
  }

  return {
    initialFen,
    fens,
    moves,
    headers: Object.fromEntries(
      Object.entries(headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    ),
  };
}

/**
 * Convert a sequence of UCI moves starting from `fen` into readable SAN moves.
 */
export function uciLineToSan(fen: string, uciMoves: string[], maxPlies = 8): string[] {
  const out: string[] = [];
  let board: Chess;
  try {
    board = new Chess(fen);
  } catch {
    return out;
  }

  const limit = Math.min(uciMoves.length, maxPlies);
  for (let i = 0; i < limit; i++) {
    const uci = uciMoves[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length >= 5 ? uci[4] : undefined;
    try {
      const moved = board.move({ from, to, promotion });
      out.push(moved.san);
    } catch {
      break;
    }
  }
  return out;
}

/**
 * Split a UCI move like "e2e4" or "e7e8q" into from/to squares for arrows.
 */
export function parseUciMove(uci: string | undefined): { from: string; to: string; promotion?: string } | null {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length >= 5 ? uci[4] : undefined;
  return { from, to, promotion };
}
