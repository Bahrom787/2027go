import { useId, type ReactNode } from 'react';
import { weekdayOrder } from '../domain/dates';
import type { Weekday } from '../domain/types';
import { useStore } from '../state/store';

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

/** A small set of exclusive choices shown side by side. */
export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  const name = useId();
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="segmented">
        {options.map((option) => (
          <label key={option.value} className={option.value === value ? 'on' : undefined}>
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface WeekdayPickerProps {
  label: string;
  hint?: string;
  value: Weekday[];
  onChange: (value: Weekday[]) => void;
}

export function WeekdayPicker({ label, hint, value, onChange }: WeekdayPickerProps) {
  const { i18n, data } = useStore();
  const weekStart = data.settings.weekStart;
  const toggle = (day: Weekday) =>
    onChange(value.includes(day) ? value.filter((d) => d !== day) : [...value, day].sort());
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="chips">
        {weekdayOrder(weekStart).map((day) => {
          const name = i18n.weekdaysShort[day];
          const on = value.includes(day);
          return (
            <label key={day} className={on ? 'chip on' : 'chip'}>
              <input type="checkbox" checked={on} onChange={() => toggle(day)} />
              <span>{name}</span>
            </label>
          );
        })}
      </div>
      {hint && <p className="hint">{hint}</p>}
    </fieldset>
  );
}

export function ProgressBar({ percent, label, tone }: { percent: number; label: string; tone?: 'time' }) {
  const value = Math.max(0, Math.min(100, percent));
  return (
    <div
      className={tone === 'time' ? 'bar time' : 'bar'}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <div className="bar-fill" style={{ width: `${value}%` }} />
    </div>
  );
}
