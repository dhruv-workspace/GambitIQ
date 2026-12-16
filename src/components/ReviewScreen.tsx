import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import {
  ArrowLeft,
  BarChart3,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Cpu,
  GitBranch,
  GitMerge,
  Play,
  Redo2,
  RotateCcw,
  Sparkles,
  Target,
  Undo2,
  X,
} from 'lucide-react';
import { ANALYSIS_CONFIG, LABEL_META } from '../config/analysis';
import {
  applyGameAnalysisToTree,
  applyLiveEvalToNode,
  createMoveTreeFromGame,
  deleteBranchInTree,
  findMainlineTransposition,
  getMainlineEndId,
  getNextNodeId,
  getPrevNodeId,
  getLegalMoveTargets,
  isDescendantOrSelf,
  isPromotionMove,
  playMoveInTree,
  playUciMoveInTree,
  type MoveTree,
  type PromotionPiece,
} from '../lib/moveTree';
import { LiveStockfishEngine, type EngineProgress } from '../lib/stockfishEngine';
import { parseUciMove, uciLineToSan, type ParsedGame } from '../lib/pgn';
import { formatEvalScore } from '../lib/scoring';
import type { EvalScore, GameAnalysis, GameSummaryItem, PositionEval } from '../types/chess';
import { BrandLogo } from './BrandLogo';
import { EvalBar } from './EvalBar';
import { EvalGraph } from './EvalGraph';
import { LabelPill } from './LabelBadge';
import { MoveTreeList } from './MoveTreeList';

interface ReviewScreenProps {
  game: GameSummaryItem;
  parsed: ParsedGame;
  analysis: GameAnalysis | null;
  currentPly: number;
  onSelectPly: (ply: number) => void;
  depth: number;
  onDepthChange: (depth: number) => void;
  isAnalyzing: boolean;
  progress: EngineProgress | null;
  analysisError: string | null;
  onStartAnalysis: () => void;
  onCancelAnalysis: () => void;
  onShowSummary: () => void;
  onStartPractice: () => void;
  onBackToGames: () => void;
  mistakeCount: number;
}

const PROMO_PIECES: Array<{ id: PromotionPiece; label: string; glyph: string }> = [
  { id: 'q', label: 'Queen', glyph: '♛' },
  { id: 'r', label: 'Rook', glyph: '♜' },
  { id: 'b', label: 'Bishop', glyph: '♝' },
  { id: 'n', label: 'Knight', glyph: '♞' },
];

export function ReviewScreen({
  game,
  parsed,
  analysis,
  currentPly,
  onSelectPly,
  depth,
  onDepthChange,
  isAnalyzing,
  progress,
  analysisError,
  onStartAnalysis,
  onCancelAnalysis,
  onShowSummary,
  onStartPractice,
  onBackToGames,
  mistakeCount,
}: ReviewScreenProps) {
  // Move tree state (game is mainline; user tries are branches). Never mutates `analysis`.
  const [tree, setTree] = useState<MoveTree>(() => createMoveTreeFromGame(parsed, analysis));
  const [activeNodeId, setActiveNodeId] = useState<string>(() =>
    currentPly > 0 ? `main-${currentPly}` : 'root',
  );
  // Remembers the exact mainline node where the user branched off so "Back to game" returns there
  const [returnToMainNodeId, setReturnToMainNodeId] = useState<string | null>(null);

  // Tap-to-move selection & promotion picker
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: Square; to: Square } | null>(
    null,
  );

  // Live "what if" engine state
  const [autoReply, setAutoReply] = useState(false);
  const [liveSearchingNodeId, setLiveSearchingNodeId] = useState<string | null>(null);
  const liveEngineRef = useRef<LiveStockfishEngine | null>(null);
  const autoReplyPendingForNodeRef = useRef<string | null>(null);
  const treeRef = useRef(tree);
  treeRef.current = tree;

  // Reset tree when switching to a different game
  useEffect(() => {
    liveEngineRef.current?.stop();
    setLiveSearchingNodeId(null);
    autoReplyPendingForNodeRef.current = null;
    setTree(createMoveTreeFromGame(parsed, analysis));
    setActiveNodeId(currentPly > 0 ? `main-${currentPly}` : 'root');
    setReturnToMainNodeId(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  // Attach completed full-game analysis onto mainline nodes ONLY (keeping user branches intact)
  useEffect(() => {
    if (!analysis) return;
    setTree((prev) => applyGameAnalysisToTree(prev, analysis));
  }, [analysis]);

  // Clean up live Stockfish worker on unmount
  useEffect(() => {
    return () => {
      liveEngineRef.current?.dispose();
      liveEngineRef.current = null;
    };
  }, []);

  const getLiveEngine = useCallback(() => {
    if (!liveEngineRef.current) {
      liveEngineRef.current = new LiveStockfishEngine();
    }
    return liveEngineRef.current;
  }, []);

  const stopLiveSearch = useCallback(() => {
    liveEngineRef.current?.stop();
    setLiveSearchingNodeId(null);
    autoReplyPendingForNodeRef.current = null;
  }, []);

  const activeNode = tree.nodes[activeNodeId] ?? tree.nodes[tree.rootId]!;
  const isExploring = !activeNode.isMainline;
  const activeMove = activeNode.move;
  const analyzedMove = activeNode.analyzed;
  const currentFen = activeNode.fen;

  // Check if current side line transposes to a mainline position (ignores move counters)
  const transpositionNode = useMemo(
    () => (isExploring ? findMainlineTransposition(tree, activeNode.id) : null),
    [tree, activeNode.id, isExploring],
  );

  // Sync mainline ply back to parent when navigating on the mainline
  useEffect(() => {
    if (activeNode.isMainline) {
      onSelectPly(activeNode.ply);
    }
  }, [activeNode.isMainline, activeNode.ply, onSelectPly]);

  // Start a live Stockfish search on a given node (canceling any prior search)
  const runLiveEvalForNode = useCallback(
    (nodeId: string, triggerAutoReply: boolean, parentEvalSnapshot?: PositionEval) => {
      if (isAnalyzing) return;
      const node = treeRef.current.nodes[nodeId];
      if (!node) return;

      const engine = getLiveEngine();
      setLiveSearchingNodeId(nodeId);
      autoReplyPendingForNodeRef.current = triggerAutoReply ? nodeId : null;

      // Capture the node's parent eval before async search if not passed
      const parentNode = node.parentId ? treeRef.current.nodes[node.parentId] : undefined;
      const evalBeforePos = parentEvalSnapshot ?? parentNode?.positionEval;

      const handleResult = (posEval: PositionEval, isFinal: boolean) => {
        setTree((prev) => {
          if (!prev.nodes[nodeId]) return prev;
          return applyLiveEvalToNode(prev, nodeId, posEval, evalBeforePos);
        });

        if (isFinal) {
          setLiveSearchingNodeId((cur) => (cur === nodeId ? null : cur));
          if (autoReplyPendingForNodeRef.current === nodeId) {
            autoReplyPendingForNodeRef.current = null;
            const replyUci = posEval.lines[0]?.pv[0];
            if (replyUci && !posEval.isTerminal) {
              // Play the engine's reply in the tree as a continuation of the variation
              const latestTree = treeRef.current;
              if (latestTree.nodes[nodeId]) {
                const replyRes = playUciMoveInTree(latestTree, nodeId, replyUci);
                if (replyRes) {
                  setTree(replyRes.tree);
                  treeRef.current = replyRes.tree;
                  setActiveNodeId(replyRes.nodeId);
                  setSelectedSquare(null);
                  setPendingPromotion(null);
                  // Analyze the engine's reply too (without auto-replying back to user)
                  setTimeout(() => {
                    runLiveEvalForNode(replyRes.nodeId, false, posEval);
                  }, 0);
                }
              }
            }
          }
        }
      };

      // Use a snappy depth for live exploration (capped modestly to feel instant, min 10)
      const liveDepth = Math.min(depth, 14);
      engine.search(node.fen, node.ply, liveDepth, {
        onUpdate: (posEval) => handleResult(posEval, false),
        onComplete: (posEval) => handleResult(posEval, true),
        onError: () => {
          setLiveSearchingNodeId((cur) => (cur === nodeId ? null : cur));
        },
      });
    },
    [depth, getLiveEngine, isAnalyzing],
  );

  const selectNode = useCallback(
    (nodeId: string) => {
      const target = treeRef.current.nodes[nodeId];
      if (!target) return;
      stopLiveSearch();
      setSelectedSquare(null);
      setPendingPromotion(null);
      setActiveNodeId(nodeId);
      if (target.isMainline) {
        setReturnToMainNodeId(null);
      }
      // If selecting an unanalyzed variation node while not batch analyzing, evaluate it live
      if (!target.isMainline && !target.positionEval && !isAnalyzing) {
        runLiveEvalForNode(nodeId, false);
      }
    },
    [isAnalyzing, runLiveEvalForNode, stopLiveSearch],
  );

  // Execute a legal move from the active position
  const commitMove = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece) => {
      const currTree = treeRef.current;
      const currNode = currTree.nodes[activeNodeId];
      if (!currNode) return false;

      // Remember exact mainline position if starting a brand new exploration
      const wasMainline = currNode.isMainline;
      const parentEvalSnapshot = currNode.positionEval;

      const res = playMoveInTree(currTree, activeNodeId, { from, to, promotion });
      if (!res) return false;

      // Position changed — immediately stop any old live search
      stopLiveSearch();
      setSelectedSquare(null);
      setPendingPromotion(null);

      setTree(res.tree);
      treeRef.current = res.tree;
      setActiveNodeId(res.nodeId);

      if (res.matchedMainline) {
        setReturnToMainNodeId(null);
      } else if (wasMainline && !returnToMainNodeId) {
        setReturnToMainNodeId(currNode.id);
      }

      // Trigger live Stockfish analysis on the new position
      const targetNode = res.tree.nodes[res.nodeId];
      if (targetNode && (!targetNode.isMainline || !targetNode.positionEval) && !isAnalyzing) {
        const shouldAutoReply = !res.matchedMainline && autoReply;
        // If parent has no eval yet, evaluate parent briefly? Otherwise run directly on new node.
        runLiveEvalForNode(res.nodeId, shouldAutoReply, parentEvalSnapshot);
      }

      return true;
    },
    [activeNodeId, autoReply, isAnalyzing, returnToMainNodeId, runLiveEvalForNode, stopLiveSearch],
  );

  // Handle drag-and-drop move
  const handlePieceDrop = (sourceSquare: Square, targetSquare: Square): boolean => {
    if (sourceSquare === targetSquare) return false;
    if (isPromotionMove(currentFen, sourceSquare, targetSquare)) {
      setPendingPromotion({ from: sourceSquare, to: targetSquare });
      return false;
    }
    return commitMove(sourceSquare, targetSquare);
  };

  // Handle tap-to-move (select piece, tap legal dot to move)
  const handleSquareClick = (square: Square) => {
    if (pendingPromotion) return;

    if (selectedSquare) {
      if (selectedSquare === square) {
        setSelectedSquare(null);
        return;
      }
      const targets = getLegalMoveTargets(currentFen, selectedSquare);
      const match = targets.find((t) => t.to === square);
      if (match) {
        if (match.isPromotion) {
          setPendingPromotion({ from: selectedSquare, to: square });
          return;
        }
        commitMove(selectedSquare, square);
        return;
      }
    }

    // Otherwise select piece if it belongs to the side to move
    try {
      const board = new Chess(currentFen);
      const piece = board.get(square);
      if (piece && piece.color === board.turn()) {
        setSelectedSquare(square);
      } else {
        setSelectedSquare(null);
      }
    } catch {
      setSelectedSquare(null);
    }
  };

  const handlePlayEngineReply = useCallback(() => {
    const replyUci = activeNode.positionEval?.lines[0]?.pv[0];
    if (!replyUci) return;
    const parsedReply = parseUciMove(replyUci);
    if (!parsedReply) return;
    commitMove(
      parsedReply.from as Square,
      parsedReply.to as Square,
      parsedReply.promotion as PromotionPiece | undefined,
    );
  }, [activeNode.positionEval, commitMove]);

  const handleBackToGame = useCallback(() => {
    stopLiveSearch();
    const targetId = returnToMainNodeId && tree.nodes[returnToMainNodeId] ? returnToMainNodeId : 'root';
    setReturnToMainNodeId(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setActiveNodeId(targetId);
  }, [returnToMainNodeId, stopLiveSearch, tree.nodes]);

  const handleRejoinGame = useCallback(() => {
    if (!transpositionNode) return;
    stopLiveSearch();
    setReturnToMainNodeId(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setActiveNodeId(transpositionNode.id);
  }, [stopLiveSearch, transpositionNode]);

  const handleDeleteBranch = useCallback(
    (branchRootId: string) => {
      const currentlyInDeletedBranch = isDescendantOrSelf(tree, branchRootId, activeNodeId);
      if (currentlyInDeletedBranch) {
        stopLiveSearch();
      }
      const { tree: nextTree, fallbackNodeId } = deleteBranchInTree(tree, branchRootId);
      setTree(nextTree);
      treeRef.current = nextTree;
      if (currentlyInDeletedBranch) {
        setActiveNodeId(fallbackNodeId);
        if (nextTree.nodes[fallbackNodeId]?.isMainline) {
          setReturnToMainNodeId(null);
        }
      }
    },
    [activeNodeId, stopLiveSearch, tree],
  );

  // Navigation helpers (Prev / Next / First / Last)
  const prevNodeId = getPrevNodeId(tree, activeNode.id);
  const nextNodeId = getNextNodeId(tree, activeNode.id);
  const mainlineEndId = useMemo(() => getMainlineEndId(tree), [tree]);

  const goFirst = useCallback(() => selectNode(tree.rootId), [selectNode, tree.rootId]);
  const goPrev = useCallback(() => {
    if (prevNodeId) selectNode(prevNodeId);
  }, [prevNodeId, selectNode]);
  const goNext = useCallback(() => {
    if (nextNodeId) selectNode(nextNodeId);
  }, [nextNodeId, selectNode]);
  const goLast = useCallback(() => {
    if (activeNode.isMainline) {
      selectNode(mainlineEndId);
    } else {
      let curr = activeNode.id;
      while (true) {
        const nxt = getNextNodeId(tree, curr);
        if (!nxt) break;
        curr = nxt;
      }
      selectNode(curr);
    }
  }, [activeNode.id, activeNode.isMainline, mainlineEndId, selectNode, tree]);

  // Keyboard navigation: Left / Right / Up / Down
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp' || e.key === 'Home') {
        e.preventDefault();
        goFirst();
      } else if (e.key === 'ArrowDown' || e.key === 'End') {
        e.preventDefault();
        goLast();
      } else if (e.key === 'Escape') {
        setSelectedSquare(null);
        setPendingPromotion(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goFirst, goLast, goNext, goPrev]);

  // Evaluation score for the eval bar
  const evalScore: EvalScore = useMemo(() => {
    return activeNode.positionEval?.lines[0]?.score ?? { type: 'cp', value: 0 };
  }, [activeNode.positionEval]);

  // Suggested reply from current position (for arrow when exploring or live-analyzing)
  const currentBestReplyUci = activeNode.positionEval?.lines[0]?.pv[0];
  const currentBestReplySanLine = useMemo(() => {
    const pv = activeNode.positionEval?.lines[0]?.pv ?? [];
    return uciLineToSan(activeNode.fen, pv, 8);
  }, [activeNode.fen, activeNode.positionEval]);

  // Arrows:
  // - When exploring a variation, show the engine's suggested reply for the opponent!
  // - When on mainline with analysis, show the engine's best move for the move that was just played.
  const customArrows = useMemo(() => {
    const arrows: Array<[Square, Square, string]> = [];
    if (isExploring && currentBestReplyUci) {
      const parsedReply = parseUciMove(currentBestReplyUci);
      if (parsedReply) {
        arrows.push([
          parsedReply.from as Square,
          parsedReply.to as Square,
          'rgba(56, 189, 248, 0.85)',
        ]);
      }
      return arrows;
    }

    if (analyzedMove?.bestMoveUci) {
      const parsedBest = parseUciMove(analyzedMove.bestMoveUci);
      if (parsedBest) {
        const color =
          analyzedMove.bestMoveUci === activeMove?.uci
            ? 'rgba(74, 222, 128, 0.72)'
            : 'rgba(56, 189, 248, 0.85)';
        arrows.push([parsedBest.from as Square, parsedBest.to as Square, color]);
      }
    } else if (currentBestReplyUci && activeNode.positionEval) {
      const parsedReply = parseUciMove(currentBestReplyUci);
      if (parsedReply) {
        arrows.push([
          parsedReply.from as Square,
          parsedReply.to as Square,
          'rgba(56, 189, 248, 0.75)',
        ]);
      }
    }
    return arrows;
  }, [
    activeMove?.uci,
    activeNode.positionEval,
    analyzedMove?.bestMoveUci,
    currentBestReplyUci,
    isExploring,
  ]);

  // Square styles: last move highlight + selected piece + legal move dots/rings
  const customSquareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};

    if (activeMove) {
      const accent = analyzedMove
        ? `${LABEL_META[analyzedMove.label].color}33`
        : 'rgba(250, 204, 21, 0.25)';
      styles[activeMove.from] = { backgroundColor: accent };
      styles[activeMove.to] = { backgroundColor: accent };
    }

    if (selectedSquare) {
      styles[selectedSquare] = {
        ...styles[selectedSquare],
        backgroundColor: 'rgba(56, 189, 248, 0.42)',
      };
      const targets = getLegalMoveTargets(currentFen, selectedSquare);
      for (const t of targets) {
        styles[t.to] = t.isCapture
          ? {
              ...styles[t.to],
              background:
                'radial-gradient(circle, transparent 58%, rgba(56, 189, 248, 0.72) 62%, rgba(56, 189, 248, 0.72) 72%, transparent 76%)',
            }
          : {
              ...styles[t.to],
              background:
                'radial-gradient(circle, rgba(15, 23, 42, 0.55) 22%, transparent 25%)',
            };
      }
    }

    return styles;
  }, [activeMove, analyzedMove, currentFen, selectedSquare]);

  const progressPct =
    progress && progress.total > 0
      ? Math.round(
          ((progress.current + progress.currentDepth / progress.targetDepth) / progress.total) *
            100,
        )
      : 0;

  const myName = game.myColor === 'w' ? game.whiteUsername : game.blackUsername;
  const myRating = game.myColor === 'w' ? game.whiteRating : game.blackRating;
  const oppName = game.myColor === 'w' ? game.blackUsername : game.whiteUsername;
  const oppRating = game.myColor === 'w' ? game.blackRating : game.whiteRating;

  const showEvalBar = Boolean(analysis || activeNode.positionEval);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-3 py-3 sm:px-6 sm:py-5">
      {/* Header */}
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3 sm:mb-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              stopLiveSearch();
              onBackToGames();
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 transition hover:border-slate-700 hover:text-white"
            aria-label="Back to games list"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <BrandLogo size="sm" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {analysis && (
            <>
              <button
                type="button"
                onClick={onShowSummary}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-sky-500/40 hover:text-white"
              >
                <BarChart3 className="h-3.5 w-3.5 text-sky-400" />
                Summary
              </button>
              <button
                type="button"
                onClick={onStartPractice}
                disabled={mistakeCount === 0}
                className="inline-flex items-center gap-1.5 rounded-xl border border-orange-500/40 bg-orange-500/15 px-3 py-1.5 text-xs font-semibold text-orange-200 transition hover:bg-orange-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Target className="h-3.5 w-3.5" />
                Practice ({mistakeCount})
              </button>
            </>
          )}
        </div>
      </header>

      {/* Exploring Banner */}
      {isExploring && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2.5 text-sm text-amber-100">
          <div className="flex items-center gap-2 font-semibold">
            <GitBranch className="h-4 w-4 text-amber-300" />
            <span>You are exploring a side line</span>
            <span className="hidden text-xs font-normal text-amber-200/80 sm:inline">
              (Game accuracy &amp; counts are unchanged)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {transpositionNode && (
              <button
                type="button"
                onClick={handleRejoinGame}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/30"
              >
                <GitMerge className="h-3.5 w-3.5" />
                Rejoin game (move {Math.ceil(transpositionNode.ply / 2)})
              </button>
            )}
            <button
              type="button"
              onClick={handleBackToGame}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
            >
              Back to game
            </button>
          </div>
        </div>
      )}

      {/* Main layout */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,560px)_1fr] lg:items-start lg:gap-6">
        {/* Board column */}
        <div className="flex flex-col gap-2.5">
          {/* Opponent bar */}
          <div className="flex items-center justify-between px-1 text-sm">
            <div className="flex items-center gap-2">
              <span
                className={`h-3 w-3 rounded-full border ${
                  game.myColor === 'w'
                    ? 'border-slate-500 bg-slate-800'
                    : 'border-slate-300 bg-slate-100'
                }`}
              />
              <span className="font-semibold text-slate-200">{oppName}</span>
              <span className="font-mono text-xs text-slate-400">{oppRating}</span>
            </div>
            {analysis && (
              <span className="font-mono text-xs font-semibold text-slate-400">
                {(game.myColor === 'w' ? analysis.black.accuracy : analysis.white.accuracy).toFixed(
                  1,
                )}
                % acc
              </span>
            )}
          </div>

          {/* Eval bar + Board */}
          <div className="flex items-stretch gap-2">
            {showEvalBar && (
              <EvalBar score={evalScore} orientation={game.myColor} className="self-stretch" />
            )}
            <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-2xl shadow-black/50">
              <Chessboard
                id="review-board"
                position={currentFen}
                boardOrientation={game.myColor === 'w' ? 'white' : 'black'}
                arePiecesDraggable={!isAnalyzing && !pendingPromotion}
                onPieceDrop={handlePieceDrop}
                onSquareClick={handleSquareClick}
                onPieceDragBegin={(_piece, sourceSquare) => setSelectedSquare(sourceSquare)}
                animationDuration={150}
                customArrows={customArrows}
                customSquareStyles={customSquareStyles}
                customDarkSquareStyle={{ backgroundColor: '#334155' }}
                customLightSquareStyle={{ backgroundColor: '#94a3b8' }}
              />

              {/* Promotion picker overlay */}
              {pendingPromotion && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs">
                  <div className="rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
                    <p className="mb-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Promote pawn to
                    </p>
                    <div className="flex gap-2">
                      {PROMO_PIECES.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            const { from, to } = pendingPromotion;
                            commitMove(from, to, p.id);
                          }}
                          className="flex h-14 w-14 flex-col items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-2xl text-slate-100 transition hover:border-sky-400 hover:bg-sky-500/20"
                          title={p.label}
                          aria-label={`Promote to ${p.label}`}
                        >
                          <span>{p.glyph}</span>
                          <span className="text-[9px] font-semibold uppercase text-slate-400">
                            {p.id}
                          </span>
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingPromotion(null)}
                      className="mt-3 w-full rounded-lg py-1 text-xs font-medium text-slate-400 hover:text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Player bar */}
          <div className="flex items-center justify-between px-1 text-sm">
            <div className="flex items-center gap-2">
              <span
                className={`h-3 w-3 rounded-full border ${
                  game.myColor === 'w'
                    ? 'border-slate-300 bg-slate-100'
                    : 'border-slate-500 bg-slate-800'
                }`}
              />
              <span className="font-semibold text-white">{myName}</span>
              <span className="font-mono text-xs text-slate-400">{myRating}</span>
              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                You
              </span>
            </div>
            {analysis && (
              <span className="font-mono text-xs font-semibold text-sky-300">
                {(game.myColor === 'w' ? analysis.white.accuracy : analysis.black.accuracy).toFixed(
                  1,
                )}
                % acc
              </span>
            )}
          </div>

          {/* Replay controls (Undo / Redo / First / Last) */}
          <div className="flex items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-900/80 p-1.5">
            <button
              type="button"
              onClick={goFirst}
              disabled={!prevNodeId}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-35"
              aria-label="First move"
              title="First move (↑)"
            >
              <ChevronFirst className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={goPrev}
              disabled={!prevNodeId}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-35"
              aria-label="Undo / Previous move"
              title="Previous move (←)"
            >
              {isExploring ? <Undo2 className="h-4 w-4" /> : <ChevronLeft className="h-5 w-5" />}
            </button>
            <span className="px-2 font-mono text-xs font-semibold text-slate-400">
              {isExploring ? `Var ${activeNode.ply}` : `${activeNode.ply}/${parsed.moves.length}`}
            </span>
            <button
              type="button"
              onClick={goNext}
              disabled={!nextNodeId}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-35"
              aria-label="Redo / Next move"
              title="Next move (→)"
            >
              {isExploring ? <Redo2 className="h-4 w-4" /> : <ChevronRight className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={goLast}
              disabled={!nextNodeId}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-35"
              aria-label="Last move"
              title="Last move (↓)"
            >
              <ChevronLast className="h-5 w-5" />
            </button>
          </div>

          {/* Interactive "what if" reply controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">
            <button
              type="button"
              disabled={!currentBestReplyUci || isAnalyzing}
              onClick={handlePlayEngineReply}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Play engine reply
              {currentBestReplySanLine[0] ? ` (${currentBestReplySanLine[0]})` : ''}
            </button>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-300 select-none">
              <input
                type="checkbox"
                checked={autoReply}
                onChange={(e) => setAutoReply(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-800 accent-sky-500"
              />
              Auto reply
            </label>
          </div>

          <p className="hidden text-center text-[11px] text-slate-500 sm:block">
            Drag or tap any legal piece to explore &ldquo;what if&rdquo; lines · ← → keys step
            through moves
          </p>
        </div>

        {/* Side panel */}
        <div className="flex flex-col gap-3">
          {/* Engine control card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Cpu className="h-4 w-4 text-sky-400" />
                <span>Stockfish 19 Analysis</span>
              </div>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 font-mono text-xs text-slate-300">
                Depth {depth}
              </span>
            </div>

            {isAnalyzing ? (
              <div className="mt-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>
                    Analyzing position{' '}
                    {progress ? Math.min(progress.current + 1, progress.total) : 1}/
                    {progress?.total ?? parsed.fens.length}
                  </span>
                  <span className="font-mono font-semibold text-sky-300">
                    {Math.min(100, progressPct)}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(2, progressPct))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">
                    MultiPV 2 · SF 19 lite single-thread
                  </span>
                  <button
                    type="button"
                    onClick={onCancelAnalysis}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <label htmlFor="depth-slider" className="text-xs font-medium text-slate-400">
                    Depth
                  </label>
                  <input
                    id="depth-slider"
                    type="range"
                    min={ANALYSIS_CONFIG.depth.min}
                    max={ANALYSIS_CONFIG.depth.max}
                    step={1}
                    value={depth}
                    onChange={(e) => onDepthChange(Number(e.target.value))}
                    className="h-1.5 flex-1 cursor-pointer accent-sky-400"
                  />
                  <span className="w-6 text-right font-mono text-xs text-slate-300">{depth}</span>
                </div>

                {analysisError && (
                  <p className="text-xs text-rose-400" role="alert">
                    {analysisError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => {
                    stopLiveSearch();
                    onStartAnalysis();
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400"
                >
                  {analysis ? (
                    <>
                      <RotateCcw className="h-4 w-4" />
                      Re-analyze game at depth {depth}
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Analyze game (depth {depth})
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Move coach / Live analysis card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 sm:p-4">
            {activeMove ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-lg font-bold text-white">
                      {activeMove.moveNumber}.{activeMove.color === 'b' ? '..' : ''} {activeMove.san}
                    </span>
                    {analyzedMove && <LabelPill label={analyzedMove.label} compact />}
                    {isExploring && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        Side line
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {liveSearchingNodeId === activeNode.id && (
                      <span
                        className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-600 border-t-sky-400"
                        title="Evaluating live…"
                      />
                    )}
                    <span className="rounded-lg bg-slate-950 px-2.5 py-1 font-mono text-xs font-bold text-slate-200">
                      {activeNode.positionEval ? formatEvalScore(evalScore) : '—'}
                    </span>
                  </div>
                </div>

                {analyzedMove?.openingName && (
                  <p className="text-xs font-medium text-amber-200">
                    Opening: {analyzedMove.openingName}
                  </p>
                )}

                {analyzedMove?.reason ? (
                  <p className="rounded-xl border border-slate-700/70 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
                    {analyzedMove.reason}
                  </p>
                ) : analyzedMove ? (
                  <p className="text-xs text-slate-400">
                    {LABEL_META[analyzedMove.label].description}
                  </p>
                ) : liveSearchingNodeId === activeNode.id ? (
                  <p className="text-xs text-slate-400">Evaluating this variation with Stockfish 19…</p>
                ) : (
                  <p className="text-xs text-slate-400">
                    Play another move or run analysis to see feedback.
                  </p>
                )}

                {analyzedMove?.bestMoveSan && analyzedMove.bestMoveUci !== activeMove.uci && (
                  <div className="space-y-1 border-t border-slate-800 pt-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sky-300">
                        Better move: {analyzedMove.bestMoveSan}
                      </span>
                      <span className="font-mono text-slate-500">
                        −{analyzedMove.winPctLost.toFixed(1)}% win
                      </span>
                    </div>
                    {analyzedMove.bestLineSan.length > 0 && (
                      <p className="font-mono text-[11px] leading-relaxed text-slate-400">
                        Line: {analyzedMove.bestLineSan.join(' ')}
                      </p>
                    )}
                  </div>
                )}

                {/* Opponent suggested reply line when exploring */}
                {isExploring && currentBestReplySanLine.length > 0 && (
                  <div className="space-y-1 border-t border-slate-800 pt-2 text-xs">
                    <span className="font-semibold text-emerald-300">
                      Engine reply: {currentBestReplySanLine[0]}
                    </span>
                    <p className="font-mono text-[11px] leading-relaxed text-slate-400">
                      Best line: {currentBestReplySanLine.join(' ')}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between text-sm text-slate-400">
                <span>Starting position</span>
                <span className="rounded-lg bg-slate-950 px-2.5 py-1 font-mono text-xs font-bold text-slate-200">
                  {activeNode.positionEval ? formatEvalScore(evalScore) : '0.0'}
                </span>
              </div>
            )}
          </div>

          {/* Evaluation graph (mainline game evals only — never changed by variations) */}
          {analysis && (
            <EvalGraph
              positions={analysis.positions}
              moves={analysis.moves}
              currentPly={activeNode.isMainline ? activeNode.ply : Math.min(currentPly, analysis.positions.length - 1)}
              onSelectPly={(ply) => selectNode(ply > 0 ? `main-${ply}` : 'root')}
            />
          )}

          {/* Move tree list with indented branches & delete buttons */}
          <MoveTreeList
            tree={tree}
            activeNodeId={activeNode.id}
            pgnResult={game.pgnResult}
            onSelectNode={selectNode}
            onDeleteBranch={handleDeleteBranch}
          />
        </div>
      </div>
    </div>
  );
}
