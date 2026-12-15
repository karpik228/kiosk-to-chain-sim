import { useMemo, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, Info, RotateCcw, Scale } from 'lucide-react';
import {
  buildDailySeries,
  demandShares,
  entriesInDays,
  summarizeByShop,
  summarizeEntries,
} from '../engine/analytics';
import type { DayPoint } from '../engine/analytics';
import { isProductUnlocked, reconcileLedger } from '../engine/gameEngine';
import { STORAGE_KEY } from '../engine/storage';
import type { GameState } from '../types/game';
import { btnGhost, inputCls, Panel, rub, signedRub, styleOf } from './ui';

/* ------------------------------------------------------------------ */
/*  Адаптация спроса                                                   */
/* ------------------------------------------------------------------ */

const ADAPTATION_RULES: { signal: string; effect: string; tone: string }[] = [
  { signal: 'Покупатель пришёл, а товара нет', effect: '−0.03 за каждый отказ, не больше −0.12 за день', tone: 'text-rose-300' },
  { signal: 'Цена выше рыночной больше чем на 25%', effect: '−0.04 в день', tone: 'text-rose-300' },
  { signal: 'Продано от 10 шт. за день без дефицита и завышенной цены', effect: '+0.03 в день', tone: 'text-emerald-300' },
  { signal: 'Коэффициент ниже 1.00, товар есть, наценка не больше +15%', effect: '+0.02 в день (восстановление)', tone: 'text-emerald-300' },
];

export function AdaptationTab({
  state,
  onResetAdaptation,
}: {
  state: GameState;
  onResetAdaptation: () => void;
}) {
  const unlocked = state.catalog.filter((p) => isProductUnlocked(p, state.stage));
  const shares = demandShares(state);
  const changed = unlocked.some((p) => (state.adaptation.multipliers[p.id] ?? 1) !== 1);

  return (
    <div className="space-y-4">
      <Panel
        title="Адаптация спроса по накопленным данным"
        icon={<Activity className="h-4 w-4 text-tag" />}
        action={
          <button onClick={onResetAdaptation} disabled={!changed && state.adaptation.history.length === 0} className={btnGhost}>
            <RotateCcw className="h-3.5 w-3.5 text-tag" />
            Сбросить адаптацию
          </button>
        }
      >
        <p className="text-xs leading-relaxed text-slate-300">
          У каждого товара есть коэффициент спроса. Он влияет на то, какой товар выберет следующий покупатель. В конце
          каждого дня магазин смотрит, что случилось, и сдвигает коэффициенты. Проведённые операции при этом никогда не
          меняются, адаптация влияет только на будущие дни.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {ADAPTATION_RULES.map((r) => (
            <div key={r.signal} className="rounded-lg bg-panel-2 px-3 py-2 text-xs">
              <div className="text-slate-300">{r.signal}</div>
              <div className={`font-semibold ${r.tone}`}>{r.effect}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 flex gap-2 text-[11px] leading-snug text-slate-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Начальное значение ×1.00, диапазон от ×0.40 до ×1.80. Состояние хранится в браузере (localStorage, ключ{' '}
          <code className="text-slate-300">{STORAGE_KEY}</code>, поле <code className="text-slate-300">adaptation</code>).
          Кнопка сброса возвращает все коэффициенты к ×1.00 и очищает историю изменений, журнал операций остаётся целым.
        </p>
      </Panel>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {unlocked.map((product) => {
          const mult = state.adaptation.multipliers[product.id] ?? 1;
          const diff = Math.round((mult - 1) * 100);
          const share = shares[product.id];
          const prices = state.shops.map((s) => s.inventory[product.id]?.retailPrice).filter((v): v is number => typeof v === 'number');
          const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : product.baseRetailPrice;
          const markup = Math.round((avg / product.baseRetailPrice - 1) * 100);
          const st = styleOf(product.id);
          const pos = ((mult - 0.4) / 1.4) * 100;
          return (
            <article key={product.id} className="rounded-xl border border-line bg-panel p-3.5">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
                <span aria-hidden>{st.emoji}</span>
                {product.name}
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-display text-xl font-bold text-white">×{mult.toFixed(2)}</span>
                <span
                  className={`text-xs font-semibold ${diff > 0 ? 'text-emerald-400' : diff < 0 ? 'text-rose-400' : 'text-slate-400'}`}
                >
                  {diff > 0 ? `+${diff}` : diff}% к базе
                </span>
              </div>
              {/* Шкала от ×0.40 до ×1.80, риска посередине — базовое значение ×1.00 */}
              <div className="relative mt-2 h-2 rounded-full bg-ink">
                <span className="absolute top-0 h-2 w-px bg-slate-500" style={{ left: `${(0.6 / 1.4) * 100}%` }} />
                <span
                  className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink ${
                    mult >= 1 ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                  style={{ left: `${pos}%` }}
                />
              </div>
              <dl className="mt-3 space-y-1 text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Доля выбора покупателей</dt>
                  <dd className="text-slate-200">
                    {(share.base * 100).toFixed(1)}% → <strong className="text-white">{(share.now * 100).toFixed(1)}%</strong>
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">Цена к рынку</dt>
                  <dd className={markup > 25 ? 'font-semibold text-amber-300' : 'text-slate-200'}>
                    {markup >= 0 ? '+' : ''}
                    {markup}%{markup > 25 && ' · слишком дорого'}
                  </dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>

      <Panel title="Какие данные изменили поведение">
        {state.adaptation.history.length === 0 ? (
          <p className="text-xs leading-relaxed text-slate-400">
            Пока всё на базовом уровне. Чтобы увидеть адаптацию: доведите любой товар до нуля на полке или поднимите цену
            больше чем на 25% к рыночной, затем прожите 2–3 дня.
          </p>
        ) : (
          <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
            {state.adaptation.history.map((item, idx) => (
              <li
                key={`${item.day}_${item.productId}_${idx}`}
                className="flex flex-col gap-1 rounded-lg bg-panel-2 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <span>
                  <span className="mr-2 text-slate-500">День {item.day}</span>
                  <strong className="text-slate-100">{item.productName}:</strong>{' '}
                  <span className="text-slate-400">{item.reason}</span>
                </span>
                <span className="shrink-0 whitespace-nowrap">
                  <span className="text-slate-400">×{item.oldMultiplier.toFixed(2)}</span> →{' '}
                  <strong className={item.newMultiplier > item.oldMultiplier ? 'text-emerald-400' : 'text-rose-400'}>
                    ×{item.newMultiplier.toFixed(2)}
                  </strong>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Графики                                                            */
/* ------------------------------------------------------------------ */

const shortRub = (n: number): string => {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  return abs >= 1000 ? `${sign}${Math.round(abs / 100) / 10} тыс.` : `${sign}${Math.round(abs)}`;
};

function downsample<T>(arr: T[], max: number): T[] {
  if (arr.length <= max) return arr;
  const out: T[] = [];
  for (let i = 0; i < max - 1; i++) out.push(arr[Math.floor((i * arr.length) / (max - 1))]);
  out.push(arr[arr.length - 1]);
  return out;
}

const CW = 720;
const CH = 220;
const PAD = { l: 52, r: 14, t: 14, b: 26 };

function CashChart({ points }: { points: DayPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = downsample(points, 160);
  const values = pts.map((p) => p.cashEnd);
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 1);
  const span = max - min || 1;
  const plotW = CW - PAD.l - PAD.r;
  const plotH = CH - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (pts.length === 1 ? plotW / 2 : (i / (pts.length - 1)) * plotW);
  const y = (v: number) => PAD.t + plotH - ((v - min) / span) * plotH;
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.cashEnd).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts.length - 1).toFixed(1)},${(PAD.t + plotH).toFixed(1)} L${x(0).toFixed(1)},${(PAD.t + plotH).toFixed(1)} Z`;
  const ticks = [min, min + span / 2, max];
  const last = pts[pts.length - 1];
  const h = hover !== null ? pts[hover] : null;

  return (
    <svg
      viewBox={`0 0 ${CW} ${CH}`}
      className="block h-auto w-full touch-pan-y"
      role="img"
      aria-label={`Касса по дням: сейчас ${rub(last.cashEnd)}`}
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const px = ((e.clientX - rect.left) / rect.width) * CW;
        const i = Math.round(((px - PAD.l) / plotW) * (pts.length - 1));
        setHover(Math.min(pts.length - 1, Math.max(0, i)));
      }}
      onPointerLeave={() => setHover(null)}
    >
      <defs>
        <linearGradient id="cashFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#38bdf8" stopOpacity=".28" />
          <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={CW - PAD.r} y1={y(t)} y2={y(t)} stroke="#263353" strokeWidth="1" />
          <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#94a3b8">
            {shortRub(t)}
          </text>
        </g>
      ))}
      <text x={PAD.l} y={CH - 6} fontSize="11" fill="#94a3b8">
        день {pts[0].day}
      </text>
      <text x={CW - PAD.r} y={CH - 6} textAnchor="end" fontSize="11" fill="#94a3b8">
        день {last.day}
      </text>
      <path d={area} fill="url(#cashFill)" />
      <path d={line} fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(pts.length - 1)} cy={y(last.cashEnd)} r="4" fill="#38bdf8" stroke="#121a30" strokeWidth="2" />
      {h && hover !== null && (
        <g pointerEvents="none">
          <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + plotH} stroke="#94a3b8" strokeDasharray="3 3" />
          <circle cx={x(hover)} cy={y(h.cashEnd)} r="4.5" fill="#38bdf8" stroke="#121a30" strokeWidth="2" />
          <g transform={`translate(${Math.min(Math.max(x(hover) - 62, PAD.l), CW - PAD.r - 124)},${PAD.t})`}>
            <rect width="124" height="38" rx="6" fill="#0b1020" stroke="#33426b" />
            <text x="8" y="15" fontSize="11" fill="#94a3b8">
              день {h.day}
            </text>
            <text x="8" y="31" fontSize="12" fontWeight="700" fill="#e6ebf7">
              {rub(h.cashEnd)}
            </text>
          </g>
        </g>
      )}
    </svg>
  );
}

function NetBars({ points }: { points: DayPoint[] }) {
  const group = Math.max(1, Math.ceil(points.length / 60));
  const buckets: { from: number; to: number; net: number }[] = [];
  for (let i = 0; i < points.length; i += group) {
    const slice = points.slice(i, i + group);
    buckets.push({
      from: slice[0].day,
      to: slice[slice.length - 1].day,
      net: slice.reduce((s, p) => s + p.net, 0),
    });
  }
  const maxAbs = Math.max(1, ...buckets.map((b) => Math.abs(b.net)));
  const plotW = CW - PAD.l - PAD.r;
  const plotH = CH - PAD.t - PAD.b;
  const zeroY = PAD.t + plotH / 2;
  const bw = plotW / buckets.length;

  return (
    <svg
      viewBox={`0 0 ${CW} ${CH}`}
      className="block h-auto w-full"
      role="img"
      aria-label="Чистый результат по дням: зелёные столбики вверх — прибыль, красные вниз — убыток"
    >
      <line x1={PAD.l} x2={CW - PAD.r} y1={zeroY} y2={zeroY} stroke="#33426b" strokeWidth="1" />
      <text x={PAD.l - 8} y={PAD.t + 8} textAnchor="end" fontSize="11" fill="#94a3b8">
        +{shortRub(maxAbs)}
      </text>
      <text x={PAD.l - 8} y={zeroY + 4} textAnchor="end" fontSize="11" fill="#94a3b8">
        0
      </text>
      <text x={PAD.l - 8} y={PAD.t + plotH} textAnchor="end" fontSize="11" fill="#94a3b8">
        −{shortRub(maxAbs)}
      </text>
      {buckets.map((b, i) => {
        const hgt = (Math.abs(b.net) / maxAbs) * (plotH / 2);
        const pos = b.net >= 0;
        return (
          <rect
            key={b.from}
            x={PAD.l + i * bw + 1}
            y={pos ? zeroY - hgt : zeroY + 1}
            width={Math.max(1, bw - 2)}
            height={Math.max(1, hgt)}
            rx="2"
            fill={pos ? '#34d399' : '#fb7185'}
          >
            <title>
              {b.from === b.to ? `День ${b.from}` : `Дни ${b.from}–${b.to}`}: {signedRub(b.net)}
            </title>
          </rect>
        );
      })}
      <text x={PAD.l} y={CH - 6} fontSize="11" fill="#94a3b8">
        день {points[0].day}
      </text>
      <text x={CW - PAD.r} y={CH - 6} textAnchor="end" fontSize="11" fill="#94a3b8">
        день {points[points.length - 1].day}
      </text>
    </svg>
  );
}

function DailyCharts({ ledger }: { ledger: GameState['ledger'] }) {
  const points = useMemo(() => buildDailySeries(ledger), [ledger]);
  if (points.length < 2) {
    return (
      <Panel title="Динамика по дням">
        <p className="text-xs text-slate-400">Графики появятся, когда пройдёт хотя бы день.</p>
      </Panel>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Panel title="Касса магазина на конец дня">
        <CashChart points={points} />
      </Panel>
      <Panel title="Чистый результат дня">
        <NetBars points={points} />
        <p className="mt-1 text-[11px] text-slate-500">Выручка минус закупки, аренда и расширение. Деньги владельца сюда не входят.</p>
      </Panel>
      <details className="rounded-xl border border-line bg-panel p-3 text-xs text-slate-300 lg:col-span-2">
        <summary className="cursor-pointer text-slate-400">Показать данные графиков таблицей (последние 14 дней)</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1 pr-3 font-medium">День</th>
                <th className="py-1 pr-3 font-medium">Выручка</th>
                <th className="py-1 pr-3 font-medium">Расходы</th>
                <th className="py-1 pr-3 font-medium">Результат</th>
                <th className="py-1 font-medium">Касса на конец</th>
              </tr>
            </thead>
            <tbody>
              {points.slice(-14).map((p) => (
                <tr key={p.day} className="border-t border-line/60">
                  <td className="py-1 pr-3">{p.day}</td>
                  <td className="py-1 pr-3">{rub(p.revenue)}</td>
                  <td className="py-1 pr-3">{rub(p.expenses)}</td>
                  <td className="py-1 pr-3">{signedRub(p.net)}</td>
                  <td className="py-1">{rub(p.cashEnd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Сверка итогов                                                      */
/* ------------------------------------------------------------------ */

type PeriodMode = 'all' | '7' | '30' | 'custom';

export function AuditTab({ state }: { state: GameState }) {
  const audit = useMemo(() => reconcileLedger(state), [state]);
  const [mode, setMode] = useState<PeriodMode>('all');
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState(String(state.day));

  const [fromDay, toDay] = useMemo<[number, number]>(() => {
    if (mode === 'all') return [1, state.day];
    if (mode === '7') return [Math.max(1, state.day - 6), state.day];
    if (mode === '30') return [Math.max(1, state.day - 29), state.day];
    return [Math.max(1, Number(from) || 1), Math.max(1, Number(to) || state.day)];
  }, [mode, from, to, state.day]);

  const entries = useMemo(
    () => (mode === 'all' ? state.ledger : entriesInDays(state.ledger, fromDay, toDay)),
    [mode, state.ledger, fromDay, toDay]
  );
  const period = useMemo(() => summarizeEntries(entries), [entries]);
  const byShop = useMemo(() => summarizeByShop(state, entries), [state, entries]);

  const row = (label: string, value: string, cls = 'text-slate-300') => (
    <div className={`flex justify-between gap-3 ${cls}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap font-medium">{value}</span>
    </div>
  );

  const modes: [PeriodMode, string][] = [
    ['all', 'Всё время'],
    ['7', 'Последние 7 дней'],
    ['30', 'Последние 30 дней'],
    ['custom', 'Свой период'],
  ];

  return (
    <div className="space-y-4">
      <div
        role="status"
        className={`flex items-center gap-3 rounded-xl border p-4 ${
          audit.isBalanced
            ? 'border-emerald-400/30 bg-emerald-950/20 text-emerald-100'
            : 'border-rose-400/50 bg-rose-950/30 text-rose-100'
        }`}
      >
        {audit.isBalanced ? (
          <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-300" />
        ) : (
          <AlertCircle className="h-6 w-6 shrink-0 text-rose-300" />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">
            {audit.isBalanced ? 'Сверка пройдена: касса и личный счёт сходятся с журналом' : 'Расхождение между кассой и журналом'}
          </div>
          <div className="text-xs opacity-80">
            Проверено записей: {state.ledger.length}. Расхождение кассы: {audit.cashDiscrepancy} ₽, личного счёта: {audit.ownerDiscrepancy} ₽
          </div>
        </div>
        <Scale className="hidden h-6 w-6 opacity-50 sm:block" />
      </div>

      <DailyCharts ledger={state.ledger} />

      <Panel
        title="Результат за период"
        action={
          <div className="flex flex-wrap gap-1.5">
            {modes.map(([id, label]) => (
              <button
                key={id}
                onClick={() => setMode(id)}
                aria-pressed={mode === id}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                  mode === id ? 'bg-tag font-bold text-ink' : 'border border-line bg-panel-2 text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {mode === 'custom' && (
          <div className="mb-3 flex items-center gap-2 text-xs text-slate-400">
            С дня
            <input type="number" min={1} value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputCls} w-24 font-mono`} />
            по день
            <input type="number" min={1} value={to} onChange={(e) => setTo(e.target.value)} className={`${inputCls} w-24 font-mono`} />
          </div>
        )}
        <p className="mb-3 text-xs text-slate-400">
          Дни {fromDay}–{toDay}, записей: {entries.length}. Результат = выручка − закупки − аренда − расширение.
        </p>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-2 text-sm">
            {row('Выручка от продаж', `+${rub(period.revenue)}`, 'text-emerald-300')}
            {row('Закупки товаров', `−${rub(period.purchases)}`, 'text-amber-300')}
            {row('Аренда точек', `−${rub(period.opex)}`, 'text-amber-300')}
            {row('Расширение и филиалы', `−${rub(period.upgrades)}`, 'text-amber-300')}
            <div className="border-t border-line pt-2">
              {row(
                'Чистый результат',
                signedRub(period.net),
                `font-bold ${period.net >= 0 ? 'text-emerald-300' : 'text-rose-300'}`
              )}
            </div>
            <div className="rounded-lg bg-panel-2 p-3 text-xs">
              <div className="mb-1 font-semibold text-violet-300">Деньги владельца: отдельно от результата</div>
              {row('Забрано себе за период', rub(period.ownerDraws), 'text-slate-300')}
              {row('Возвращено в кассу за период', rub(period.ownerInvested), 'text-slate-300')}
              {row('Всего у владельца сейчас', rub(state.ownerWithdrawn), 'text-violet-300')}
            </div>
          </div>

          <div className="space-y-2 text-sm">
            <h3 className="text-xs font-semibold text-slate-400">Сверка кассы за всё время</h3>
            {row('Стартовый капитал', rub(audit.initialCash))}
            {row('+ Выручка', rub(audit.revenue), 'text-emerald-300')}
            {row('− Все расходы', rub(audit.totalExpenses), 'text-amber-300')}
            {row('− Забрано владельцем', rub(audit.ownerDraws), 'text-violet-300')}
            {row('+ Возвращено владельцем', rub(audit.ownerInvested), 'text-violet-300')}
            <div className="border-t border-line pt-2">{row('Расчётная касса', rub(audit.expectedBusinessCash), 'font-bold text-white')}</div>
            {row('Касса в игре', rub(audit.actualBusinessCash), 'font-bold text-white')}
            {row('Разница', `${audit.cashDiscrepancy} ₽`, audit.cashDiscrepancy === 0 ? 'text-emerald-300' : 'text-rose-300')}
            <p className="pt-1 text-[11px] leading-snug text-slate-500">
              Упущенный спрос ({audit.missedSalesCount}) и отклонённые автозаказы ({audit.autoSkippedCount}) записываются с
              суммой 0 ₽: деньги они не двигают, но влияют на лояльность и адаптацию.
            </p>
          </div>
        </div>
      </Panel>

      <Panel title="По точкам за выбранный период">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Точка</th>
                <th className="py-2 pr-3 text-right font-medium">Выручка</th>
                <th className="py-2 pr-3 text-right font-medium">Закупки</th>
                <th className="py-2 pr-3 text-right font-medium">Аренда</th>
                <th className="py-2 pr-3 text-right font-medium">Расширение</th>
                <th className="py-2 pr-3 text-right font-medium">Результат</th>
                <th className="py-2 text-right font-medium">Продано, шт.</th>
              </tr>
            </thead>
            <tbody>
              {byShop.map(({ shopId, shopName, summary: s }) => (
                <tr key={shopId} className="border-t border-line/60 text-slate-300">
                  <td className="py-2 pr-3 text-white">{shopName}</td>
                  <td className="py-2 pr-3 text-right">{rub(s.revenue)}</td>
                  <td className="py-2 pr-3 text-right">{rub(s.purchases)}</td>
                  <td className="py-2 pr-3 text-right">{rub(s.opex)}</td>
                  <td className="py-2 pr-3 text-right">{rub(s.upgrades)}</td>
                  <td className={`py-2 pr-3 text-right font-semibold ${s.net >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {signedRub(s.net)}
                  </td>
                  <td className="py-2 text-right">{s.unitsSold}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Операции владельца записаны на главную точку и в таблицу не входят: это не доходы и не расходы магазина.
        </p>
      </Panel>
    </div>
  );
}
