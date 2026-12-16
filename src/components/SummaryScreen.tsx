import { ArrowLeft, BookOpen, Cpu, Play, RefreshCw, Target } from 'lucide-react';
import { ANALYSIS_CONFIG, LABEL_META, ORDERED_LABELS } from '../config/analysis';
import { estimateGameElo } from '../lib/scoring';
import type { GameAnalysis, GameSummaryItem } from '../types/chess';
import { BrandLogo } from './BrandLogo';
import { LabelIcon } from './LabelBadge';

interface SummaryScreenProps {
  game: GameSummaryItem;
  analysis: GameAnalysis;
  mistakeCount: number;
  onStartReview: () => void;
  onStartPractice: () => void;
  onBackToGames: () => void;
  onReanalyze?: (depth: number) => void;
  isAnalyzing?: boolean;
}

export function SummaryScreen({
  game,
  analysis,
  mistakeCount,
  onStartReview,
  onStartPractice,
  onBackToGames,
  onReanalyze,
  isAnalyzing = false,
}: SummaryScreenProps) {
  const { white, black } = analysis;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-4 py-5 sm:px-6 sm:py-8">
      <header className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToGames}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 transition hover:border-slate-700 hover:bg-slate-800 hover:text-white"
            aria-label="Back to games list"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <BrandLogo size="sm" />
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900 px-3 py-1 font-mono text-[11px] text-slate-400">
          <Cpu className="h-3.5 w-3.5 text-sky-400" />
          Depth {analysis.depth}
        </span>
      </header>

      <main className="mt-6 flex flex-1 flex-col gap-6">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
            Game Summary
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            {game.pgnResult} · {game.resultText}
          </h1>
          {analysis.openingName && (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-700/40 bg-amber-900/20 px-3 py-1 text-xs font-medium text-amber-200">
              <BookOpen className="h-3.5 w-3.5 text-amber-400" />
              <span>{analysis.openingName}</span>
            </div>
          )}
        </div>

        {/* Players side-by-side accuracy */}
        <section className="grid grid-cols-2 gap-3 sm:gap-4">
          {[white, black].map((player) => {
            const opponent = player.color === 'w' ? black : white;
            const isMe = player.color === game.myColor;
            const estElo =
              player.estimatedElo ??
              estimateGameElo({
                playerRating: player.rating,
                opponentRating: opponent.rating,
                accuracy: player.accuracy,
                moveCount: player.moveCount,
                labelCounts: player.labelCounts,
              });
            const eloDelta = estElo - player.rating;
            return (
              <div
                key={player.color}
                className={`relative flex flex-col items-center rounded-2xl border p-4 text-center sm:p-6 ${
                  isMe
                    ? 'border-sky-500/40 bg-gradient-to-b from-sky-500/10 to-slate-900/90'
                    : 'border-slate-800 bg-slate-900/70'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`h-3 w-3 rounded-full border ${
                      player.color === 'w'
                        ? 'border-slate-300 bg-slate-100'
                        : 'border-slate-500 bg-slate-800'
                    }`}
                  />
                  <span className="max-w-[110px] truncate text-sm font-bold text-slate-100 sm:max-w-[180px] sm:text-base">
                    {player.username}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-xs text-slate-400">
                  {player.rating} {isMe ? '· You' : ''}
                </div>

                <div className="mt-4 flex items-baseline justify-center">
                  <span className="font-mono text-4xl font-extrabold tracking-tight text-white sm:text-6xl">
                    {player.accuracy.toFixed(1)}
                  </span>
                  <span className="ml-0.5 text-lg font-bold text-slate-400 sm:text-2xl">%</span>
                </div>
                <span className="mt-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Accuracy
                </span>

                <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Game Elo
                  </span>
                  <span className="font-mono text-sm font-extrabold text-white sm:text-base">
                    {estElo}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      eloDelta > 0
                        ? 'text-emerald-400'
                        : eloDelta < 0
                          ? 'text-rose-400'
                          : 'text-slate-400'
                    }`}
                  >
                    {eloDelta > 0 ? `+${eloDelta}` : eloDelta}
                  </span>
                </div>
              </div>
            );
          })}
        </section>

        {/* Move label breakdown table */}
        <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center border-b border-slate-800/80 bg-slate-900 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span className="text-left">White</span>
            <span>Move label</span>
            <span className="text-right">Black</span>
          </div>
          <div className="divide-y divide-slate-800/60">
            {ORDERED_LABELS.map((labelId) => {
              const meta = LABEL_META[labelId];
              const wCount = white.labelCounts[labelId] ?? 0;
              const bCount = black.labelCounts[labelId] ?? 0;
              return (
                <div
                  key={labelId}
                  className="grid grid-cols-[1fr_auto_1fr] items-center px-4 py-2.5 transition hover:bg-slate-800/30"
                >
                  <span
                    className={`font-mono text-base font-bold sm:text-lg ${
                      wCount > 0 ? meta.textClass : 'text-slate-600'
                    }`}
                  >
                    {wCount}
                  </span>
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 sm:text-sm">
                    <LabelIcon label={labelId} size="sm" />
                    <span className="w-28 text-center sm:w-32">{meta.label}</span>
                  </div>
                  <span
                    className={`text-right font-mono text-base font-bold sm:text-lg ${
                      bCount > 0 ? meta.textClass : 'text-slate-600'
                    }`}
                  >
                    {bCount}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Primary actions */}
        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={onStartReview}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-sky-500 px-6 py-3.5 text-base font-bold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400"
          >
            <Play className="h-5 w-5 fill-current" />
            Start review
          </button>
          <button
            type="button"
            onClick={onStartPractice}
            disabled={mistakeCount === 0}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-orange-500/40 bg-orange-500/15 px-6 py-3.5 text-base font-bold text-orange-200 transition hover:bg-orange-500/25 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Target className="h-5 w-5" />
            Practice mistakes ({mistakeCount})
          </button>
        </div>

        {/* Optional re-analyze at deeper depth */}
        {onReanalyze && analysis.depth < ANALYSIS_CONFIG.depth.max && (
          <div className="flex items-center justify-center pt-1 pb-4">
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={() =>
                onReanalyze(Math.min(ANALYSIS_CONFIG.depth.max, analysis.depth + 2))
              }
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition hover:text-sky-300 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Re-analyze deeper at depth {Math.min(ANALYSIS_CONFIG.depth.max, analysis.depth + 2)}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
