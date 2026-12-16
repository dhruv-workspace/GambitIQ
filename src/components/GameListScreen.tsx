import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Timer,
  Zap,
} from 'lucide-react';
import type { GameSummaryItem, TimeClass } from '../types/chess';
import { formatArchiveLabel } from '../lib/chessComApi';
import { BrandLogo } from './BrandLogo';

interface GameListScreenProps {
  username: string;
  games: GameSummaryItem[];
  cachedIds: Set<string>;
  selectedFilter: TimeClass | 'all';
  onFilterChange: (filter: TimeClass | 'all') => void;
  hasMoreArchives: boolean;
  nextArchiveUrl?: string;
  isLoadingInitial: boolean;
  isLoadingMore: boolean;
  errorMessage: string | null;
  errorKind?: string | null;
  onLoadMore: () => void;
  onRetry: () => void;
  onSelectGame: (game: GameSummaryItem) => void;
  onChangeUser: () => void;
}

const FILTERS: Array<{ id: TimeClass | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'bullet', label: 'Bullet' },
  { id: 'blitz', label: 'Blitz' },
  { id: 'rapid', label: 'Rapid' },
  { id: 'daily', label: 'Daily' },
];

function TimeClassIcon({ timeClass }: { timeClass: TimeClass }) {
  switch (timeClass) {
    case 'bullet':
      return <Zap className="h-3.5 w-3.5 text-amber-400" />;
    case 'blitz':
      return <Timer className="h-3.5 w-3.5 text-yellow-400" />;
    case 'rapid':
      return <Clock className="h-3.5 w-3.5 text-emerald-400" />;
    case 'daily':
      return <Calendar className="h-3.5 w-3.5 text-sky-400" />;
  }
}

function formatGameDate(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function GameListScreen({
  username,
  games,
  cachedIds,
  selectedFilter,
  onFilterChange,
  hasMoreArchives,
  nextArchiveUrl,
  isLoadingInitial,
  isLoadingMore,
  errorMessage,
  errorKind,
  onLoadMore,
  onRetry,
  onSelectGame,
  onChangeUser,
}: GameListScreenProps) {
  const filteredGames =
    selectedFilter === 'all' ? games : games.filter((g) => g.timeClass === selectedFilter);

  const countsByFilter: Record<string, number> = {
    all: games.length,
    bullet: games.filter((g) => g.timeClass === 'bullet').length,
    blitz: games.filter((g) => g.timeClass === 'blitz').length,
    rapid: games.filter((g) => g.timeClass === 'rapid').length,
    daily: games.filter((g) => g.timeClass === 'daily').length,
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-4 py-5 sm:px-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onChangeUser}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-300 transition hover:border-slate-700 hover:bg-slate-800 hover:text-white"
            aria-label="Back to username search"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <BrandLogo size="sm" />
        </div>
        <button
          type="button"
          onClick={onChangeUser}
          className="inline-flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white"
        >
          <Search className="h-3.5 w-3.5 text-sky-400" />
          <span className="max-w-[140px] truncate font-semibold text-white">{username}</span>
        </button>
      </header>

      <div className="mt-5 flex flex-col gap-4 sm:mt-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Recent games
            </h1>
            <p className="text-xs text-slate-400 sm:text-sm">
              Standard chess only. Select a game to replay and analyze.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500">
            Showing {filteredGames.length} {filteredGames.length === 1 ? 'game' : 'games'}
          </span>
        </div>

        {/* Time control filters */}
        <div
          className="flex gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Filter games by time control"
        >
          {FILTERS.map((f) => {
            const active = selectedFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onFilterChange(f.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-sky-400/60 bg-sky-500/15 text-sky-300'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                    active ? 'bg-sky-500/20 text-sky-200' : 'bg-slate-800 text-slate-500'
                  }`}
                >
                  {countsByFilter[f.id] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Error banner */}
        {errorMessage && (
          <div
            className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 sm:flex-row sm:items-center"
            role="alert"
          >
            <div className="flex items-start gap-2.5 text-sm text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
            {(errorKind === 'rate_limited' || errorKind === 'network') && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/30"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            )}
          </div>
        )}

        {/* Loading skeleton */}
        {isLoadingInitial ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-20 animate-pulse rounded-2xl border border-slate-800/80 bg-slate-900/60"
              />
            ))}
          </div>
        ) : filteredGames.length === 0 && !errorMessage ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 px-6 py-12 text-center">
            <p className="text-sm font-semibold text-slate-200">
              {games.length === 0
                ? 'No standard games found in the loaded month.'
                : `No ${selectedFilter} games in the loaded months yet.`}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {hasMoreArchives
                ? 'Load an older month to see more games.'
                : 'Try switching the filter or searching another username.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredGames.map((game) => {
              const isCached = cachedIds.has(game.id);
              const outcomeStyles =
                game.outcome === 'win'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : game.outcome === 'loss'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                    : 'border-slate-600/60 bg-slate-700/30 text-slate-300';
              const outcomeLetter =
                game.outcome === 'win' ? 'W' : game.outcome === 'loss' ? 'L' : 'D';

              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => onSelectGame(game)}
                  className="group flex w-full flex-col gap-2.5 rounded-2xl border border-slate-800/90 bg-slate-900/70 p-3.5 text-left transition hover:border-sky-500/40 hover:bg-slate-900 sm:flex-row sm:items-center sm:justify-between sm:p-4"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-bold ${outcomeStyles}`}
                    >
                      {outcomeLetter}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
                          <span
                            className={`inline-block h-2.5 w-2.5 rounded-full border ${
                              game.myColor === 'w'
                                ? 'border-slate-400 bg-slate-100'
                                : 'border-slate-500 bg-slate-800'
                            }`}
                            title={game.myColor === 'w' ? 'Played as White' : 'Played as Black'}
                          />
                          <span className="truncate">vs {game.opponentUsername}</span>
                        </span>
                        <span className="font-mono text-xs text-slate-400">
                          {game.opponentRating}
                        </span>
                        {isCached && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            Analyzed
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
                        <span className="font-medium text-slate-300">{game.resultText}</span>
                        <span className="text-slate-600">•</span>
                        <span>
                          You: <span className="font-mono text-slate-300">{game.myRating}</span> (
                          {game.myColor === 'w' ? 'White' : 'Black'})
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-slate-800/70 pt-2 text-xs text-slate-400 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                    <span className="inline-flex items-center gap-1.5 font-medium capitalize text-slate-300">
                      <TimeClassIcon timeClass={game.timeClass} />
                      {game.timeClass} · <span className="font-mono">{game.timeControlLabel}</span>
                    </span>
                    <span className="text-slate-500">{formatGameDate(game.endTime)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Load older games */}
        {hasMoreArchives && !isLoadingInitial && (
          <div className="mt-2 flex justify-center pb-6">
            <button
              type="button"
              onClick={onLoadMore}
              disabled={isLoadingMore}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-sky-500/50 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoadingMore ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-500 border-t-sky-400" />
                  <span>Loading older games…</span>
                </>
              ) : (
                <span>
                  Load older games
                  {nextArchiveUrl ? ` (${formatArchiveLabel(nextArchiveUrl)})` : ''}
                </span>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
