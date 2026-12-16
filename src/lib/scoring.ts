import { ANALYSIS_CONFIG, type MoveLabel } from '../config/analysis';
import type { EvalScore, PlayerColor } from '../types/chess';

/**
 * Convert a raw UCI engine score (always reported from the side-to-move's perspective)
 * into a normalized EvalScore from WHITE's perspective.
 */
export function normalizeScoreToWhite(score: EvalScore, sideToMove: PlayerColor): EvalScore {
  const sign = sideToMove === 'w' ? 1 : -1;
  return {
    type: score.type,
    value: score.value * sign,
  };
}

/**
 * Flip a White-perspective EvalScore into the given player's perspective.
 */
export function scoreForPlayer(whiteScore: EvalScore, player: PlayerColor): EvalScore {
  if (player === 'w') return whiteScore;
  return {
    type: whiteScore.type,
    value: -whiteScore.value,
  };
}

/**
 * Convert an EvalScore to a centipawn equivalent for math/graphing.
 * Mate scores map to +/- (mateCentipawns - |mateIn| * 10) so faster mates rank higher.
 */
export function scoreToCentipawns(score: EvalScore): number {
  if (score.type === 'cp') {
    return score.value;
  }
  const base = ANALYSIS_CONFIG.mateCentipawns;
  if (score.value === 0) return 0;
  const dist = Math.min(Math.abs(score.value), 100);
  return score.value > 0 ? base - dist * 10 : -(base - dist * 10);
}

/**
 * Clamp centipawns for visual evaluation bars and graphs so mate spikes look clean.
 */
export function scoreToDisplayCp(score: EvalScore, clamp = 1000): number {
  if (score.type === 'mate') {
    return score.value > 0 ? clamp : -clamp;
  }
  return Math.max(-clamp, Math.min(clamp, score.value));
}

/**
 * Win% = 50 + 50 * (2 / (1 + exp(-0.00368208 * centipawns)) - 1)
 */
export function centipawnsToWinPercent(centipawns: number): number {
  const k = ANALYSIS_CONFIG.winPercentK;
  const raw = 50 + 50 * (2 / (1 + Math.exp(-k * centipawns)) - 1);
  return Math.max(0, Math.min(100, raw));
}

/**
 * Convert an EvalScore (in a player's perspective) directly to win% (0..100).
 * Forced mates are strictly 100% (winning) or 0% (losing).
 */
export function scoreToWinPercent(score: EvalScore): number {
  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    return 50;
  }
  return centipawnsToWinPercent(score.value);
}

/**
 * Move accuracy = 103.1668 * exp(-0.04354 * winPercentLost) - 3.1669, clamped to [0, 100].
 */
export function winPercentLostToAccuracy(winPercentLost: number): number {
  const loss = Math.max(0, winPercentLost);
  const { a, b, c } = ANALYSIS_CONFIG.accuracy;
  const acc = a * Math.exp(-b * loss) + c;
  return Math.max(0, Math.min(100, acc));
}

/**
 * Game accuracy = average of the player's move accuracies.
 */
export function averageAccuracy(accuracies: number[]): number {
  if (accuracies.length === 0) return 100;
  const sum = accuracies.reduce((acc, v) => acc + v, 0);
  return Math.max(0, Math.min(100, sum / accuracies.length));
}

/**
 * Format a White-perspective EvalScore for UI display (e.g. "+1.4", "-0.3", "M3", "-M2").
 */
export function formatEvalScore(score: EvalScore): string {
  if (score.type === 'mate') {
    const abs = Math.abs(score.value);
    if (abs === 0) return '0.0';
    return score.value > 0 ? `M${abs}` : `-M${abs}`;
  }
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

/**
 * Compute White's fill percentage (0..100) for the evaluation bar.
 */
export function evalToWhiteBarPercent(whiteScore: EvalScore): number {
  return scoreToWinPercent(whiteScore);
}

/**
 * Represent a terminal position (checkmate or draw) as a White-perspective EvalScore.
 */
export function terminalEvalToWhite(
  outcome: 'checkmate' | 'draw',
  sideToMove: PlayerColor,
): EvalScore {
  if (outcome === 'draw') {
    return { type: 'cp', value: 0 };
  }
  // If White is to move and is checkmated, Black has delivered mate (-mate).
  return { type: 'mate', value: sideToMove === 'w' ? -1 : 1 };
}

export interface EstimateEloInput {
  playerRating: number;
  opponentRating: number;
  accuracy: number;
  moveCount: number;
  labelCounts: Partial<Record<MoveLabel, number>>;
}

/**
 * Estimate a single-game performance rating (Elo) from accuracy, opponent strength,
 * and key move labels (brilliant/only bonuses, mistake/blunder penalties).
 * All tuning constants live in ANALYSIS_CONFIG.rating.
 */
export function estimateGameElo(input: EstimateEloInput): number {
  const cfg = ANALYSIS_CONFIG.rating;
  const baseRating =
    input.playerRating * cfg.playerWeight + input.opponentRating * cfg.opponentWeight;
  const accuracyDelta = (input.accuracy - cfg.baselineAccuracy) * cfg.accuracyScale;

  const brilliant = input.labelCounts.brilliant ?? 0;
  const only = input.labelCounts.only ?? 0;
  const mistake = input.labelCounts.mistake ?? 0;
  const blunder = input.labelCounts.blunder ?? 0;

  const denom = Math.max(cfg.minMovesDenominator, input.moveCount);
  const qualityRate =
    (brilliant * cfg.weights.brilliant +
      only * cfg.weights.only +
      mistake * cfg.weights.mistake +
      blunder * cfg.weights.blunder) /
    denom;
  const qualityAdj = Math.max(
    -cfg.qualityMaxAbs,
    Math.min(cfg.qualityMaxAbs, qualityRate * cfg.qualityScale),
  );

  const raw = baseRating + accuracyDelta + qualityAdj;
  const rounded = Math.round(raw / cfg.roundTo) * cfg.roundTo;
  return Math.max(cfg.min, Math.min(cfg.max, rounded));
}
