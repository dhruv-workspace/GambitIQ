import type { EvalScore, PlayerColor } from '../types/chess';
import { evalToWhiteBarPercent, formatEvalScore } from '../lib/scoring';

interface EvalBarProps {
  score: EvalScore;
  orientation: PlayerColor;
  className?: string;
}

export function EvalBar({ score, orientation, className = '' }: EvalBarProps) {
  const whitePct = evalToWhiteBarPercent(score);
  const label = formatEvalScore(score);
  const isWhiteAdvantage =
    score.type === 'mate' ? score.value > 0 : score.value >= 0;

  // Vertical fill: White on bottom if oriented White, top if oriented Black
  const topIsBlack = orientation === 'w';
  const topPct = topIsBlack ? 100 - whitePct : whitePct;
  const topColor = topIsBlack ? 'bg-slate-800' : 'bg-slate-100';
  const bottomColor = topIsBlack ? 'bg-slate-100' : 'bg-slate-800';

  const labelOnTop = topIsBlack ? !isWhiteAdvantage : isWhiteAdvantage;

  return (
    <div
      className={`relative flex w-6 shrink-0 flex-col overflow-hidden rounded-lg border border-slate-700/80 bg-slate-900 select-none sm:w-7 ${className}`}
      role="img"
      aria-label={`Position evaluation ${label}`}
    >
      <div
        className={`w-full transition-all duration-300 ease-out ${topColor}`}
        style={{ height: `${Math.max(0, Math.min(100, topPct))}%` }}
      />
      <div className={`w-full flex-1 ${bottomColor}`} />
      <span
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 font-mono text-[10px] font-bold tracking-tight ${
          labelOnTop ? 'top-1.5' : 'bottom-1.5'
        } ${isWhiteAdvantage ? 'text-slate-900' : 'text-slate-100'}`}
      >
        {label}
      </span>
    </div>
  );
}
