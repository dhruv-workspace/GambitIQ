import { describe, expect, it } from 'vitest';
import {
  averageAccuracy,
  centipawnsToWinPercent,
  estimateGameElo,
  evalToWhiteBarPercent,
  formatEvalScore,
  normalizeScoreToWhite,
  scoreForPlayer,
  scoreToCentipawns,
  scoreToWinPercent,
  terminalEvalToWhite,
  winPercentLostToAccuracy,
} from './scoring';

describe('scoring', () => {
  it('normalizes scores to White perspective', () => {
    expect(normalizeScoreToWhite({ type: 'cp', value: 150 }, 'w')).toEqual({ type: 'cp', value: 150 });
    expect(normalizeScoreToWhite({ type: 'cp', value: 150 }, 'b')).toEqual({ type: 'cp', value: -150 });
    expect(normalizeScoreToWhite({ type: 'mate', value: 3 }, 'b')).toEqual({ type: 'mate', value: -3 });
    expect(normalizeScoreToWhite({ type: 'mate', value: -2 }, 'b')).toEqual({ type: 'mate', value: 2 });
  });

  it('flips White score into player perspective', () => {
    expect(scoreForPlayer({ type: 'cp', value: 200 }, 'w')).toEqual({ type: 'cp', value: 200 });
    expect(scoreForPlayer({ type: 'cp', value: 200 }, 'b')).toEqual({ type: 'cp', value: -200 });
  });

  it('converts centipawns to win% using the specified logistic formula', () => {
    expect(centipawnsToWinPercent(0)).toBeCloseTo(50, 5);
    expect(centipawnsToWinPercent(100)).toBeCloseTo(59.1, 1);
    expect(centipawnsToWinPercent(-100)).toBeCloseTo(40.9, 1);
    expect(centipawnsToWinPercent(500)).toBeGreaterThan(85);
    expect(centipawnsToWinPercent(-500)).toBeLessThan(15);
    // Symmetry
    expect(centipawnsToWinPercent(250) + centipawnsToWinPercent(-250)).toBeCloseTo(100, 5);
  });

  it('maps mate scores to extreme win% and centipawns', () => {
    expect(scoreToWinPercent({ type: 'mate', value: 2 })).toBe(100);
    expect(scoreToWinPercent({ type: 'mate', value: -1 })).toBe(0);
    expect(scoreToCentipawns({ type: 'mate', value: 1 })).toBeGreaterThan(
      scoreToCentipawns({ type: 'mate', value: 5 }),
    );
    expect(scoreToCentipawns({ type: 'mate', value: -1 })).toBeLessThan(
      scoreToCentipawns({ type: 'mate', value: -5 }),
    );
  });

  it('calculates move accuracy and clamps to 0-100', () => {
    expect(winPercentLostToAccuracy(0)).toBeCloseTo(100, 2);
    expect(winPercentLostToAccuracy(2)).toBeGreaterThan(90);
    expect(winPercentLostToAccuracy(10)).toBeCloseTo(63.6, 1);
    expect(winPercentLostToAccuracy(25)).toBeCloseTo(31.6, 1);
    expect(winPercentLostToAccuracy(100)).toBeCloseTo(0, 1);
    expect(winPercentLostToAccuracy(-5)).toBeCloseTo(100, 2);
  });

  it('averages accuracy safely', () => {
    expect(averageAccuracy([])).toBe(100);
    expect(averageAccuracy([80, 90, 100])).toBeCloseTo(90, 5);
  });

  it('formats evaluation scores and bar percentages cleanly', () => {
    expect(formatEvalScore({ type: 'cp', value: 0 })).toBe('0.0');
    expect(formatEvalScore({ type: 'cp', value: 142 })).toBe('+1.4');
    expect(formatEvalScore({ type: 'cp', value: -35 })).toBe('-0.3');
    expect(formatEvalScore({ type: 'mate', value: 3 })).toBe('M3');
    expect(formatEvalScore({ type: 'mate', value: -2 })).toBe('-M2');
    expect(evalToWhiteBarPercent({ type: 'cp', value: 0 })).toBeCloseTo(50, 4);
    expect(evalToWhiteBarPercent({ type: 'mate', value: 1 })).toBe(100);
    expect(evalToWhiteBarPercent({ type: 'mate', value: -1 })).toBe(0);
  });

  it('maps terminal game states to White-perspective scores', () => {
    expect(terminalEvalToWhite('draw', 'w')).toEqual({ type: 'cp', value: 0 });
    expect(terminalEvalToWhite('checkmate', 'w')).toEqual({ type: 'mate', value: -1 });
    expect(terminalEvalToWhite('checkmate', 'b')).toEqual({ type: 'mate', value: 1 });
  });

  it('estimates game Elo monotonically with accuracy and move quality', () => {
    const highAcc = estimateGameElo({
      playerRating: 1200,
      opponentRating: 1200,
      accuracy: 92,
      moveCount: 30,
      labelCounts: { brilliant: 1, only: 1 },
    });
    const midAcc = estimateGameElo({
      playerRating: 1200,
      opponentRating: 1200,
      accuracy: 70,
      moveCount: 30,
      labelCounts: {},
    });
    const lowAcc = estimateGameElo({
      playerRating: 1200,
      opponentRating: 1200,
      accuracy: 50,
      moveCount: 30,
      labelCounts: { blunder: 3, mistake: 2 },
    });

    expect(midAcc).toBe(1200);
    expect(highAcc).toBeGreaterThan(midAcc);
    expect(lowAcc).toBeLessThan(midAcc);
    expect(highAcc % 10).toBe(0);

    // Clamps cleanly within [100, 3200]
    expect(
      estimateGameElo({
        playerRating: 300,
        opponentRating: 300,
        accuracy: 10,
        moveCount: 20,
        labelCounts: { blunder: 5 },
      }),
    ).toBe(100);
    expect(
      estimateGameElo({
        playerRating: 2900,
        opponentRating: 2900,
        accuracy: 100,
        moveCount: 40,
        labelCounts: { brilliant: 2 },
      }),
    ).toBe(3200);
  });
});
