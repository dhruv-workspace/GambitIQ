import type { EvalScore, PlayerColor, PvLine } from '../types/chess';
import { normalizeScoreToWhite } from './scoring';

/**
 * Parse a UCI "info" line emitted by Stockfish.
 * Returns null if the line does not contain depth, score, and pv.
 */
export function parseUciInfoLine(line: string, sideToMove: PlayerColor): PvLine | null {
  if (!line.startsWith('info ')) return null;
  if (line.includes('lowerbound') || line.includes('upperbound')) return null;

  const tokens = line.trim().split(/\s+/);
  let depth = 0;
  let multipv = 1;
  let score: EvalScore | null = null;
  let pvStart = -1;

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === 'depth' && i + 1 < tokens.length) {
      depth = Number(tokens[i + 1]);
      i += 1;
    } else if (tok === 'multipv' && i + 1 < tokens.length) {
      multipv = Number(tokens[i + 1]);
      i += 1;
    } else if (tok === 'score' && i + 2 < tokens.length) {
      const kind = tokens[i + 1];
      const val = Number(tokens[i + 2]);
      if ((kind === 'cp' || kind === 'mate') && Number.isFinite(val)) {
        score = normalizeScoreToWhite({ type: kind, value: val }, sideToMove);
      }
      i += 2;
    } else if (tok === 'pv') {
      pvStart = i + 1;
      break;
    }
  }

  if (!score || depth <= 0 || pvStart < 0 || pvStart >= tokens.length) {
    return null;
  }

  const pv = tokens.slice(pvStart).filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(m));
  if (pv.length === 0) return null;

  return {
    multipv: Number.isFinite(multipv) && multipv > 0 ? multipv : 1,
    score,
    pv,
    depth,
  };
}
