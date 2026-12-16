import { LABEL_META, type MoveLabel } from '../config/analysis';

interface LabelIconProps {
  label: MoveLabel;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<LabelIconProps['size']>, string> = {
  xs: 'h-4 w-4 text-[9px] leading-none',
  sm: 'h-5 w-5 text-[10px] leading-none',
  md: 'h-6 w-6 text-xs leading-none',
  lg: 'h-8 w-8 text-sm leading-none',
};

export function LabelIcon({ label, size = 'sm' }: LabelIconProps) {
  const meta = LABEL_META[label];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-extrabold tracking-tight shadow-sm ${SIZE_CLASSES[size]} ${meta.badgeBgClass}`}
      title={meta.label}
      aria-label={meta.label}
    >
      {meta.short}
    </span>
  );
}

interface LabelPillProps {
  label: MoveLabel;
  compact?: boolean;
}

export function LabelPill({ label, compact = false }: LabelPillProps) {
  const meta = LABEL_META[label];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${meta.bgClass} ${meta.textClass} ${meta.borderClass} ${
        compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs sm:text-sm'
      }`}
    >
      <LabelIcon label={label} size="xs" />
      <span>{meta.label}</span>
    </span>
  );
}
