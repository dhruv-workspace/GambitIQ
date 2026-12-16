import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { classifyMove, detectTacticalReason } from './labels';
import type { EvalScore, ParsedMove, PositionEval } from '../types/chess';

function makeMove(fenBefore: string, san: string, ply = 15): ParsedMove {
  const chess = new Chess(fenBefore);
  const applied = chess.move(san);
  return {
    ply,
    moveNumber: Math.ceil(ply / 2),
    color: applied.color,
    san: applied.san,
    uci: `${applied.from}${applied.to}${applied.promotion ?? ''}`,
    from: applied.from,
    to: applied.to,
    piece: applied.piece,
    captured: applied.captured,
    promotion: applied.promotion,
    fenBefore,
    fenAfter: chess.fen(),
    isCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
  };
}

function makePos(
  fen: string,
  ply: number,
  score1: EvalScore,
  bestUci: string,
  score2?: EvalScore,
  secondUci?: string,
): PositionEval {
  const lines = [{ multipv: 1, score: score1, pv: [bestUci], depth: 14 }];
  if (score2 && secondUci) {
    lines.push({ multipv: 2, score: score2, pv: [secondUci], depth: 14 });
  }
  return { fen, ply, depth: 14, lines };
}

describe('classifyMove', () => {
  const midFen = 'r2q1rk1/ppp2ppp/2n5/3p4/3P4/2N2N2/PPP2PPP/R2Q1RK1 w - - 0 12';

  it('labels opening book positions as theory', () => {
    const startFen = new Chess().fen();
    const move = makeMove(startFen, 'e4', 1);
    const out = classifyMove({
      move,
      evalBeforePos: makePos(startFen, 0, { type: 'cp', value: 25 }, 'e2e4'),
      evalAfterPos: makePos(move.fenAfter, 1, { type: 'cp', value: 20 }, 'e7e5'),
      inOpeningBook: true,
    });
    expect(out.label).toBe('theory');
    expect(out.openingName).toContain("King's Pawn");
  });

  it('labels top engine move as best', () => {
    const move = makeMove(midFen, 'Re1');
    const out = classifyMove({
      move,
      evalBeforePos: makePos(
        midFen,
        14,
        { type: 'cp', value: 40 },
        move.uci,
        { type: 'cp', value: 15 },
        'd1d3',
      ),
      evalAfterPos: makePos(move.fenAfter, 15, { type: 'cp', value: 40 }, 'd8d7'),
      inOpeningBook: false,
    });
    expect(out.label).toBe('best');
  });

  it('labels top move with a big gap to PV2 as only move', () => {
    const move = makeMove(midFen, 'Re1');
    const out = classifyMove({
      move,
      evalBeforePos: makePos(
        midFen,
        14,
        { type: 'cp', value: 100 },
        move.uci,
        { type: 'cp', value: -250 },
        'd1d3',
      ),
      evalAfterPos: makePos(move.fenAfter, 15, { type: 'cp', value: 100 }, 'd8d7'),
      inOpeningBook: false,
    });
    expect(out.label).toBe('only');
  });

  it('buckets non-best moves by win% lost thresholds', () => {
    const move = makeMove(midFen, 'h3');
    const classifyWithAfter = (cpAfter: number) =>
      classifyMove({
        move,
        evalBeforePos: makePos(midFen, 14, { type: 'cp', value: 0 }, 'f1e1'),
        evalAfterPos: makePos(move.fenAfter, 15, { type: 'cp', value: cpAfter }, 'd8d7'),
        inOpeningBook: false,
      }).label;

    expect(classifyWithAfter(-10)).toBe('excellent'); // ~0.9% loss
    expect(classifyWithAfter(-40)).toBe('good'); // ~3.7% loss
    expect(classifyWithAfter(-80)).toBe('inaccuracy'); // ~7.3% loss
    expect(classifyWithAfter(-160)).toBe('mistake'); // ~14.4% loss
    expect(classifyWithAfter(-300)).toBe('blunder'); // ~25.0% loss
  });

  it('labels failure to punish an opponent error as missed chance', () => {
    const move = makeMove(midFen, 'h3');
    const out = classifyMove({
      move,
      evalBeforePos: makePos(midFen, 14, { type: 'cp', value: 250 }, 'd1d3'),
      evalAfterPos: makePos(move.fenAfter, 15, { type: 'cp', value: 20 }, 'd8d7'),
      previousMoveWinPctLost: 15,
      inOpeningBook: false,
    });
    expect(out.label).toBe('missed');
  });

  it('labels a sound piece sacrifice near the top move as brilliant', () => {
    // Simple tactical sacrifice position: White knight jumps onto defended square h7 or f7?
    // Construct a position where White plays Nxf7 (or Bg7) leaving the bishop attacked/undefended while winning.
    const sacFen = 'r1bqk2r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 5';
    const move = makeMove(sacFen, 'Bxf7+', 9);
    const out = classifyMove({
      move,
      evalBeforePos: makePos(sacFen, 8, { type: 'cp', value: 120 }, move.uci),
      evalAfterPos: makePos(move.fenAfter, 9, { type: 'cp', value: 120 }, 'e8f7'),
      inOpeningBook: false,
    });
    expect(out.label).toBe('brilliant');
  });
});

describe('detectTacticalReason', () => {
  it('detects missed checkmate', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
    const move = makeMove(fen, 'h3');
    const reason = detectTacticalReason(
      move,
      { type: 'mate', value: 1 },
      { type: 'cp', value: 300 },
      'd1d8',
    );
    expect(reason).toBe('Missed checkmate in 1.');
  });

  it('detects hanging a piece', () => {
    const fen = '4k3/8/8/3p4/8/4Q3/8/4K3 w - - 0 1';
    const move = makeMove(fen, 'Qe4');
    const reason = detectTacticalReason(
      move,
      { type: 'cp', value: 700 },
      { type: 'cp', value: -300 },
      'e3e5',
    );
    expect(reason).toContain('queen');
  });

  it('detects missed capture', () => {
    const fen = '4k3/8/8/3r4/8/8/3Q4/3R2K1 w - - 0 1';
    const move = makeMove(fen, 'Kf2');
    const reason = detectTacticalReason(
      move,
      { type: 'cp', value: 900 },
      { type: 'cp', value: 400 },
      'd2d5',
    );
    expect(reason).toBe('Missed capturing the rook on d5.');
  });
});
