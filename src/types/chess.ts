import type { MoveLabel } from '../config/analysis';

export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily';
export type PlayerColor = 'w' | 'b';
export type GameOutcome = 'win' | 'loss' | 'draw';

export interface ChessComPlayer {
  rating: number;
  result: string;
  username: string;
  '@id'?: string;
}

export interface ChessComGame {
  url: string;
  pgn?: string;
  time_control: string;
  end_time: number;
  rated: boolean;
  time_class: string;
  rules: string;
  white: ChessComPlayer;
  black: ChessComPlayer;
  eco?: string;
}

export interface GameSummaryItem {
  id: string; // unique url
  url: string;
  pgn: string;
  timeClass: TimeClass;
  timeControlLabel: string;
  endTime: number;
  rated: boolean;
  myColor: PlayerColor;
  myUsername: string;
  myRating: number;
  opponentUsername: string;
  opponentRating: number;
  whiteUsername: string;
  whiteRating: number;
  blackUsername: string;
  blackRating: number;
  outcome: GameOutcome;
  resultText: string;
  pgnResult: string;
  whiteResultRaw: string;
  blackResultRaw: string;
}

/**
 * Normalized evaluation score from WHITE's perspective.
 * Exactly one of `cp` or `mate` is present.
 * Positive favours White, negative favours Black.
 */
export interface EvalScore {
  type: 'cp' | 'mate';
  value: number; // centipawns, or mate in N moves (negative = Black mates)
}

export interface PvLine {
  multipv: number;
  score: EvalScore; // Always normalized to White's perspective
  pv: string[]; // UCI moves (e.g. ["e2e4", "e7e5"])
  depth: number;
}

export interface PositionEval {
  fen: string;
  ply: number; // 0 = starting position, 1 = after 1. e4, etc.
  depth: number;
  lines: PvLine[]; // Sorted by multipv (1, 2)
  isTerminal?: boolean;
  terminalOutcome?: 'checkmate' | 'draw';
}

export interface ParsedMove {
  ply: number; // 1-based
  moveNumber: number; // 1, 1, 2, 2...
  color: PlayerColor;
  san: string;
  uci: string;
  from: string;
  to: string;
  piece: string;
  captured?: string;
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
  isCheck: boolean;
  isCheckmate: boolean;
}

export interface AnalyzedMove extends ParsedMove {
  label: MoveLabel;
  reason?: string;
  openingName?: string;
  evalBefore: EvalScore; // White perspective
  evalAfter: EvalScore; // White perspective
  winPctBefore: number; // Mover perspective (0-100)
  winPctAfter: number; // Mover perspective (0-100)
  winPctLost: number; // >= 0
  accuracy: number; // 0-100
  bestMoveUci?: string;
  bestMoveSan?: string;
  bestLineUci: string[];
  bestLineSan: string[];
  secondBestScore?: EvalScore;
}

export interface PlayerStats {
  username: string;
  rating: number;
  color: PlayerColor;
  accuracy: number;
  estimatedElo?: number;
  moveCount: number;
  labelCounts: Record<MoveLabel, number>;
}

export interface GameAnalysis {
  gameId: string;
  depth: number;
  analyzedAt: number;
  engineVersion: string;
  positions: PositionEval[]; // length = moves.length + 1
  moves: AnalyzedMove[];
  openingName?: string;
  white: PlayerStats;
  black: PlayerStats;
}
