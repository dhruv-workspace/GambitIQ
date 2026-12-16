import { ORDERED_LABELS, type MoveLabel } from '../config/analysis';
import type {
  AnalyzedMove,
  GameAnalysis,
  GameSummaryItem,
  PlayerStats,
  PositionEval,
} from '../types/chess';
import { classifyMove } from './labels';
import { uciLineToSan, type ParsedGame } from './pgn';
import { averageAccuracy, estimateGameElo, winPercentLostToAccuracy } from './scoring';

function createEmptyLabelCounts(): Record<MoveLabel, number> {
  const counts = {} as Record<MoveLabel, number>;
  for (const label of ORDERED_LABELS) {
    counts[label] = 0;
  }
  return counts;
}

export function buildGameAnalysis(
  game: GameSummaryItem,
  parsed: ParsedGame,
  positions: PositionEval[],
  depth: number,
  engineVersion: string,
): GameAnalysis {
  const analyzedMoves: AnalyzedMove[] = [];
  let inOpeningBook = true;
  let lastOpeningName: string | undefined;
  let prevWinPctLost: number | undefined;

  for (let i = 0; i < parsed.moves.length; i++) {
    const move = parsed.moves[i]!;
    const evalBeforePos = positions[i]!;
    const evalAfterPos = positions[i + 1]!;

    const classified = classifyMove({
      move,
      evalBeforePos,
      evalAfterPos,
      previousMoveWinPctLost: prevWinPctLost,
      inOpeningBook,
    });

    if (classified.label === 'theory' && classified.openingName) {
      lastOpeningName = classified.openingName;
    } else {
      inOpeningBook = false;
    }

    const pv1 = evalBeforePos.lines.find((l) => l.multipv === 1) ?? evalBeforePos.lines[0];
    const bestLineUci = pv1?.pv ?? [];
    const bestLineSan = uciLineToSan(move.fenBefore, bestLineUci, 8);
    const bestMoveSan = bestLineSan[0];
    const accuracy =
      classified.label === 'theory' ? 100 : winPercentLostToAccuracy(classified.winPctLost);

    analyzedMoves.push({
      ...move,
      label: classified.label,
      reason: classified.reason,
      openingName: classified.openingName,
      evalBefore: classified.evalBefore,
      evalAfter: classified.evalAfter,
      winPctBefore: classified.winPctBefore,
      winPctAfter: classified.winPctAfter,
      winPctLost: classified.winPctLost,
      accuracy,
      bestMoveUci: classified.bestMoveUci,
      bestMoveSan,
      bestLineUci,
      bestLineSan,
      secondBestScore: classified.secondBestScore,
    });

    prevWinPctLost = classified.winPctLost;
  }

  const whiteCounts = createEmptyLabelCounts();
  const blackCounts = createEmptyLabelCounts();
  const whiteAccuracies: number[] = [];
  const blackAccuracies: number[] = [];

  for (const m of analyzedMoves) {
    if (m.color === 'w') {
      whiteCounts[m.label] += 1;
      whiteAccuracies.push(m.accuracy);
    } else {
      blackCounts[m.label] += 1;
      blackAccuracies.push(m.accuracy);
    }
  }

  const whiteAcc = averageAccuracy(whiteAccuracies);
  const blackAcc = averageAccuracy(blackAccuracies);

  const white: PlayerStats = {
    username: game.whiteUsername,
    rating: game.whiteRating,
    color: 'w',
    accuracy: whiteAcc,
    estimatedElo: estimateGameElo({
      playerRating: game.whiteRating,
      opponentRating: game.blackRating,
      accuracy: whiteAcc,
      moveCount: whiteAccuracies.length,
      labelCounts: whiteCounts,
    }),
    moveCount: whiteAccuracies.length,
    labelCounts: whiteCounts,
  };

  const black: PlayerStats = {
    username: game.blackUsername,
    rating: game.blackRating,
    color: 'b',
    accuracy: blackAcc,
    estimatedElo: estimateGameElo({
      playerRating: game.blackRating,
      opponentRating: game.whiteRating,
      accuracy: blackAcc,
      moveCount: blackAccuracies.length,
      labelCounts: blackCounts,
    }),
    moveCount: blackAccuracies.length,
    labelCounts: blackCounts,
  };

  return {
    gameId: game.id,
    depth,
    analyzedAt: Date.now(),
    engineVersion,
    positions,
    moves: analyzedMoves,
    openingName: lastOpeningName,
    white,
    black,
  };
}
