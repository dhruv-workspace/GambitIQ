export type MoveLabel =
  | 'brilliant'
  | 'only'
  | 'best'
  | 'excellent'
  | 'good'
  | 'theory'
  | 'inaccuracy'
  | 'mistake'
  | 'missed'
  | 'blunder';

export interface LabelMeta {
  id: MoveLabel;
  label: string;
  short: string;
  description: string;
  color: string; // Tailwind hex for SVG / inline styles
  bgClass: string;
  textClass: string;
  borderClass: string;
  badgeBgClass: string;
  isError: boolean;
  sortOrder: number;
}

/**
 * Single source of truth for all analysis, scoring, accuracy, and labelling thresholds.
 */
export const ANALYSIS_CONFIG = {
  depth: {
    default: 14,
    min: 10,
    max: 20,
  },
  multiPv: 2,
  /**
   * Win% = 50 + 50 * (2 / (1 + exp(-k * centipawns)) - 1)
   */
  winPercentK: 0.00368208,
  /**
   * Move accuracy = a * exp(-b * winPercentLost) + c, clamped to [0, 100]
   */
  accuracy: {
    a: 103.1668,
    b: 0.04354,
    c: -3.1669,
  },
  /**
   * Centipawn equivalent used to represent forced mate scores when normalizing.
   */
  mateCentipawns: 10000,
  /**
   * Win% loss upper bounds (inclusive) for standard labels.
   */
  thresholds: {
    excellentMaxLoss: 2,
    goodMaxLoss: 5,
    inaccuracyMaxLoss: 10,
    mistakeMaxLoss: 20,
    // > 20 => blunder
  },
  /**
   * Special label thresholds (in win% points / centipawn equivalents).
   */
  special: {
    /**
     * "Only move": the player played the top engine move AND the gap in win%
     * between PV1 and PV2 is at least this much, while PV1 is not already completely lost.
     */
    onlyMoveMinGapWinPct: 12,
    onlyMoveMinBestWinPct: 35,
    /**
     * "Brilliant": sound piece sacrifice (non-pawn, net material drop >= 2)
     * that is the best or near-best move (win% loss <= brilliantMaxLoss),
     * and leaves the player in a reasonable position (win% after >= brilliantMinWinPct).
     */
    brilliantMaxLoss: 2.5,
    brilliantMinWinPct: 40,
    brilliantMinMaterialSacrifice: 2,
    /**
     * "Missed chance": opponent's immediately preceding move was an error
     * (win% loss >= missedOppMinLoss) AND the player failed to capitalize
     * (player's win% loss >= missedPlayerMinLoss).
     */
    missedOppMinLoss: 10,
    missedPlayerMinLoss: 10,
    /**
     * Only include mistakes/missed chances/blunders in Practice mode.
     */
    practiceLabels: ['mistake', 'missed', 'blunder'] as readonly MoveLabel[],
  },
  /**
   * Standard piece values used for material sacrifice & tactical reason checks.
   */
  pieceValues: {
    p: 1,
    n: 3,
    b: 3,
    r: 5,
    q: 9,
    k: 0,
  } as const,
  /**
   * Estimated performance rating (Elo) calculation parameters.
   */
  rating: {
    min: 100,
    max: 3200,
    roundTo: 10,
    playerWeight: 0.4,
    opponentWeight: 0.6,
    baselineAccuracy: 70,
    accuracyScale: 28,
    minMovesDenominator: 10,
    qualityScale: 600,
    qualityMaxAbs: 250,
    weights: {
      brilliant: 1.2,
      only: 0.5,
      mistake: -0.6,
      blunder: -1.5,
    },
  },
} as const;

export const LABEL_META: Record<MoveLabel, LabelMeta> = {
  brilliant: {
    id: 'brilliant',
    label: 'Brilliant',
    short: '!!',
    description: 'A sound piece sacrifice that finds the top path.',
    color: '#2dd4bf',
    bgClass: 'bg-teal-500/15',
    textClass: 'text-teal-300',
    borderClass: 'border-teal-500/40',
    badgeBgClass: 'bg-teal-500 text-slate-950',
    isError: false,
    sortOrder: 0,
  },
  only: {
    id: 'only',
    label: 'Only move',
    short: '!',
    description: 'The sole move holding the position; alternatives drop sharply.',
    color: '#38bdf8',
    bgClass: 'bg-sky-500/15',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/40',
    badgeBgClass: 'bg-sky-500 text-slate-950',
    isError: false,
    sortOrder: 1,
  },
  best: {
    id: 'best',
    label: 'Best',
    short: '★',
    description: 'The engine’s top choice in the position.',
    color: '#4ade80',
    bgClass: 'bg-emerald-500/15',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/40',
    badgeBgClass: 'bg-emerald-500 text-slate-950',
    isError: false,
    sortOrder: 2,
  },
  excellent: {
    id: 'excellent',
    label: 'Excellent',
    short: '✓',
    description: 'Virtually identical to the best move.',
    color: '#86efac',
    bgClass: 'bg-green-500/15',
    textClass: 'text-green-300',
    borderClass: 'border-green-500/40',
    badgeBgClass: 'bg-green-600 text-white',
    isError: false,
    sortOrder: 3,
  },
  good: {
    id: 'good',
    label: 'Good',
    short: '·',
    description: 'Solid move with only a tiny evaluation drop.',
    color: '#93c5fd',
    bgClass: 'bg-blue-500/15',
    textClass: 'text-blue-300',
    borderClass: 'border-blue-500/40',
    badgeBgClass: 'bg-blue-500 text-slate-950',
    isError: false,
    sortOrder: 4,
  },
  theory: {
    id: 'theory',
    label: 'Theory',
    short: 'B',
    description: 'A known opening position from book theory.',
    color: '#d6a46c',
    bgClass: 'bg-amber-700/20',
    textClass: 'text-amber-200',
    borderClass: 'border-amber-600/40',
    badgeBgClass: 'bg-amber-700 text-amber-50',
    isError: false,
    sortOrder: 5,
  },
  inaccuracy: {
    id: 'inaccuracy',
    label: 'Inaccuracy',
    short: '?!',
    description: 'A slight slip that gives the opponent a small edge.',
    color: '#facc15',
    bgClass: 'bg-yellow-500/15',
    textClass: 'text-yellow-300',
    borderClass: 'border-yellow-500/40',
    badgeBgClass: 'bg-yellow-400 text-slate-950',
    isError: false,
    sortOrder: 6,
  },
  mistake: {
    id: 'mistake',
    label: 'Mistake',
    short: '?',
    description: 'A significant error that noticeably worsens the position.',
    color: '#fb923c',
    bgClass: 'bg-orange-500/15',
    textClass: 'text-orange-300',
    borderClass: 'border-orange-500/40',
    badgeBgClass: 'bg-orange-500 text-slate-950',
    isError: true,
    sortOrder: 7,
  },
  missed: {
    id: 'missed',
    label: 'Missed chance',
    short: '⊘',
    description: 'The opponent erred, and you missed the chance to punish it.',
    color: '#c084fc',
    bgClass: 'bg-purple-500/15',
    textClass: 'text-purple-300',
    borderClass: 'border-purple-500/40',
    badgeBgClass: 'bg-purple-500 text-slate-950',
    isError: true,
    sortOrder: 8,
  },
  blunder: {
    id: 'blunder',
    label: 'Blunder',
    short: '??',
    description: 'A major oversight that throws away the game or a decisive advantage.',
    color: '#f87171',
    bgClass: 'bg-red-500/15',
    textClass: 'text-red-300',
    borderClass: 'border-red-500/40',
    badgeBgClass: 'bg-red-500 text-white',
    isError: true,
    sortOrder: 9,
  },
};

export const ORDERED_LABELS: MoveLabel[] = (Object.keys(LABEL_META) as MoveLabel[]).sort(
  (a, b) => LABEL_META[a].sortOrder - LABEL_META[b].sortOrder,
);
