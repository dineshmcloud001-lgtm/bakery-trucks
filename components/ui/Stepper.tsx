'use client';
import { toInt } from '@/lib/format';

/**
 * − [number] + with a numeric keypad. Typing works too (digits only).
 * `max` caps the value (e.g. Give can't exceed what is left on the truck).
 * `min` floors it (e.g. a corrected load can't go below what was already given). Default 0.
 */
export function Stepper({ value, onChange, label, max, min = 0 }: {
  value: number; onChange: (v: number) => void; label: string; max?: number; min?: number;
}) {
  const set = (v: number) => onChange(Math.max(min, max === undefined ? v : Math.min(v, max)));
  return (
    <div className="stp">
      <button type="button" aria-label={`${label} −1`} onClick={() => set(value - 1)}>−</button>
      <input
        inputMode="numeric"
        aria-label={label}
        value={value || value === 0 ? String(value) : ''}
        onFocus={(e) => e.target.select()}
        onChange={(e) => set(toInt(e.target.value))}
      />
      <button type="button" aria-label={`${label} +1`} onClick={() => set(value + 1)}>+</button>
    </div>
  );
}
