import { Chess, type Square } from 'chess.js';
import type {
  AnalyzedMove,
  GameAnalysis,
  ParsedMove,
  PlayerColor,
  PositionEval,
} from '../types/chess';
import { classifyMove } from './labels';
import { uciLineToSan, type ParsedGame } from './pgn';
import { winPercentLostToAccuracy } from './scoring';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export interface NodeAnalysis {
  label: AnalyzedMove['label'];
  reason?: string;
  openingName?: string;
  evalBefore: AnalyzedMove['evalBefore'];
  evalAfter: AnalyzedMove['evalAfter'];
  winPctBefore: number;
  winPctAfter: number;
  winPctLost: number;
  accuracy: number;
  bestMoveUci?: string;
  bestMoveSan?: string;
  bestLineUci: string[];
  bestLineSan: string[];
  secondBestScore?: AnalyzedMove['secondBestScore'];
}

export interface MoveNode {
  id: string;
  parentId: string | null;
  childrenIds: string[];
  isMainline: boolean;
  ply: number;
  fen: string;
  /** Piece placement, side to move, castling rights, en passant square (ignores move counters). */
  positionKey: string;
  move?: ParsedMove;
  positionEval?: PositionEval;
  analyzed?: NodeAnalysis;
}

export interface MoveTree {
  rootId: string;
  nodes: Record<string, MoveNode>;
  nextVarId: number;
}

/**
 * Normalize a FEN for transposition / rejoin comparison:
 * piece placement, side to move, castling rights, en passant square.
 * Intentionally ignores halfmove clock and fullmove number.
 */
export function positionKeyForFen(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return `${parts[0] ?? ''} ${parts[1] ?? ''} ${parts[2] ?? '-'} ${parts[3] ?? '-'}`;
}

export function createMoveTreeFromGame(
  parsed: ParsedGame,
  analysis: GameAnalysis | null = null,
): MoveTree {
  const nodes: Record<string, MoveNode> = {};
  const rootId = 'root';

  nodes[rootId] = {
    id: rootId,
    parentId: null,
    childrenIds: [],
    isMainline: true,
    ply: 0,
    fen: parsed.initialFen,
    positionKey: positionKeyForFen(parsed.initialFen),
    positionEval: analysis?.positions[0],
  };

  let prevId = rootId;
  for (let i = 0; i < parsed.moves.length; i++) {
    const move = parsed.moves[i]!;
    const id = `main-${move.ply}`;
    const analyzedMove = analysis?.moves[i];

    nodes[id] = {
      id,
      parentId: prevId,
      childrenIds: [],
      isMainline: true,
      ply: move.ply,
      fen: move.fenAfter,
      positionKey: positionKeyForFen(move.fenAfter),
      move,
      positionEval: analysis?.positions[i + 1],
      analyzed: analyzedMove
        ? {
            label: analyzedMove.label,
            reason: analyzedMove.reason,
            openingName: analyzedMove.openingName,
            evalBefore: analyzedMove.evalBefore,
            evalAfter: analyzedMove.evalAfter,
            winPctBefore: analyzedMove.winPctBefore,
            winPctAfter: analyzedMove.winPctAfter,
            winPctLost: analyzedMove.winPctLost,
            accuracy: analyzedMove.accuracy,
            bestMoveUci: analyzedMove.bestMoveUci,
            bestMoveSan: analyzedMove.bestMoveSan,
            bestLineUci: analyzedMove.bestLineUci,
            bestLineSan: analyzedMove.bestLineSan,
            secondBestScore: analyzedMove.secondBestScore,
          }
        : undefined,
    };

    nodes[prevId]!.childrenIds.push(id);
    prevId = id;
  }

  return {
    rootId,
    nodes,
    nextVarId: 1,
  };
}

/**
 * Attach/refresh GameAnalysis onto mainline nodes ONLY, preserving any user side lines intact.
 */
export function applyGameAnalysisToTree(tree: MoveTree, analysis: GameAnalysis): MoveTree {
  const nodes: Record<string, MoveNode> = { ...tree.nodes };

  const root = nodes[tree.rootId];
  if (root) {
    nodes[tree.rootId] = {
      ...root,
      positionEval: analysis.positions[0],
    };
  }

  for (let i = 0; i < analysis.moves.length; i++) {
    const m = analysis.moves[i]!;
    const id = `main-${m.ply}`;
    const existing = nodes[id];
    if (!existing) continue;
    nodes[id] = {
      ...existing,
      positionEval: analysis.positions[i + 1],
      analyzed: {
        label: m.label,
        reason: m.reason,
        openingName: m.openingName,
        evalBefore: m.evalBefore,
        evalAfter: m.evalAfter,
        winPctBefore: m.winPctBefore,
        winPctAfter: m.winPctAfter,
        winPctLost: m.winPctLost,
        accuracy: m.accuracy,
        bestMoveUci: m.bestMoveUci,
        bestMoveSan: m.bestMoveSan,
        bestLineUci: m.bestLineUci,
        bestLineSan: m.bestLineSan,
        secondBestScore: m.secondBestScore,
      },
    };
  }

  return {
    ...tree,
    nodes,
  };
}

export interface LegalMoveTarget {
  to: Square;
  isCapture: boolean;
  isPromotion: boolean;
}

export function getLegalMoveTargets(fen: string, fromSquare: Square): LegalMoveTarget[] {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }
  const moves = chess.moves({ square: fromSquare, verbose: true });
  const byTo = new Map<Square, LegalMoveTarget>();
  for (const m of moves) {
    const to = m.to as Square;
    if (!byTo.has(to)) {
      byTo.set(to, {
        to,
        isCapture: Boolean(m.captured) || m.flags.includes('e'),
        isPromotion: Boolean(m.promotion),
      });
    }
  }
  return Array.from(byTo.values());
}

export function isPromotionMove(fen: string, from: Square, to: Square): boolean {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return false;
  }
  const moves = chess.moves({ square: from, verbose: true });
  return moves.some((m) => m.to === to && Boolean(m.promotion));
}

export interface PlayMoveResult {
  tree: MoveTree;
  nodeId: string;
  isNew: boolean;
  matchedMainline: boolean;
}

/**
 * Play a legal move from `parentNodeId`.
 * - If it matches an existing child (mainline or existing variation), step forward to it.
 * - Otherwise create a new side line node without overwriting the original game.
 */
export function playMoveInTree(
  tree: MoveTree,
  parentNodeId: string,
  moveInput: { from: Square; to: Square; promotion?: PromotionPiece },
): PlayMoveResult | null {
  const parent = tree.nodes[parentNodeId];
  if (!parent) return null;

  let chess: Chess;
  try {
    chess = new Chess(parent.fen);
  } catch {
    return null;
  }

  let applied;
  try {
    applied = chess.move({
      from: moveInput.from,
      to: moveInput.to,
      promotion: moveInput.promotion,
    });
  } catch {
    return null;
  }
  if (!applied) return null;

  const uci = `${applied.from}${applied.to}${applied.promotion ?? ''}`;

  // Check existing children (mainline first)
  const existingChildren = parent.childrenIds
    .map((id) => tree.nodes[id])
    .filter((n): n is MoveNode => Boolean(n));

  const matched = existingChildren.find((child) => child.move?.uci === uci);
  if (matched) {
    return {
      tree,
      nodeId: matched.id,
      isNew: false,
      matchedMainline: matched.isMainline,
    };
  }

  const newId = `var-${tree.nextVarId}`;
  const ply = parent.ply + 1;
  const moveNumber = Math.ceil(ply / 2);
  const fenAfter = chess.fen();

  const parsedMove: ParsedMove = {
    ply,
    moveNumber,
    color: applied.color as PlayerColor,
    san: applied.san,
    uci,
    from: applied.from,
    to: applied.to,
    piece: applied.piece,
    captured: applied.captured,
    promotion: applied.promotion,
    fenBefore: parent.fen,
    fenAfter,
    isCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
  };

  const newNode: MoveNode = {
    id: newId,
    parentId: parent.id,
    childrenIds: [],
    isMainline: false,
    ply,
    fen: fenAfter,
    positionKey: positionKeyForFen(fenAfter),
    move: parsedMove,
  };

  const updatedParent: MoveNode = {
    ...parent,
    childrenIds: [...parent.childrenIds, newId],
  };

  return {
    tree: {
      rootId: tree.rootId,
      nextVarId: tree.nextVarId + 1,
      nodes: {
        ...tree.nodes,
        [parent.id]: updatedParent,
        [newId]: newNode,
      },
    },
    nodeId: newId,
    isNew: true,
    matchedMainline: false,
  };
}

/**
 * Play a UCI move (e.g. from Stockfish's best move suggestion) from `parentNodeId`.
 */
export function playUciMoveInTree(
  tree: MoveTree,
  parentNodeId: string,
  uci: string,
): PlayMoveResult | null {
  if (uci.length < 4) return null;
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const promo = uci.length >= 5 ? (uci[4] as PromotionPiece) : undefined;
  return playMoveInTree(tree, parentNodeId, { from, to, promotion: promo });
}

/**
 * Delete a variation node and its entire descendant subtree.
 * Never deletes root or mainline nodes.
 */
export function deleteBranchInTree(
  tree: MoveTree,
  nodeId: string,
): { tree: MoveTree; fallbackNodeId: string } {
  const target = tree.nodes[nodeId];
  if (!target || target.isMainline || !target.parentId) {
    return { tree, fallbackNodeId: nodeId };
  }

  const parent = tree.nodes[target.parentId];
  if (!parent) {
    return { tree, fallbackNodeId: tree.rootId };
  }

  const nextNodes: Record<string, MoveNode> = { ...tree.nodes };

  // Collect entire subtree to delete
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = nextNodes[id];
    if (!node) continue;
    for (const childId of node.childrenIds) {
      stack.push(childId);
    }
    delete nextNodes[id];
  }

  nextNodes[parent.id] = {
    ...parent,
    childrenIds: parent.childrenIds.filter((cid) => cid !== nodeId),
  };

  return {
    tree: {
      ...tree,
      nodes: nextNodes,
    },
    fallbackNodeId: parent.id,
  };
}

/**
 * Return the next node when stepping forward:
 * - On the mainline, ALWAYS follow the mainline child (ignoring side lines at that branch point).
 * - Inside a side line, follow its first child.
 */
export function getNextNodeId(tree: MoveTree, nodeId: string): string | null {
  const node = tree.nodes[nodeId];
  if (!node || node.childrenIds.length === 0) return null;

  if (node.isMainline) {
    const mainChild = node.childrenIds.find((cid) => tree.nodes[cid]?.isMainline);
    if (mainChild) return mainChild;
  }

  return node.childrenIds[0] ?? null;
}

export function getPrevNodeId(tree: MoveTree, nodeId: string): string | null {
  const node = tree.nodes[nodeId];
  if (!node) return null;
  return node.parentId;
}

export function getMainlineEndId(tree: MoveTree): string {
  let curr = tree.rootId;
  while (true) {
    const next = getNextNodeId(tree, curr);
    if (!next || !tree.nodes[next]?.isMainline) return curr;
    curr = next;
  }
}

export function getMainlineNodes(tree: MoveTree): MoveNode[] {
  const out: MoveNode[] = [];
  let curr: string | null = tree.rootId;
  while (curr) {
    const node: MoveNode | undefined = tree.nodes[curr];
    if (!node) break;
    out.push(node);
    const nextMain: string | undefined = node.childrenIds.find(
      (cid: string) => tree.nodes[cid]?.isMainline,
    );
    curr = nextMain ?? null;
  }
  return out;
}

/**
 * Find a mainline node matching the current variation node's position
 * (comparing piece placement, side to move, castling rights, en passant only).
 */
export function findMainlineTransposition(tree: MoveTree, nodeId: string): MoveNode | null {
  const node = tree.nodes[nodeId];
  if (!node || node.isMainline) return null;

  const targetKey = node.positionKey;
  let curr: string | null = tree.rootId;
  while (curr) {
    const m: MoveNode | undefined = tree.nodes[curr];
    if (!m) break;
    if (m.positionKey === targetKey) {
      return m;
    }
    const nextMain: string | undefined = m.childrenIds.find(
      (cid: string) => tree.nodes[cid]?.isMainline,
    );
    curr = nextMain ?? null;
  }
  return null;
}

/**
 * Walk a variation node's branch root (the first non-mainline node descending from the mainline).
 */
export function getBranchRootId(tree: MoveTree, nodeId: string): string | null {
  let curr: MoveNode | undefined = tree.nodes[nodeId];
  if (!curr || curr.isMainline) return null;
  while (curr.parentId) {
    const parent: MoveNode | undefined = tree.nodes[curr.parentId];
    if (!parent || parent.isMainline) {
      return curr.id;
    }
    curr = parent;
  }
  return curr.id;
}

/**
 * Check if `candidateId` is inside the subtree rooted at `branchRootId`.
 */
export function isDescendantOrSelf(tree: MoveTree, branchRootId: string, candidateId: string): boolean {
  let curr: MoveNode | undefined = tree.nodes[candidateId];
  while (curr) {
    if (curr.id === branchRootId) return true;
    curr = curr.parentId ? tree.nodes[curr.parentId] : undefined;
  }
  return false;
}

/**
 * Attach a live Stockfish PositionEval to a single node, computing its move label
 * using the exact same `classifyMove` rules as the full game review.
 * Does NOT alter any mainline accuracy or move counts.
 */
export function applyLiveEvalToNode(
  tree: MoveTree,
  nodeId: string,
  evalPos: PositionEval,
  parentEvalPos?: PositionEval,
): MoveTree {
  const node = tree.nodes[nodeId];
  if (!node) return tree;

  let analyzed: NodeAnalysis | undefined = node.analyzed;

  // Compute label for variation moves using the parent's evalBefore and this move's evalAfter
  if (node.move && !node.isMainline) {
    const parent = node.parentId ? tree.nodes[node.parentId] : undefined;
    const evalBeforePos = parentEvalPos ?? parent?.positionEval;
    if (evalBeforePos) {
      const classified = classifyMove({
        move: node.move,
        evalBeforePos,
        evalAfterPos: evalPos,
        previousMoveWinPctLost: parent?.analyzed?.winPctLost,
        inOpeningBook: parent?.analyzed?.label === 'theory' || (parent?.ply ?? 0) === 0,
      });

      const pv1 = evalBeforePos.lines.find((l) => l.multipv === 1) ?? evalBeforePos.lines[0];
      const bestLineUci = pv1?.pv ?? [];
      const bestLineSan = uciLineToSan(node.move.fenBefore, bestLineUci, 8);
      const accuracy =
        classified.label === 'theory' ? 100 : winPercentLostToAccuracy(classified.winPctLost);

      analyzed = {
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
        bestMoveSan: bestLineSan[0],
        bestLineUci,
        bestLineSan,
        secondBestScore: classified.secondBestScore,
      };
    }
  }

  return {
    ...tree,
    nodes: {
      ...tree.nodes,
      [nodeId]: {
        ...node,
        positionEval: evalPos,
        analyzed,
      },
    },
  };
}
