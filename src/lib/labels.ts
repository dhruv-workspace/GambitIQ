import { Chess, type Square, type PieceSymbol } from 'chess.js';
import { ANALYSIS_CONFIG, type MoveLabel } from '../config/analysis';
import { lookupOpening } from '../data/openings';
import type { EvalScore, ParsedMove, PlayerColor, PositionEval } from '../types/chess';
import { scoreForPlayer, scoreToWinPercent } from './scoring';

export interface LabelInput {
  move: ParsedMove;
  evalBeforePos: PositionEval;
  evalAfterPos: PositionEval;
  /** The opponent's immediately preceding move's win% loss (undefined on ply 1). */
  previousMoveWinPctLost?: number;
  /** Whether the game is still in opening book theory (turns false once leaving book). */
  inOpeningBook: boolean;
}

export interface LabelOutput {
  label: MoveLabel;
  reason?: string;
  openingName?: string;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  winPctBefore: number;
  winPctAfter: number;
  winPctLost: number;
  bestMoveUci?: string;
  secondBestScore?: EvalScore;
}

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

function pieceValue(piece: PieceSymbol | string): number {
  return ANALYSIS_CONFIG.pieceValues[piece as PieceSymbol] ?? 0;
}

function getWhiteEvalFromPos(pos: PositionEval): EvalScore {
  const top = pos.lines.find((l) => l.multipv === 1) ?? pos.lines[0];
  if (top) return top.score;
  return { type: 'cp', value: 0 };
}

function oppositeColor(color: PlayerColor): PlayerColor {
  return color === 'w' ? 'b' : 'w';
}

function totalMaterial(fen: string, color: PlayerColor): number {
  let board: Chess;
  try {
    board = new Chess(fen);
  } catch {
    return 0;
  }
  let total = 0;
  for (const row of board.board()) {
    for (const cell of row) {
      if (cell && cell.color === color) {
        total += pieceValue(cell.type);
      }
    }
  }
  return total;
}

/**
 * Determine if the played move is a sound piece sacrifice (non-pawn)
 * by comparing net material after the best continuation or checking if
 * a valuable piece was moved to a square where it can be immediately captured
 * without equal recapture value.
 */
function isPieceSacrifice(move: ParsedMove, bestLineUci: string[]): boolean {
  // Must be a non-pawn, non-king move or a capture that gives up a piece
  const movedPiece = move.piece as PieceSymbol;
  if (movedPiece === 'k') return false;

  const myColor = move.color;
  const oppColor = oppositeColor(myColor);
  const matBefore = totalMaterial(move.fenBefore, myColor) - totalMaterial(move.fenBefore, oppColor);

  // Check if the engine's best line after the move shows a material drop >= threshold
  try {
    const sim = new Chess(move.fenAfter);
    // Walk up to 2 plies (opponent takes, maybe we recapture)
    if (bestLineUci.length >= 1) {
      const first = bestLineUci[0]!;
      const moved = sim.move({
        from: first.slice(0, 2),
        to: first.slice(2, 4),
        promotion: first.length >= 5 ? first[4] : undefined,
      });
      if (moved && moved.captured && moved.captured !== 'p') {
        const matAfter = totalMaterial(sim.fen(), myColor) - totalMaterial(sim.fen(), oppColor);
        if (matBefore - matAfter >= ANALYSIS_CONFIG.special.brilliantMinMaterialSacrifice) {
          return true;
        }
      }
    }
  } catch {
    // ignore invalid simulation
  }

  // Fallback check: moved a minor/major piece onto an opponent-attacked square
  if (movedPiece !== 'p' && pieceValue(movedPiece) >= 3) {
    try {
      const after = new Chess(move.fenAfter);
      const attackers = after.attackers(move.to as Square, oppColor);
      const defenders = after.attackers(move.to as Square, myColor);
      const capturedVal = move.captured ? pieceValue(move.captured) : 0;
      const movedVal = pieceValue(movedPiece);
      const isHung = attackers.length > 0 && defenders.length === 0;
      const isBadTrade =
        attackers.length > 0 &&
        after.moves({ verbose: true }).some((m) => m.to === move.to && pieceValue(m.piece) < movedVal);
      if ((isHung || isBadTrade) && movedVal - capturedVal >= ANALYSIS_CONFIG.special.brilliantMinMaterialSacrifice) {
        return true;
      }
    } catch {
      // ignore
    }
  }

  return false;
}

/**
 * Generates a short plain-English reason for a mistake/missed chance/blunder
 * using ONLY verifiable board/engine facts:
 * 1. Missed mate
 * 2. Allowed mate
 * 3. Hung piece
 * 4. Missed capture
 * 5. Allowed fork
 */
export function detectTacticalReason(
  move: ParsedMove,
  evalBeforePlayer: EvalScore,
  evalAfterPlayer: EvalScore,
  bestMoveUci?: string,
): string | undefined {
  // 1. Missed mate
  if (evalBeforePlayer.type === 'mate' && evalBeforePlayer.value > 0) {
    if (!(evalAfterPlayer.type === 'mate' && evalAfterPlayer.value > 0)) {
      const n = Math.abs(evalBeforePlayer.value);
      return n === 1 ? 'Missed checkmate in 1.' : `Missed checkmate in ${n}.`;
    }
  }

  // 2. Allowed mate
  if (evalAfterPlayer.type === 'mate' && evalAfterPlayer.value < 0) {
    const n = Math.abs(evalAfterPlayer.value);
    if (!(evalBeforePlayer.type === 'mate' && evalBeforePlayer.value < 0)) {
      return n === 1 ? 'Allowed checkmate in 1.' : `Allowed checkmate in ${n}.`;
    }
  }

  const myColor = move.color;
  const oppColor = oppositeColor(myColor);

  // 3. Hung piece: did the move leave the moved piece (or another piece) attacked and undefended?
  try {
    const after = new Chess(move.fenAfter);
    const dest = move.to as Square;
    const movedVal = pieceValue(move.piece);
    if (movedVal >= 3) {
      const attackers = after.attackers(dest, oppColor);
      const defenders = after.attackers(dest, myColor);
      if (attackers.length > 0 && defenders.length === 0) {
        return `Hung your ${PIECE_NAMES[move.piece as PieceSymbol]} on ${dest}.`;
      }
      // Captured by a strictly less valuable piece
      const cheaperAttacker = attackers.find((sq) => {
        const p = after.get(sq);
        return p && pieceValue(p.type) < movedVal;
      });
      if (cheaperAttacker) {
        return `Left your ${PIECE_NAMES[move.piece as PieceSymbol]} on ${dest} exposed to a cheaper piece.`;
      }
    }

    // Check if another high-value piece became undefended & attacked
    const board = after.board();
    for (const row of board) {
      for (const cell of row) {
        if (!cell || cell.color !== myColor || cell.type === 'k' || cell.type === 'p') continue;
        if (cell.square === dest) continue;
        const val = pieceValue(cell.type);
        const attackers = after.attackers(cell.square, oppColor);
        const defenders = after.attackers(cell.square, myColor);
        if (attackers.length > 0 && defenders.length === 0 && val >= 3) {
          // Verify it was NOT already hanging before the move
          const before = new Chess(move.fenBefore);
          const beforeAttackers = before.attackers(cell.square, oppColor);
          const beforeDefenders = before.attackers(cell.square, myColor);
          if (!(beforeAttackers.length > 0 && beforeDefenders.length === 0)) {
            return `Left your ${PIECE_NAMES[cell.type]} on ${cell.square} undefended.`;
          }
        }
      }
    }
  } catch {
    // ignore
  }

  // 4. Missed capture: was the engine's best move a winning capture that the player skipped?
  if (bestMoveUci && bestMoveUci !== move.uci && bestMoveUci.length >= 4) {
    try {
      const before = new Chess(move.fenBefore);
      const best = before.move({
        from: bestMoveUci.slice(0, 2),
        to: bestMoveUci.slice(2, 4),
        promotion: bestMoveUci.length >= 5 ? bestMoveUci[4] : undefined,
      });
      if (best && best.captured) {
        const capName = PIECE_NAMES[best.captured as PieceSymbol];
        const capVal = pieceValue(best.captured);
        const movedVal = pieceValue(best.piece);
        const oppDefenders = before.attackers(best.to as Square, oppColor);
        if (oppDefenders.length === 0 || capVal > movedVal) {
          return `Missed capturing the ${capName} on ${best.to}.`;
        }
      }
    } catch {
      // ignore
    }
  }

  // 5. Allowed fork: opponent now has a legal move attacking two valuable pieces (or king + piece)
  try {
    const after = new Chess(move.fenAfter);
    const oppMoves = after.moves({ verbose: true });
    for (const om of oppMoves) {
      // Only consider safe-ish forks (landing square is undefended or occupied by cheaper piece)
      const sim = new Chess(move.fenAfter);
      sim.move(om.san);
      const forkPiece = om.piece as PieceSymbol;
      if (forkPiece === 'k') continue;

      const myDefendersOfForker = sim.attackers(om.to as Square, myColor);
      const forkerVal = pieceValue(forkPiece);
      const canSafelyFork =
        myDefendersOfForker.length === 0 ||
        (forkPiece === 'p') ||
        !myDefendersOfForker.some((sq) => {
          const d = sim.get(sq);
          return d && pieceValue(d.type) <= forkerVal;
        });
      if (!canSafelyFork) continue;

      let targets = 0;
      const targetNames: string[] = [];
      for (const row of sim.board()) {
        for (const cell of row) {
          if (!cell || cell.color !== myColor) continue;
          const val = pieceValue(cell.type);
          const isHighValue = cell.type === 'k' || val >= 3;
          if (!isHighValue) continue;
          // Check if the newly moved piece attacks this cell
          const attackers = sim.attackers(cell.square, oppColor);
          if (attackers.includes(om.to as Square)) {
            if (cell.type === 'k' || val > forkerVal || sim.attackers(cell.square, myColor).length === 0) {
              targets += 1;
              targetNames.push(PIECE_NAMES[cell.type]);
            }
          }
        }
      }
      if (targets >= 2) {
        const pieceWord = PIECE_NAMES[forkPiece];
        const firstTwo = targetNames.slice(0, 2).join(' and ');
        return `Allowed a ${pieceWord} fork on your ${firstTwo}.`;
      }
    }
  } catch {
    // ignore
  }

  return undefined;
}

/**
 * Pure classification function assigning exactly ONE label to a move.
 * All thresholds come from ANALYSIS_CONFIG.
 */
export function classifyMove(input: LabelInput): LabelOutput {
  const { move, evalBeforePos, evalAfterPos, previousMoveWinPctLost, inOpeningBook } = input;

  const evalBeforeWhite = getWhiteEvalFromPos(evalBeforePos);
  const evalAfterWhite = getWhiteEvalFromPos(evalAfterPos);

  const evalBeforePlayer = scoreForPlayer(evalBeforeWhite, move.color);
  const evalAfterPlayer = scoreForPlayer(evalAfterWhite, move.color);

  const winPctBefore = scoreToWinPercent(evalBeforePlayer);
  const winPctAfter = scoreToWinPercent(evalAfterPlayer);
  const winPctLost = Math.max(0, winPctBefore - winPctAfter);

  const pv1 = evalBeforePos.lines.find((l) => l.multipv === 1) ?? evalBeforePos.lines[0];
  const pv2 = evalBeforePos.lines.find((l) => l.multipv === 2);
  const bestMoveUci = pv1?.pv[0];
  const secondBestScore = pv2?.score;

  const isTopMove = bestMoveUci !== undefined && move.uci === bestMoveUci;

  // Check opening book theory
  const openingName = inOpeningBook ? lookupOpening(move.fenAfter) : undefined;
  if (openingName) {
    return {
      label: 'theory',
      openingName,
      evalBefore: evalBeforeWhite,
      evalAfter: evalAfterWhite,
      winPctBefore,
      winPctAfter,
      winPctLost,
      bestMoveUci,
      secondBestScore,
    };
  }

  // Compute win% gap between PV1 and PV2 for "Only move"
  let pvGapWinPct = 0;
  if (pv1 && pv2) {
    const w1 = scoreToWinPercent(scoreForPlayer(pv1.score, move.color));
    const w2 = scoreToWinPercent(scoreForPlayer(pv2.score, move.color));
    pvGapWinPct = Math.max(0, w1 - w2);
  }

  const { thresholds, special } = ANALYSIS_CONFIG;

  // 1. Check Brilliant: sound piece sacrifice that is best or near-best
  const bestLineAfter = evalAfterPos.lines.find((l) => l.multipv === 1)?.pv ?? [];
  if (
    (isTopMove || winPctLost <= special.brilliantMaxLoss) &&
    winPctAfter >= special.brilliantMinWinPct &&
    isPieceSacrifice(move, bestLineAfter)
  ) {
    return {
      label: 'brilliant',
      evalBefore: evalBeforeWhite,
      evalAfter: evalAfterWhite,
      winPctBefore,
      winPctAfter,
      winPctLost,
      bestMoveUci,
      secondBestScore,
    };
  }

  // 2. Check Only move: top engine move and PV2 is much worse
  if (
    isTopMove &&
    pv2 !== undefined &&
    pvGapWinPct >= special.onlyMoveMinGapWinPct &&
    winPctBefore >= special.onlyMoveMinBestWinPct
  ) {
    return {
      label: 'only',
      evalBefore: evalBeforeWhite,
      evalAfter: evalAfterWhite,
      winPctBefore,
      winPctAfter,
      winPctLost,
      bestMoveUci,
      secondBestScore,
    };
  }

  // 3. Check Missed chance: opponent erred on the immediately preceding move and we failed to punish
  if (
    !isTopMove &&
    previousMoveWinPctLost !== undefined &&
    previousMoveWinPctLost >= special.missedOppMinLoss &&
    winPctLost >= special.missedPlayerMinLoss
  ) {
    const reason = detectTacticalReason(move, evalBeforePlayer, evalAfterPlayer, bestMoveUci);
    return {
      label: 'missed',
      reason,
      evalBefore: evalBeforeWhite,
      evalAfter: evalAfterWhite,
      winPctBefore,
      winPctAfter,
      winPctLost,
      bestMoveUci,
      secondBestScore,
    };
  }

  // 4. Best: exact top engine move (or checkmate delivered)
  if (isTopMove || move.isCheckmate) {
    return {
      label: 'best',
      evalBefore: evalBeforeWhite,
      evalAfter: evalAfterWhite,
      winPctBefore,
      winPctAfter,
      winPctLost: move.isCheckmate ? 0 : winPctLost,
      bestMoveUci,
      secondBestScore,
    };
  }

  // 5. Standard buckets by win% lost
  let label: MoveLabel;
  if (winPctLost <= thresholds.excellentMaxLoss) {
    label = 'excellent';
  } else if (winPctLost <= thresholds.goodMaxLoss) {
    label = 'good';
  } else if (winPctLost <= thresholds.inaccuracyMaxLoss) {
    label = 'inaccuracy';
  } else if (winPctLost <= thresholds.mistakeMaxLoss) {
    label = 'mistake';
  } else {
    label = 'blunder';
  }

  const reason =
    label === 'mistake' || label === 'blunder'
      ? detectTacticalReason(move, evalBeforePlayer, evalAfterPlayer, bestMoveUci)
      : undefined;

  return {
    label,
    reason,
    evalBefore: evalBeforeWhite,
    evalAfter: evalAfterWhite,
    winPctBefore,
    winPctAfter,
    winPctLost,
    bestMoveUci,
    secondBestScore,
  };
}
