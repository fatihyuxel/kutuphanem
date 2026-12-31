import { Star } from 'lucide-react';
import { clampRating, formatRating } from '../utils/bookUi';

interface StarRatingProps {
  value: number;
  size?: number;
  interactive?: boolean;
  onChange?: (value: number) => void;
  label?: string;
}

/** Beş yıldızlı puan gösterimi. Etkileşimli kipte yarım yıldız seçilebilir. */
export function StarRating({ value, size = 16, interactive = false, onChange, label = 'Puan' }: StarRatingProps) {
  const clamped = clampRating(value);

  if (!interactive) {
    return (
      <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${label}: 5 üzerinden ${formatRating(clamped)}`}>
        {[0, 1, 2, 3, 4].map((index) => {
          const fill = Math.min(1, Math.max(0, clamped - index));
          return (
            <span key={index} className="relative inline-flex" style={{ width: size, height: size }} aria-hidden="true">
              <Star size={size} className="text-ink-muted opacity-35" strokeWidth={1.6} />
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star size={size} className="text-brass" fill="currentColor" strokeWidth={1.6} />
              </span>
            </span>
          );
        })}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-0.5" role="group" aria-label={label}>
      {[0, 1, 2, 3, 4].map((index) => {
        const fill = Math.min(1, Math.max(0, clamped - index));
        const fullValue = index + 1;
        return (
          <button
            key={index}
            type="button"
            aria-label={`${fullValue} yıldız`}
            aria-pressed={clamped >= fullValue}
            className="relative inline-flex size-8 items-center justify-center rounded-lg transition-transform hover:scale-110 active:scale-95"
            onClick={(event) => {
              if (!onChange) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const isKeyboard = event.detail === 0;
              const half = !isKeyboard && event.clientX - rect.left < rect.width / 2 ? 0.5 : 1;
              const next = index + half;
              onChange(next === clamped ? 0 : next);
            }}
          >
            <span className="relative inline-flex" style={{ width: size, height: size }} aria-hidden="true">
              <Star size={size} className="text-ink-muted opacity-35" strokeWidth={1.6} />
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star size={size} className="text-brass" fill="currentColor" strokeWidth={1.6} />
              </span>
            </span>
          </button>
        );
      })}
      <span className="ml-1 text-xs font-semibold text-ink-muted">
        {clamped > 0 ? formatRating(clamped) : 'Puan yok'}
      </span>
    </span>
  );
}
