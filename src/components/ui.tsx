import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export const rub = (n: number): string =>
  `${Math.round(n).toLocaleString('ru-RU')} ₽`;

export const signedRub = (n: number): string =>
  n > 0 ? `+${rub(n)}` : n < 0 ? `−${rub(Math.abs(n))}` : rub(0);

/** Эмодзи и цвет коробки для каждого товара: используются на сцене, полках и в таблицах. */
export const PRODUCT_STYLE: Record<string, { emoji: string; color: string }> = {
  water: { emoji: '💧', color: '#38bdf8' },
  coffee: { emoji: '☕', color: '#c2813a' },
  chips: { emoji: '🥔', color: '#f59e0b' },
  chocolate: { emoji: '🍫', color: '#a0522d' },
  sandwich: { emoji: '🥪', color: '#84cc16' },
  energy_drink: { emoji: '⚡', color: '#22d3ee' },
  bakery: { emoji: '🥐', color: '#fb923c' },
  ice_cream: { emoji: '🍦', color: '#f9a8d4' },
};

export const styleOf = (productId: string) =>
  PRODUCT_STYLE[productId] ?? { emoji: '📦', color: '#94a3b8' };

export const inputCls =
  'rounded-lg border border-line bg-ink px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-tag focus:outline-none';

export const btnGhost =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-line cursor-pointer disabled:cursor-not-allowed disabled:opacity-40';

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-tag px-4 py-2 text-sm font-bold text-ink transition hover:brightness-110 cursor-pointer disabled:cursor-not-allowed disabled:bg-line disabled:text-slate-500 disabled:brightness-100';

/**
 * Числовое поле ввода без «ловушки Backspace»: разрешает очистить поле во время набора,
 * обновляет значение при вводе корректного целого числа и возвращает к допустимому при потере фокуса.
 */
export function NumberInput({
  value,
  min,
  max,
  step,
  onChange,
  className = '',
  'aria-label': ariaLabel,
}: {
  value: number;
  min: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  className?: string;
  'aria-label'?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const clampVal = (n: number) => {
    const upper = max !== undefined ? Math.min(max, n) : n;
    return Math.max(min, Math.round(upper));
  };

  const handleChange = (raw: string) => {
    setDraft(raw);
    if (raw.trim() === '') return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= min && (max === undefined || parsed <= max)) {
      onChange(Math.round(parsed));
    }
  };

  const commit = () => {
    if (draft.trim() === '') {
      setDraft(String(value));
      return;
    }
    const parsed = Number(draft);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const next = clampVal(parsed);
    onChange(next);
    setDraft(String(next));
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.target as HTMLInputElement).blur();
        }
      }}
      aria-label={ariaLabel}
      className={className}
    />
  );
}

/** Подсвечивает значение зелёным или красным, когда оно изменилось. */
export function useFlash(value: number): string {
  const prev = useRef(value);
  const [cls, setCls] = useState('');
  useEffect(() => {
    if (value === prev.current) return;
    setCls(value > prev.current ? 'flash-up' : 'flash-down');
    prev.current = value;
    const t = setTimeout(() => setCls(''), 900);
    return () => clearTimeout(t);
  }, [value]);
  return cls;
}

export function Panel({
  title,
  icon,
  action,
  children,
  className = '',
}: {
  title?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-line bg-panel p-4 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            {icon}
            {title}
          </h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Meter({
  value,
  max,
  tone = 'tag',
  label,
}: {
  value: number;
  max: number;
  tone?: 'tag' | 'good' | 'bad' | 'warn';
  label?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const color =
    tone === 'good'
      ? 'bg-emerald-400'
      : tone === 'bad'
        ? 'bg-rose-400'
        : tone === 'warn'
          ? 'bg-amber-400'
          : 'bg-tag';
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 w-full overflow-hidden rounded-full bg-ink"
    >
      <div
        className={`h-full rounded-full transition-all duration-500 ${color}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** Ценник: розничная цена крупным шрифтом на жёлтом фоне. */
export function PriceTag({ price, size = 'md' }: { price: number; size?: 'sm' | 'md' }) {
  return (
    <span
      className={`inline-flex items-baseline gap-0.5 rounded-md bg-tag font-display font-bold text-ink ${
        size === 'md' ? 'px-2 py-0.5 text-lg' : 'px-1.5 py-0.5 text-sm'
      }`}
    >
      {price}
      <span className="text-[0.6em]">₽</span>
    </span>
  );
}

export interface ToastData {
  id: number;
  tone: 'ok' | 'error' | 'warn';
  title: string;
  lines?: string[];
}
