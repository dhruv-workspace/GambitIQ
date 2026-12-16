import { LABEL_META } from '../config/analysis';
import type { AnalyzedMove, PositionEval } from '../types/chess';
import { scoreToDisplayCp } from '../lib/scoring';

interface EvalGraphProps {
  positions: PositionEval[];
  moves: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

const WIDTH = 600;
const HEIGHT = 110;
const CLAMP_CP = 700;

export function EvalGraph({ positions, moves, currentPly, onSelectPly }: EvalGraphProps) {
  if (positions.length < 2) return null;

  const maxPly = positions.length - 1;
  const xFor = (ply: number) => (maxPly === 0 ? 0 : (ply / maxPly) * WIDTH);
  const yFor = (pos: PositionEval) => {
    const score = pos.lines[0]?.score ?? { type: 'cp', value: 0 };
    const cp = scoreToDisplayCp(score, CLAMP_CP);
    // +CLAMP -> top (0), -CLAMP -> bottom (HEIGHT)
    return HEIGHT / 2 - (cp / CLAMP_CP) * (HEIGHT / 2 - 4);
  };

  const points = positions.map((p) => `${xFor(p.ply).toFixed(1)},${yFor(p).toFixed(1)}`);
  const areaPath = `M 0,${HEIGHT / 2} L ${points.join(' L ')} L ${WIDTH},${HEIGHT / 2} Z`;
  const linePath = `M ${points.join(' L ')}`;

  const currentPos = positions[Math.min(currentPly, positions.length - 1)];
  const cursorX = currentPos ? xFor(currentPos.ply) : 0;
  const cursorY = currentPos ? yFor(currentPos) : HEIGHT / 2;

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSelectPly(Math.round(ratio * maxPly));
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-400">
        <span>Evaluation Graph</span>
        <span className="font-mono text-slate-500">
          Move {Math.ceil(currentPly / 2)}/{Math.ceil(maxPly / 2)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-24 w-full cursor-pointer overflow-hidden rounded-lg bg-slate-950/90"
        preserveAspectRatio="none"
        onClick={handleClick}
        role="img"
        aria-label="Evaluation graph across the game"
      >
        {/* Center equality line */}
        <line
          x1="0"
          y1={HEIGHT / 2}
          x2={WIDTH}
          y2={HEIGHT / 2}
          stroke="#334155"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        {/* White advantage area fill */}
        <defs>
          <clipPath id="white-clip">
            <rect x="0" y="0" width={WIDTH} height={HEIGHT / 2} />
          </clipPath>
          <clipPath id="black-clip">
            <rect x="0" y={HEIGHT / 2} width={WIDTH} height={HEIGHT / 2} />
          </clipPath>
        </defs>
        <path d={areaPath} fill="#e2e8f0" fillOpacity="0.22" clipPath="url(#white-clip)" />
        <path d={areaPath} fill="#38bdf8" fillOpacity="0.16" clipPath="url(#black-clip)" />

        {/* Eval curve */}
        <path d={linePath} fill="none" stroke="#94a3b8" strokeWidth="1.75" />

        {/* Notable move dots */}
        {moves.map((m) => {
          if (m.label !== 'blunder' && m.label !== 'mistake' && m.label !== 'brilliant' && m.label !== 'missed') {
            return null;
          }
          const pos = positions[m.ply];
          if (!pos) return null;
          return (
            <circle
              key={m.ply}
              cx={xFor(m.ply)}
              cy={yFor(pos)}
              r="3.2"
              fill={LABEL_META[m.label].color}
              stroke="#020617"
              strokeWidth="1"
            />
          );
        })}

        {/* Active ply marker */}
        <line x1={cursorX} y1="0" x2={cursorX} y2={HEIGHT} stroke="#38bdf8" strokeWidth="1.5" strokeOpacity="0.8" />
        <circle cx={cursorX} cy={cursorY} r="4.5" fill="#38bdf8" stroke="#020617" strokeWidth="1.5" />
      </svg>
    </div>
  );
}
