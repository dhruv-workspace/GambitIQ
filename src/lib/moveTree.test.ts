import { describe, expect, it } from 'vitest';
import { Chess, type Square } from 'chess.js';
import { parsePgnGame } from './pgn';
import {
  applyLiveEvalToNode,
  createMoveTreeFromGame,
  deleteBranchInTree,
  findMainlineTransposition,
  getLegalMoveTargets,
  getMainlineNodes,
  getNextNodeId,
  isPromotionMove,
  playMoveInTree,
  positionKeyForFen,
} from './moveTree';

describe('moveTree', () => {
  const samplePgn = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6';

  it('steps forward on mainline when move matches next game move', () => {
    const parsed = parsePgnGame(samplePgn);
    const tree = createMoveTreeFromGame(parsed);

    const res = playMoveInTree(tree, 'root', { from: 'e2', to: 'e4' });
    expect(res).not.toBeNull();
    expect(res!.isNew).toBe(false);
    expect(res!.matchedMainline).toBe(true);
    expect(res!.nodeId).toBe('main-1');
    expect(Object.keys(res!.tree.nodes).length).toBe(Object.keys(tree.nodes).length);
  });

  it('creates a side line without overwriting mainline and follows mainline on Next from branch point', () => {
    const parsed = parsePgnGame(samplePgn);
    const tree = createMoveTreeFromGame(parsed);

    // Branch off after 1. e4 e5 (main-2) with 2. Nc3 instead of 2. Nf3
    const res = playMoveInTree(tree, 'main-2', { from: 'b1', to: 'c3' });
    expect(res).not.toBeNull();
    expect(res!.isNew).toBe(true);
    expect(res!.matchedMainline).toBe(false);

    const updated = res!.tree;
    // Mainline next from main-2 MUST still be main-3 (Nf3), NOT the side line
    expect(getNextNodeId(updated, 'main-2')).toBe('main-3');
    expect(updated.nodes['main-3']?.move?.san).toBe('Nf3');
    expect(updated.nodes[res!.nodeId]?.move?.san).toBe('Nc3');
    expect(updated.nodes[res!.nodeId]?.isMainline).toBe(false);

    // Stepping into the side line and playing a continuation works
    const res2 = playMoveInTree(updated, res!.nodeId, { from: 'g8', to: 'f6' });
    expect(res2).not.toBeNull();
    expect(getNextNodeId(res2!.tree, res!.nodeId)).toBe(res2!.nodeId);
  });

  it('deletes a variation branch and its descendants without affecting mainline', () => {
    const parsed = parsePgnGame(samplePgn);
    let tree = createMoveTreeFromGame(parsed);

    const b1 = playMoveInTree(tree, 'main-2', { from: 'b1', to: 'c3' })!;
    tree = b1.tree;
    const b2 = playMoveInTree(tree, b1.nodeId, { from: 'g8', to: 'f6' })!;
    tree = b2.tree;

    const mainCountBefore = getMainlineNodes(tree).length;
    const { tree: afterDel, fallbackNodeId } = deleteBranchInTree(tree, b1.nodeId);

    expect(fallbackNodeId).toBe('main-2');
    expect(afterDel.nodes[b1.nodeId]).toBeUndefined();
    expect(afterDel.nodes[b2.nodeId]).toBeUndefined();
    expect(getMainlineNodes(afterDel).length).toBe(mainCountBefore);

    // Refuses to delete mainline nodes
    const refused = deleteBranchInTree(afterDel, 'main-2');
    expect(refused.tree.nodes['main-2']).toBeDefined();
  });

  it('detects transposition to mainline ignoring halfmove/fullmove counters', () => {
    // Mainline: 1. e4 e5 2. Nf3 Nc6
    const pgn = '1. e4 e5 2. Nf3 Nc6';
    const parsed = parsePgnGame(pgn);
    let tree = createMoveTreeFromGame(parsed);

    // Branch from root via different move order: 1. Nf3 Nc6 2. e4 e5
    const m1 = playMoveInTree(tree, 'root', { from: 'g1', to: 'f3' })!;
    tree = m1.tree;
    const m2 = playMoveInTree(tree, m1.nodeId, { from: 'b8', to: 'c6' })!;
    tree = m2.tree;
    const m3 = playMoveInTree(tree, m2.nodeId, { from: 'e2', to: 'e4' })!;
    tree = m3.tree;
    const m4 = playMoveInTree(tree, m3.nodeId, { from: 'e7', to: 'e5' })!;
    tree = m4.tree;

    const transposed = findMainlineTransposition(tree, m4.nodeId);
    expect(transposed).not.toBeNull();
    expect(transposed?.id).toBe('main-4');

    // Explicitly verify positionKey ignores halfmove/fullmove counters
    const k1 = positionKeyForFen('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
    const k2 = positionKeyForFen('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 14 9');
    expect(k1).toBe(k2);
  });

  it('supports castling (kingside and queenside)', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const c = new Chess(fen);
    const parsed = {
      initialFen: c.fen(),
      fens: [c.fen()],
      moves: [],
      headers: {},
    };
    const tree = createMoveTreeFromGame(parsed);

    const targets = getLegalMoveTargets(fen, 'e1' as Square).map((t) => t.to);
    expect(targets).toContain('g1');
    expect(targets).toContain('c1');

    const ks = playMoveInTree(tree, 'root', { from: 'e1', to: 'g1' });
    expect(ks).not.toBeNull();
    expect(ks!.tree.nodes[ks!.nodeId]?.move?.san).toBe('O-O');

    const qs = playMoveInTree(tree, 'root', { from: 'e1', to: 'c1' });
    expect(qs).not.toBeNull();
    expect(qs!.tree.nodes[qs!.nodeId]?.move?.san).toBe('O-O-O');
  });

  it('supports en passant capture', () => {
    const fen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
    const parsed = { initialFen: fen, fens: [fen], moves: [], headers: {} };
    const tree = createMoveTreeFromGame(parsed);

    const targets = getLegalMoveTargets(fen, 'e5' as Square);
    const ep = targets.find((t) => t.to === 'd6');
    expect(ep).toBeDefined();
    expect(ep?.isCapture).toBe(true);

    const res = playMoveInTree(tree, 'root', { from: 'e5', to: 'd6' });
    expect(res).not.toBeNull();
    expect(res!.tree.nodes[res!.nodeId]?.move?.san).toBe('exd6');
  });

  it('supports pawn promotion with selectable pieces', () => {
    const fen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
    const parsed = { initialFen: fen, fens: [fen], moves: [], headers: {} };
    const tree = createMoveTreeFromGame(parsed);

    expect(isPromotionMove(fen, 'a7' as Square, 'a8' as Square)).toBe(true);
    expect(isPromotionMove(fen, 'e1' as Square, 'e2' as Square)).toBe(false);

    const qRes = playMoveInTree(tree, 'root', { from: 'a7', to: 'a8', promotion: 'q' });
    const nRes = playMoveInTree(tree, 'root', { from: 'a7', to: 'a8', promotion: 'n' });
    expect(qRes?.tree.nodes[qRes.nodeId]?.move?.san).toBe('a8=Q+');
    expect(nRes?.tree.nodes[nRes.nodeId]?.move?.san).toBe('a8=N');
  });

  it('handles checkmate cleanly and prevents further moves', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
    const parsed = { initialFen: fen, fens: [fen], moves: [], headers: {} };
    const tree = createMoveTreeFromGame(parsed);

    const mate = playMoveInTree(tree, 'root', { from: 'd1', to: 'd8' });
    expect(mate).not.toBeNull();
    const mateNode = mate!.tree.nodes[mate!.nodeId]!;
    expect(mateNode.move?.isCheckmate).toBe(true);
    expect(mateNode.move?.san).toBe('Rd8#');

    // No legal moves after checkmate
    const afterMate = playMoveInTree(mate!.tree, mate!.nodeId, { from: 'g8', to: 'f8' });
    expect(afterMate).toBeNull();
  });

  it('handles fast repeated moves and multiple sibling branches cleanly without corrupting mainline', () => {
    const parsed = parsePgnGame(samplePgn);
    let tree = createMoveTreeFromGame(parsed);

    const moves: Array<{ from: Square; to: Square }> = [
      { from: 'b1', to: 'c3' },
      { from: 'd2', to: 'd4' },
      { from: 'f1', to: 'c4' },
      { from: 'f1', to: 'b5' },
      { from: 'b1', to: 'c3' }, // repeat existing branch -> should NOT duplicate
    ];

    const createdIds = new Set<string>();
    for (const mv of moves) {
      const res = playMoveInTree(tree, 'main-2', mv);
      expect(res).not.toBeNull();
      tree = res!.tree;
      createdIds.add(res!.nodeId);
    }

    // 4 unique side lines + mainline child main-3 = 5 children on main-2
    expect(createdIds.size).toBe(4);
    expect(tree.nodes['main-2']!.childrenIds.length).toBe(5);
    expect(getNextNodeId(tree, 'main-2')).toBe('main-3');
  });

  it('applies live evaluation to variation node without mutating mainline nodes', () => {
    const parsed = parsePgnGame(samplePgn);
    let tree = createMoveTreeFromGame(parsed);
    const parentEval = {
      fen: tree.nodes['main-2']!.fen,
      ply: 2,
      depth: 12,
      lines: [{ multipv: 1, score: { type: 'cp' as const, value: 30 }, pv: ['g1f3'], depth: 12 }],
    };
    tree = applyLiveEvalToNode(tree, 'main-2', parentEval);

    const branch = playMoveInTree(tree, 'main-2', { from: 'b1', to: 'c3' })!;
    tree = branch.tree;

    const varEval = {
      fen: tree.nodes[branch.nodeId]!.fen,
      ply: 3,
      depth: 12,
      lines: [{ multipv: 1, score: { type: 'cp' as const, value: 25 }, pv: ['g8f6'], depth: 12 }],
    };

    const withLive = applyLiveEvalToNode(tree, branch.nodeId, varEval, parentEval);
    expect(withLive.nodes[branch.nodeId]?.analyzed?.label).toBeDefined();
    expect(withLive.nodes['main-3']?.analyzed).toBeUndefined();
    expect(withLive.nodes['main-3']?.positionEval).toBeUndefined();
  });
});
