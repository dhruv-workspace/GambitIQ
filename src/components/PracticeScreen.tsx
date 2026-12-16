import { useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  Lightbulb,
  RotateCcw,
  Trophy,
  XCircle,
} from 'lucide-react';
import { parseUciMove } from '../lib/pgn';
import type { AnalyzedMove, GameSummaryItem } from '../types/chess';
import { BrandLogo } from './BrandLogo';
import { LabelPill } from './LabelBadge';

interface PracticeScreenProps {
  game: GameSummaryItem;
  mistakes: AnalyzedMove[];
  onExit: () => void;
  onShowSummary: () => void;
}

type AttemptState = 'idle' | 'correct' | 'wrong' | 'revealed';

export function PracticeScreen({ game, mistakes, onExit, onShowSummary }: PracticeScreenProps) {
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<AttemptState>('idle');
  const [showHint, setShowHint] = useState(false);
  const [lastTriedSan, setLastTriedSan] = useState<string | null>(null);
  const [solvedSet, setSolvedSet] = useState<Set<number>>(() => new Set());
  const [finished, setFinished] = useState(false);

  const item = mistakes[index];

  const bestMoveParsed = useMemo(() => parseUciMove(item?.bestMoveUci), [item]);

  const boardFen = useMemo(() => {
    if (!item) return new Chess().fen();
    if (status === 'correct' || status === 'revealed') {
      if (bestMoveParsed) {
        try {
          const c = new Chess(item.fenBefore);
          c.move({
            from: bestMoveParsed.from,
            to: bestMoveParsed.to,
            promotion: bestMoveParsed.promotion,
          });
          return c.fen();
        } catch {
          return item.fenBefore;
        }
      }
    }
    return item.fenBefore;
  }, [item, status, bestMoveParsed]);

  const customArrows = useMemo(() => {
    if (!bestMoveParsed) return [];
    if (status === 'revealed' || status === 'correct') {
      return [
        [bestMoveParsed.from as Square, bestMoveParsed.to as Square, 'rgba(74, 222, 128, 0.85)'] as [
          Square,
          Square,
          string,
        ],
      ];
    }
    return [];
  }, [bestMoveParsed, status]);

  const customSquareStyles = useMemo(() => {
    if (!bestMoveParsed) return {};
    if (showHint && status !== 'correct' && status !== 'revealed') {
      return {
        [bestMoveParsed.from]: {
          backgroundColor: 'rgba(250, 204, 21, 0.45)',
          boxShadow: 'inset 0 0 0 2px rgba(250, 204, 21, 0.9)',
        },
      };
    }
    return {};
  }, [bestMoveParsed, showHint, status]);

  const handlePieceDrop = (sourceSquare: Square, targetSquare: Square): boolean => {
    if (!item || !bestMoveParsed) return false;
    if (status === 'correct' || status === 'revealed') return false;

    const chess = new Chess(item.fenBefore);
    let moved;
    try {
      moved = chess.move({
        from: sourceSquare,
        to: targetSquare,
        promotion: 'q',
      });
    } catch {
      return false;
    }
    if (!moved) return false;

    const uciPlayed = `${moved.from}${moved.to}${moved.promotion ?? ''}`;
    const isExactBest =
      uciPlayed === item.bestMoveUci ||
      (moved.from === bestMoveParsed.from && moved.to === bestMoveParsed.to);

    setLastTriedSan(moved.san);

    if (isExactBest) {
      setStatus('correct');
      setSolvedSet((prev) => {
        const next = new Set(prev);
        next.add(item.ply);
        return next;
      });
    } else {
      setStatus('wrong');
    }

    return true;
  };

  const resetCurrent = () => {
    setStatus('idle');
    setLastTriedSan(null);
  };

  const goNext = () => {
    if (index + 1 >= mistakes.length) {
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
      setStatus('idle');
      setShowHint(false);
      setLastTriedSan(null);
    }
  };

  if (mistakes.length === 0) {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col items-center justify-center px-4 text-center">
        <Trophy className="mb-4 h-12 w-12 text-emerald-400" />
        <h1 className="text-2xl font-bold text-white">No major mistakes to practice!</h1>
        <p className="mt-2 text-sm text-slate-400">
          You played a super clean game with no mistakes, missed chances, or blunders.
        </p>
        <button
          type="button"
          onClick={onExit}
          className="mt-6 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400"
        >
          Back to review
        </button>
      </div>
    );
  }

  if (finished) {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col items-center justify-center px-4 text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/15">
          <Trophy className="h-8 w-8 text-emerald-400" />
        </div>
        <h1 className="text-3xl font-extrabold text-white">Practice complete</h1>
        <p className="mt-2 text-sm text-slate-300">
          You solved{' '}
          <span className="font-mono font-bold text-emerald-300">
            {solvedSet.size} / {mistakes.length}
          </span>{' '}
          positions on your own.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              setIndex(0);
              setStatus('idle');
              setShowHint(false);
              setLastTriedSan(null);
              setSolvedSet(new Set());
              setFinished(false);
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4" />
            Practice again
          </button>
          <button
            type="button"
            onClick={onShowSummary}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400"
          >
            Back to summary
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-3 py-4 sm:px-6 sm:py-6">
      <header className="mb-4 flex items-center justify-between border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 transition hover:border-slate-700 hover:text-white"
            aria-label="Back to review"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <BrandLogo size="sm" />
        </div>
        <span className="rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 font-mono text-xs font-semibold text-orange-200">
          Mistake {index + 1} / {mistakes.length}
        </span>
      </header>

      {item && (
        <div className="grid flex-1 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,520px)_1fr] lg:items-start">
          <div className="aspect-square w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-2xl shadow-black/50">
            <Chessboard
              id="practice-board"
              position={boardFen}
              boardOrientation={game.myColor === 'w' ? 'white' : 'black'}
              arePiecesDraggable={status !== 'correct' && status !== 'revealed'}
              onPieceDrop={handlePieceDrop}
              customArrows={customArrows}
              customSquareStyles={customSquareStyles}
              animationDuration={180}
              customDarkSquareStyle={{ backgroundColor: '#334155' }}
              customLightSquareStyle={{ backgroundColor: '#94a3b8' }}
            />
          </div>

          <div className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Move {item.moveNumber} · Your turn ({game.myColor === 'w' ? 'White' : 'Black'})
                </span>
                <LabelPill label={item.label} compact />
              </div>
              <h1 className="mt-2 text-xl font-bold text-white">Find the better move</h1>
              <p className="mt-1 text-sm text-slate-400">
                In the game you played{' '}
                <span className="font-mono font-bold text-slate-200">{item.san}</span>.
                {item.reason ? ` ${item.reason}` : ''}
              </p>
            </div>

            {status === 'correct' && (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-3.5 text-sm text-emerald-100">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <p className="font-bold">
                    Spot on! {item.bestMoveSan} is the best move.
                  </p>
                  {item.bestLineSan.length > 0 && (
                    <p className="mt-1 font-mono text-xs text-emerald-200/80">
                      Line: {item.bestLineSan.join(' ')}
                    </p>
                  )}
                </div>
              </div>
            )}

            {status === 'wrong' && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3.5 text-sm text-rose-100">
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                <div>
                  <p className="font-bold">
                    {lastTriedSan} isn&apos;t the strongest move here.
                  </p>
                  <p className="mt-0.5 text-xs text-rose-200/80">
                    Try another move, or use a hint.
                  </p>
                </div>
              </div>
            )}

            {status === 'revealed' && (
              <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/40 bg-sky-500/15 p-3.5 text-sm text-sky-100">
                <Eye className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
                <div>
                  <p className="font-bold">
                    Best move: <span className="font-mono">{item.bestMoveSan}</span>
                  </p>
                  {item.bestLineSan.length > 0 && (
                    <p className="mt-1 font-mono text-xs text-sky-200/80">
                      Line: {item.bestLineSan.join(' ')}
                    </p>
                  )}
                </div>
              </div>
            )}

            {showHint && status !== 'correct' && status !== 'revealed' && bestMoveParsed && (
              <p className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs text-yellow-200">
                Hint: Try moving the piece on{' '}
                <span className="font-mono font-bold">{bestMoveParsed.from}</span>.
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {status !== 'correct' && status !== 'revealed' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowHint(true)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-yellow-500/40 bg-yellow-500/10 px-4 py-2.5 text-sm font-semibold text-yellow-200 transition hover:bg-yellow-500/20"
                  >
                    <Lightbulb className="h-4 w-4" />
                    Hint
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatus('revealed')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-slate-700"
                  >
                    <Eye className="h-4 w-4" />
                    Reveal
                  </button>
                  {status === 'wrong' && (
                    <button
                      type="button"
                      onClick={resetCurrent}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Try again
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={goNext}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-sky-400"
                >
                  <span>{index + 1 >= mistakes.length ? 'Finish practice' : 'Next mistake'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
