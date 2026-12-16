import { describe, expect, it } from 'vitest';
import { parseUciInfoLine } from './uciParser';

describe('parseUciInfoLine', () => {
  it('parses multipv cp lines and normalizes to White perspective', () => {
    const line =
      'info depth 14 seldepth 20 multipv 2 score cp 45 nodes 12345 nps 50000 pv e7e5 g1f3 b8c6';
    const parsed = parseUciInfoLine(line, 'b');
    expect(parsed).toEqual({
      multipv: 2,
      score: { type: 'cp', value: -45 },
      pv: ['e7e5', 'g1f3', 'b8c6'],
      depth: 14,
    });
  });

  it('parses mate lines cleanly', () => {
    const line = 'info depth 12 multipv 1 score mate 3 pv d1d8 g8h7 d8g8';
    const parsed = parseUciInfoLine(line, 'w');
    expect(parsed?.score).toEqual({ type: 'mate', value: 3 });
    expect(parsed?.pv).toEqual(['d1d8', 'g8h7', 'd8g8']);
  });

  it('ignores bound lines and incomplete lines', () => {
    expect(parseUciInfoLine('info depth 10 score cp 20 lowerbound pv e2e4', 'w')).toBeNull();
    expect(parseUciInfoLine('info depth 10 nodes 500', 'w')).toBeNull();
  });
});
