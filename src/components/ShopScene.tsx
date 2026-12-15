import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Building2,
  Check,
  FastForward,
  Play,
  Plus,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  canUpgradeBusiness,
  getStarterStockCost,
  getTotalRevenue,
  getUnitPurchaseCost,
  isProductUnlocked,
} from '../engine/gameEngine';
import { dailyRentTotal } from '../engine/analytics';
import {
  BRANCH_TEMPLATES,
  NEW_BRANCH_COST,
  STAGE_CONFIG,
  STAGE_ORDER,
} from '../engine/initialData';
import type { GameState, LedgerEntry, Shop } from '../types/game';
import {
  btnGhost,
  btnPrimary,
  Meter,
  Panel,
  PriceTag,
  rub,
  signedRub,
  styleOf,
} from './ui';

/* ------------------------------------------------------------------ */
/*  События сцены: превращают новые записи журнала в «жизнь» на улице  */
/* ------------------------------------------------------------------ */

export type SceneEventKind = 'sale' | 'missed' | 'delivery' | 'auto' | 'skip' | 'rent';

export interface SceneEvent {
  id: string;
  kind: SceneEventKind;
  shopId: string;
  label: string;
}

export interface SceneBatch {
  key: number;
  items: SceneEvent[];
  hidden: number;
  dayFrom: number;
  dayTo: number;
}

function toEvent(e: LedgerEntry): SceneEvent | null {
  switch (e.type) {
    case 'SALE':
      return { id: e.id, kind: 'sale', shopId: e.shopId, label: signedRub(e.cashDelta) };
    case 'MISSED_SALE':
      return {
        id: e.id,
        kind: 'missed',
        shopId: e.shopId,
        label: `нет: ${(e.productName ?? 'товар').split(' ')[0]}`,
      };
    case 'PURCHASE':
      return {
        id: e.id,
        kind: e.source === 'AUTO_RULE' ? 'auto' : 'delivery',
        shopId: e.shopId,
        label: `${e.source === 'AUTO_RULE' ? 'авто ' : ''}+${e.quantity} шт.`,
      };
    case 'AUTO_SKIPPED':
      return { id: e.id, kind: 'skip', shopId: e.shopId, label: 'автозаказ отклонён' };
    case 'OPEX':
      return { id: e.id, kind: 'rent', shopId: e.shopId, label: `аренда ${signedRub(e.cashDelta)}` };
    default:
      return null;
  }
}

function sampleEvenly<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.floor((i * arr.length) / n)]);
  return out;
}

const QUOTA: Record<SceneEventKind, number> = {
  sale: 8,
  missed: 3,
  delivery: 3,
  auto: 3,
  skip: 2,
  rent: 1,
};

/**
 * Берёт новые записи журнала (в хронологическом порядке) и оставляет для сцены
 * небольшую выборку: при потоке на 30 дней рисовать тысячи покупателей незачем.
 */
export function buildSceneBatch(
  fresh: LedgerEntry[],
  dayFrom: number,
  dayTo: number
): SceneBatch | null {
  const all = fresh.map(toEvent).filter((x): x is SceneEvent => x !== null);
  if (all.length === 0) return null;

  const picked = new Set<string>();
  (Object.keys(QUOTA) as SceneEventKind[]).forEach((kind) => {
    sampleEvenly(
      all.filter((ev) => ev.kind === kind),
      QUOTA[kind]
    ).forEach((ev) => picked.add(ev.id));
  });
  const items = all.filter((ev) => picked.has(ev.id));
  return { key: Date.now(), items, hidden: all.length - items.length, dayFrom, dayTo };
}

const WALK_MS = 2800;
const TRUCK_MS = 3300;

function timing(count: number) {
  const stagger = Math.min(520, Math.max(220, 3400 / Math.max(1, count)));
  return { stagger, total: count * stagger + TRUCK_MS };
}

/* ------------------------------------------------------------------ */
/*  SVG-сцена                                                          */
/* ------------------------------------------------------------------ */

const W = 960;
const H = 340;
const SIDEWALK_Y = 266;
const PEOPLE_COLORS = ['#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#fb923c', '#f87171'];
const SIGN_NAMES = ['ЦЕНТРАЛЬНЫЙ', 'СЕВЕРНЫЙ', 'ВОКЗАЛЬНЫЙ'];
const SKYLINE_HEIGHTS = [120, 160, 100, 180, 140, 110, 170, 130];

function centersFor(state: GameState): number[] {
  return state.stage === 'CHAIN' ? [180, 480, 780] : [480];
}

function Shelves({
  x,
  y,
  w,
  h,
  products,
  shop,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  products: GameState['catalog'];
  shop: Shop;
}) {
  const n = products.length;
  const rows = n > 5 ? 2 : 1;
  const cols = Math.ceil(n / rows);
  const cw = w / cols;
  const rh = h / rows;
  const maxBoxes = rows === 2 ? 4 : 6;
  const bh = rows === 2 ? 4 : 5;
  const bw = Math.min(18, cw - 6);

  return (
    <g>
      {products.map((p, i) => {
        const r = Math.floor(i / cols);
        const c = i % cols;
        const stock = shop.inventory[p.id]?.stock ?? 0;
        const filled = Math.min(maxBoxes, Math.ceil(stock / 5));
        const st = styleOf(p.id);
        const cx = x + c * cw + cw / 2;
        const baseY = y + r * rh + rh - 3;
        return (
          <g key={p.id}>
            <text
              x={cx}
              y={y + r * rh + Math.min(12, rh * 0.42)}
              textAnchor="middle"
              fontSize={Math.min(12, cw * 0.55)}
            >
              {st.emoji}
            </text>
            {Array.from({ length: maxBoxes }).map((_, k) => (
              <rect
                key={k}
                x={cx - bw / 2}
                y={baseY - (k + 1) * (bh + 1)}
                width={bw}
                height={bh}
                rx="1"
                fill={k < filled ? st.color : 'none'}
                stroke={k < filled ? 'none' : '#33426b'}
                strokeDasharray={k < filled ? undefined : '2 2'}
                opacity={k < filled ? 1 : 0.6}
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}

function Storefront({
  cx,
  index,
  state,
  shop,
  active,
  onSelect,
}: {
  cx: number;
  index: number;
  state: GameState;
  shop: Shop;
  active: boolean;
  onSelect: () => void;
}) {
  const products = state.catalog.filter((p) => isProductUnlocked(p, state.stage));
  const stage = state.stage;
  const g =
    stage === 'KIOSK'
      ? { w: 190, top: 146 }
      : stage === 'MINIMARKET'
        ? { w: 320, top: 96 }
        : { w: 250, top: 110 };
  const left = cx - g.w / 2;
  const bottom = 250;
  const win =
    stage === 'KIOSK'
      ? { x: left + 14, y: g.top + 34, w: g.w - 28, h: 46 }
      : stage === 'MINIMARKET'
        ? { x: left + 16, y: g.top + 46, w: 196, h: 84 }
        : { x: left + 14, y: g.top + 40, w: 150, h: 76 };
  const signName =
    stage === 'KIOSK' ? 'ЛАРЁК' : stage === 'MINIMARKET' ? 'МИНИМАРКЕТ' : `№${index + 1} ${SIGN_NAMES[index] ?? ''}`;

  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`Выбрать точку: ${shop.name}`}
      aria-pressed={active}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      style={{
        cursor: 'pointer',
        filter: active ? 'drop-shadow(0 0 10px rgba(255,210,63,.5))' : undefined,
        opacity: active || state.shops.length === 1 ? 1 : 0.82,
      }}
    >
      <rect
        x={left}
        y={g.top}
        width={g.w}
        height={bottom - g.top}
        rx="6"
        fill="#1d2744"
        stroke={active ? '#ffd23f' : '#33426b'}
        strokeWidth={active ? 2.5 : 1.5}
      />

      {stage === 'KIOSK' ? (
        <>
          {Array.from({ length: 8 }).map((_, i) => (
            <rect
              key={i}
              x={left + (i * g.w) / 8}
              y={g.top}
              width={g.w / 8}
              height={24}
              fill={i % 2 === 0 ? '#ffd23f' : '#f8fafc'}
            />
          ))}
          <text x={cx} y={g.top - 8} textAnchor="middle" fontSize="13" fontWeight="700" fill="#ffd23f">
            {signName}
          </text>
          <rect x={left + 8} y={g.top + 82} width={g.w - 16} height={10} rx="2" fill="#33426b" />
        </>
      ) : (
        <>
          <rect x={left} y={g.top} width={g.w} height={stage === 'MINIMARKET' ? 30 : 26} rx="6" fill="#ffd23f" />
          <text
            x={cx}
            y={g.top + (stage === 'MINIMARKET' ? 20 : 18)}
            textAnchor="middle"
            fontSize={stage === 'MINIMARKET' ? 14 : 11}
            fontWeight="700"
            fill="#0b1020"
          >
            {signName}
          </text>
          <rect
            x={stage === 'MINIMARKET' ? left + g.w - 88 : left + g.w - 72}
            y={g.top + (stage === 'MINIMARKET' ? 46 : 40)}
            width={stage === 'MINIMARKET' ? 60 : 50}
            height={bottom - g.top - (stage === 'MINIMARKET' ? 46 : 40)}
            rx="3"
            fill="#2a3558"
            stroke="#3b4c7c"
          />
        </>
      )}

      <rect x={win.x} y={win.y} width={win.w} height={win.h} rx="4" fill="#0c1228" stroke="#38bdf8" strokeOpacity=".5" />
      <Shelves
        x={win.x + 6}
        y={win.y + 4}
        w={win.w - 12}
        h={win.h - 8}
        products={products}
        shop={shop}
      />
    </g>
  );
}

function Person({ color }: { color: string }) {
  return (
    <g className="bob">
      <ellipse cx="0" cy="1" rx="7" ry="2" fill="#000" opacity=".25" />
      <rect x="-3.5" y="-9" width="3" height="9" rx="1.5" fill="#1b2340" />
      <rect x="0.5" y="-9" width="3" height="9" rx="1.5" fill="#1b2340" />
      <rect x="-4.5" y="-24" width="9" height="15" rx="4" fill={color} />
      <circle cx="0" cy="-30" r="5.5" fill="#f1c9a5" />
    </g>
  );
}

function TruckSprite({ color }: { color: string }) {
  return (
    <g>
      <rect x="-70" y="-34" width="58" height="30" rx="4" fill={color} />
      <rect x="-12" y="-26" width="22" height="22" rx="4" fill="#e2e8f0" />
      <rect x="-6" y="-22" width="12" height="9" rx="2" fill="#0c1228" />
      <text x="-41" y="-13" textAnchor="middle" fontSize="15">
        📦
      </text>
      <circle cx="-52" cy="-2" r="6" fill="#0b1020" stroke="#94a3b8" strokeWidth="2" />
      <circle cx="0" cy="-2" r="6" fill="#0b1020" stroke="#94a3b8" strokeWidth="2" />
    </g>
  );
}

function Pill({
  x,
  y,
  text,
  tone,
  delay,
  dur,
}: {
  x: number;
  y: number;
  text: string;
  tone: 'good' | 'bad' | 'auto' | 'neutral';
  delay: number;
  dur: number;
}) {
  const w = text.length * 6.6 + 20;
  const fill =
    tone === 'good' ? '#ffd23f' : tone === 'bad' ? '#fb7185' : tone === 'auto' ? '#a78bfa' : '#e2e8f0';
  return (
    <g transform={`translate(${x},${y})`}>
      <g className="pill" style={{ '--delay': `${delay}ms`, '--dur': `${dur}ms` } as CSSProperties}>
        <rect x={-w / 2} y={-11} width={w} height={22} rx={11} fill={fill} />
        <text textAnchor="middle" y={4} fontSize="10.5" fontWeight="700" fill="#0b1020">
          {text}
        </text>
      </g>
    </g>
  );
}

function SceneSvg({
  state,
  activeShopId,
  onSelectShop,
  batch,
  playing,
}: {
  state: GameState;
  activeShopId: string;
  onSelectShop: (id: string) => void;
  batch: SceneBatch | null;
  playing: boolean;
}) {
  const centers = centersFor(state);
  const { stagger, total } = timing(batch?.items.length ?? 0);
  const days = batch ? batch.dayTo - batch.dayFrom : 0;
  const iters = Math.min(6, Math.max(1, days));
  const sunVars = { '--dur': `${total / iters}ms`, '--iters': iters } as CSSProperties;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="scene-svg block h-auto w-full select-none"
      role="img"
      aria-label={`Сцена: ${STAGE_CONFIG[state.stage].title}`}
    >
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#16224a" />
          <stop offset="1" stopColor="#3a5890" />
        </linearGradient>
        <pattern id="lit" width="14" height="16" patternUnits="userSpaceOnUse">
          <rect x="3" y="4" width="4" height="5" fill="#ffd23f" opacity=".22" />
        </pattern>
      </defs>

      <rect width={W} height={H} fill="url(#sky)" />

      {/* Солнце: в покое стоит на месте, во время игрового дня проходит дугу */}
      {playing ? (
        <g className="sun" style={sunVars}>
          <circle r="16" fill="#ffd23f" />
          <circle r="26" fill="#ffd23f" opacity=".18" />
        </g>
      ) : (
        <g transform="translate(860,58)">
          <circle r="15" fill="#ffd23f" opacity=".9" />
          <circle r="26" fill="#ffd23f" opacity=".14" />
        </g>
      )}

      {/* Силуэты домов на заднем плане */}
      {SKYLINE_HEIGHTS.map((h, i) => (
        <g key={i}>
          <rect x={i * 120} y={250 - h} width="118" height={h} fill="#111a36" />
          <rect x={i * 120} y={250 - h} width="118" height={h} fill="url(#lit)" />
        </g>
      ))}

      {/* Тротуар и дорога */}
      <rect x="0" y="250" width={W} height="22" fill="#2a3558" />
      <rect x="0" y="272" width={W} height="68" fill="#161d36" />
      <line x1="0" y1="272" x2={W} y2="272" stroke="#3b4c7c" strokeWidth="2" />
      <line x1="0" y1="312" x2={W} y2="312" stroke="#33426b" strokeWidth="2" strokeDasharray="24 18" />

      <g className="road-car" transform="translate(0,0)">
        <g transform="translate(0,300)">
          <rect x="0" y="-16" width="46" height="14" rx="5" fill="#fb7185" />
          <rect x="10" y="-24" width="24" height="10" rx="4" fill="#fda4af" />
          <circle cx="11" cy="-2" r="4" fill="#0b1020" />
          <circle cx="35" cy="-2" r="4" fill="#0b1020" />
        </g>
      </g>

      {/* Торговые точки */}
      {centers.map((cx, i) => {
        const shop = state.shops[i];
        if (shop) {
          return (
            <Storefront
              key={shop.id}
              cx={cx}
              index={i}
              state={state}
              shop={shop}
              active={shop.id === activeShopId}
              onSelect={() => onSelectShop(shop.id)}
            />
          );
        }
        return (
          <g key={`lot_${i}`} opacity=".8">
            <rect
              x={cx - 110}
              y={150}
              width="220"
              height="100"
              rx="8"
              fill="none"
              stroke="#ffd23f"
              strokeOpacity=".5"
              strokeDasharray="6 6"
            />
            <text x={cx} y={196} textAnchor="middle" fontSize="12" fill="#ffd23f">
              СВОБОДНЫЙ УЧАСТОК
            </text>
            <text x={cx} y={216} textAnchor="middle" fontSize="11" fill="#94a3b8">
              {rub(NEW_BRANCH_COST)}
            </text>
          </g>
        );
      })}

      {/* Смена времени суток во время проигрывания дня */}
      {playing && (
        <rect className="daylight" width={W} height={H} fill="#0b1020" style={{ ...sunVars, pointerEvents: 'none' }} />
      )}

      {/* Покупатели, поставки и всплывающие суммы */}
      {playing &&
        batch?.items.map((ev, i) => {
          const shopIdx = Math.max(0, state.shops.findIndex((s) => s.id === ev.shopId));
          const door = centers[Math.min(shopIdx, centers.length - 1)];
          const delay = Math.round(i * stagger);
          const key = `${batch.key}_${ev.id}`;

          if (ev.kind === 'sale' || ev.kind === 'missed') {
            const fromLeft = i % 2 === 0;
            const x1 = door + ((i % 3) - 1) * 16;
            const vars = {
              '--x0': `${fromLeft ? -30 : W + 30}px`,
              '--x1': `${x1}px`,
              '--x2': `${fromLeft ? W + 30 : -30}px`,
              '--dur': `${WALK_MS}ms`,
              '--delay': `${delay}ms`,
            } as CSSProperties;
            return (
              <g key={key}>
                <g transform={`translate(0,${SIDEWALK_Y})`}>
                  <g className="actor" style={vars}>
                    <Person color={PEOPLE_COLORS[i % PEOPLE_COLORS.length]} />
                  </g>
                </g>
                <Pill
                  x={x1}
                  y={SIDEWALK_Y - 46}
                  text={ev.label}
                  tone={ev.kind === 'sale' ? 'good' : 'bad'}
                  delay={delay + WALK_MS * 0.4}
                  dur={1200}
                />
              </g>
            );
          }

          if (ev.kind === 'delivery' || ev.kind === 'auto') {
            const x1 = door + 70;
            const vars = {
              '--x0': `${-120}px`,
              '--x1': `${x1}px`,
              '--x2': `${W + 120}px`,
              '--dur': `${TRUCK_MS}ms`,
              '--delay': `${delay}ms`,
            } as CSSProperties;
            return (
              <g key={key}>
                <g transform="translate(0,330)">
                  <g className="truck" style={vars}>
                    <TruckSprite color={ev.kind === 'auto' ? '#a78bfa' : '#38bdf8'} />
                  </g>
                </g>
                <Pill
                  x={x1 - 40}
                  y={288}
                  text={ev.label}
                  tone={ev.kind === 'auto' ? 'auto' : 'good'}
                  delay={delay + TRUCK_MS * 0.36}
                  dur={1400}
                />
              </g>
            );
          }

          return (
            <Pill
              key={key}
              x={door}
              y={ev.kind === 'rent' ? 74 : 84}
              text={ev.label}
              tone={ev.kind === 'skip' ? 'bad' : 'neutral'}
              delay={delay}
              dur={1800}
            />
          );
        })}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Основной компонент                                                 */
/* ------------------------------------------------------------------ */

interface ShopSceneProps {
  state: GameState;
  activeShop: Shop;
  batch: SceneBatch | null;
  onSelectShop: (shopId: string) => void;
  onQuickBuy: (shopId: string, productId: string, qty: number) => void;
  onQuickSell: (shopId: string, productId: string, qty: number) => void;
  onUpgrade: () => void;
  onOpenBranch: () => void;
  onSimulate: (days: number) => void;
}

export function ShopScene({
  state,
  activeShop,
  batch,
  onSelectShop,
  onQuickBuy,
  onQuickSell,
  onUpgrade,
  onOpenBranch,
  onSimulate,
}: ShopSceneProps) {
  const stageCfg = STAGE_CONFIG[state.stage];
  const [playing, setPlaying] = useState(false);
  const [shownDay, setShownDay] = useState(state.day);

  // Проигрываем новую пачку событий и «прокручиваем» счётчик дней
  useEffect(() => {
    if (!batch) return;
    setPlaying(true);
    const days = batch.dayTo - batch.dayFrom;
    const { total } = timing(batch.items.length);
    setShownDay(batch.dayFrom);
    let step = 0;
    const ticks = Math.max(1, days);
    const interval = setInterval(() => {
      step += 1;
      setShownDay(batch.dayFrom + Math.min(days, Math.round((step / ticks) * days)));
    }, total / ticks);
    const stop = setTimeout(() => {
      clearInterval(interval);
      setPlaying(false);
    }, total);
    return () => {
      clearInterval(interval);
      clearTimeout(stop);
    };
  }, [batch]);

  useEffect(() => {
    if (!playing) setShownDay(state.day);
  }, [state.day, playing]);

  const unlocked = useMemo(
    () => state.catalog.filter((p) => isProductUnlocked(p, state.stage)),
    [state.catalog, state.stage]
  );
  const recent = state.ledger.slice(0, 6);

  return (
    <div className="space-y-4">
      {/* Сцена */}
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="relative">
          <SceneSvg
            state={state}
            activeShopId={activeShop.id}
            onSelectShop={onSelectShop}
            batch={batch}
            playing={playing}
          />
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-ink/75 px-3 py-1 font-display text-xs font-bold text-tag backdrop-blur">
              День {shownDay}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/75 px-3 py-1 text-xs font-medium text-slate-200 backdrop-blur">
              <Store className="h-3.5 w-3.5 text-tag" />
              {stageCfg.title}
            </span>
          </div>
          {playing && batch && batch.hidden > 0 && (
            <span className="pointer-events-none absolute bottom-2 left-3 rounded-full bg-ink/75 px-3 py-1 text-[11px] text-slate-300 backdrop-blur">
              На сцене {batch.items.length} событий из {batch.items.length + batch.hidden}: остальные в журнале
            </span>
          )}
        </div>

        {/* Управление временем и выбор точки */}
        <div className="flex flex-col gap-3 border-t border-line p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {state.shops.map((shop) => {
              const selected = shop.id === activeShop.id;
              return (
                <button
                  key={shop.id}
                  onClick={() => onSelectShop(shop.id)}
                  aria-pressed={selected}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition cursor-pointer ${
                    selected
                      ? 'bg-tag font-bold text-ink'
                      : 'border border-line bg-panel-2 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  {shop.name}
                  <span className={selected ? 'text-ink/70' : 'text-slate-500'}>
                    аренда {shop.dailyRent} ₽/д
                  </span>
                </button>
              );
            })}
            {state.stage === 'CHAIN' && state.shops.length < stageCfg.maxShops && (
              <button
                onClick={onOpenBranch}
                className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-tag/60 px-3 py-2 text-xs font-medium text-tag transition hover:bg-tag-dim cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Открыть филиал · {rub(NEW_BRANCH_COST)}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => onSimulate(1)} className={btnPrimary}>
              <Play className="h-4 w-4 fill-current" />
              Прожить день
            </button>
            <button onClick={() => onSimulate(7)} className={btnGhost}>
              <FastForward className="h-4 w-4 text-tag" />
              +7 дней
            </button>
            <button
              onClick={() => onSimulate(30)}
              title="Сгенерировать большой поток операций за 30 игровых дней"
              className={btnGhost}
            >
              <Sparkles className="h-4 w-4 text-tag" />
              Поток: +30 дней
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Полки выбранной точки */}
        <Panel
          className="lg:col-span-8"
          title={`Полки: ${activeShop.name}`}
          icon={<Truck className="h-4 w-4 text-tag" />}
          action={
            stageCfg.wholesaleDiscount > 0 ? (
              <span className="rounded-full border border-tag/40 px-2.5 py-0.5 text-[11px] font-medium text-tag">
                Опт от 20 шт. · скидка {Math.round(stageCfg.wholesaleDiscount * 100)}%
              </span>
            ) : undefined
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {unlocked.map((product) => {
              const inv = activeShop.inventory[product.id] ?? {
                productId: product.id,
                stock: 0,
                retailPrice: product.baseRetailPrice,
              };
              const mult = state.adaptation.multipliers[product.id] ?? 1;
              const empty = inv.stock === 0;
              const low = inv.stock > 0 && inv.stock < 5;
              const { unitCost } = getUnitPurchaseCost(product, 10, state.stage);
              const batchCost = unitCost * 10;
              const shortfall = batchCost - state.businessCash;
              const st = styleOf(product.id);
              return (
                <article
                  key={product.id}
                  className={`rounded-xl border p-3 ${
                    empty
                      ? 'border-rose-400/50 bg-rose-950/20'
                      : low
                        ? 'border-amber-400/40 bg-amber-950/10'
                        : 'border-line bg-panel-2'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="grid h-10 w-10 place-items-center rounded-lg text-xl"
                        style={{ background: `${st.color}26` }}
                        aria-hidden
                      >
                        {st.emoji}
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-white">{product.name}</h3>
                        <p className="text-[11px] text-slate-400">
                          закупка {unitCost} ₽ · спрос{' '}
                          <span
                            className={
                              mult > 1.05
                                ? 'text-emerald-400'
                                : mult < 0.95
                                  ? 'text-rose-400'
                                  : 'text-slate-300'
                            }
                          >
                            ×{mult.toFixed(2)}
                          </span>
                        </p>
                      </div>
                    </div>
                    <PriceTag price={inv.retailPrice} />
                  </div>

                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span
                        className={
                          empty ? 'font-semibold text-rose-300' : low ? 'text-amber-300' : 'text-slate-300'
                        }
                      >
                        {empty ? (
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" /> Полка пуста
                          </span>
                        ) : (
                          `${inv.stock} шт. на полке`
                        )}
                      </span>
                      {low && <span className="text-amber-300">скоро закончится</span>}
                    </div>
                    <Meter
                      value={inv.stock}
                      max={40}
                      tone={empty ? 'bad' : low ? 'warn' : 'tag'}
                      label={`Остаток: ${product.name}`}
                    />
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <button
                      onClick={() => onQuickBuy(activeShop.id, product.id, 10)}
                      className={`${btnGhost} flex-1`}
                      title={
                        shortfall > 0
                          ? `Не хватает ${rub(shortfall)} на партию 10 шт.`
                          : 'Заказать партию 10 шт.'
                      }
                    >
                      <Truck className="h-3.5 w-3.5 text-sky-300" />
                      +10 · {rub(batchCost)}
                    </button>
                    <button
                      onClick={() => onQuickSell(activeShop.id, product.id, 1)}
                      className={btnGhost}
                    >
                      Продать 1
                    </button>
                  </div>
                  {shortfall > 0 && (
                    <p className="mt-1.5 text-[11px] text-amber-300">
                      Партия 10 шт. не по карману: не хватает {rub(shortfall)}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </Panel>

        <div className="space-y-4 lg:col-span-4">
          <Roadmap state={state} onUpgrade={onUpgrade} onOpenBranch={onOpenBranch} />

          <Panel title="Последние операции">
            <ul className="space-y-1.5">
              {recent.map((op) => {
                const missed = op.type === 'MISSED_SALE' || op.type === 'AUTO_SKIPPED';
                return (
                  <li
                    key={op.id}
                    className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                      missed
                        ? 'border-rose-400/30 bg-rose-950/20 text-rose-200'
                        : 'border-line bg-panel-2 text-slate-300'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="mr-1.5 text-slate-500">Д{op.day}</span>
                      {op.comment}
                    </span>
                    {op.cashDelta !== 0 && (
                      <span
                        className={`shrink-0 font-semibold ${
                          op.cashDelta > 0 ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {signedRub(op.cashDelta)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Дорожная карта: ларёк → минимаркет → сеть                          */
/* ------------------------------------------------------------------ */

function Roadmap({
  state,
  onUpgrade,
  onOpenBranch,
}: {
  state: GameState;
  onUpgrade: () => void;
  onOpenBranch: () => void;
}) {
  const check = canUpgradeBusiness(state);
  const next = check.nextStage ? STAGE_CONFIG[check.nextStage] : null;
  const revenue = getTotalRevenue(state);
  const currentIdx = STAGE_ORDER.indexOf(state.stage);
  const rentNow = dailyRentTotal(state);

  const req = (
    label: string,
    value: number,
    need: number,
    format: (n: number) => string
  ) => (
    <div key={label}>
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="text-slate-300">{label}</span>
        <span className={value >= need ? 'font-semibold text-emerald-400' : 'text-slate-400'}>
          {value >= need && <Check className="mr-0.5 inline h-3 w-3" />}
          {format(value)} / {format(need)}
        </span>
      </div>
      <Meter value={value} max={need} tone={value >= need ? 'good' : 'tag'} label={label} />
    </div>
  );

  // Расчёт «а что останется после»: помогает не загнать себя в кассовый разрыв
  const cashAfterUpgrade = next ? state.businessCash - next.upgradeCost : 0;
  const branchTpl = BRANCH_TEMPLATES[state.shops.length];
  const canBranch = state.stage === 'CHAIN' && state.shops.length < STAGE_CONFIG.CHAIN.maxShops && branchTpl;
  const cashAfterBranch = state.businessCash - NEW_BRANCH_COST;
  const runwayAfterBranch = branchTpl ? cashAfterBranch / (rentNow + branchTpl.dailyRent) : 0;

  return (
    <Panel title="Развитие бизнеса" icon={<TrendingUp className="h-4 w-4 text-tag" />}>
      <ol className="mb-4 flex items-center">
        {STAGE_ORDER.map((id, i) => {
          const done = i < currentIdx;
          const current = i === currentIdx;
          return (
            <li key={id} className="flex flex-1 items-center last:flex-none">
              <div className="flex flex-col items-center gap-1 text-center">
                <span
                  className={`grid h-8 w-8 place-items-center rounded-full border-2 text-xs font-bold ${
                    current
                      ? 'border-tag bg-tag text-ink'
                      : done
                        ? 'border-emerald-400 bg-emerald-400/15 text-emerald-300'
                        : 'border-line text-slate-500'
                  }`}
                >
                  {done ? <Check className="h-4 w-4" /> : i + 1}
                </span>
                <span className={`text-[10px] leading-tight ${current ? 'text-white' : 'text-slate-500'}`}>
                  {STAGE_CONFIG[id].title}
                </span>
              </div>
              {i < STAGE_ORDER.length - 1 && (
                <span className={`mx-1 mb-4 h-0.5 flex-1 ${done ? 'bg-emerald-400/60' : 'bg-line'}`} />
              )}
            </li>
          );
        })}
      </ol>

      {next ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-300">
            Дальше: <strong className="text-white">{next.title}</strong>. Переход стоит{' '}
            <strong className="text-tag">{rub(next.upgradeCost)}</strong> и спишется из кассы.
          </p>
          {req('Касса', state.businessCash, next.minCashRequired, rub)}
          {req('Выручка за всё время', revenue, next.minRevenueRequired, rub)}
          {req('Лояльность', Math.round(state.reputation), next.minReputationRequired, (n) => `${n}%`)}

          <ul className="space-y-1 text-[11px] text-slate-400">
            {next.perks.map((perk) => (
              <li key={perk} className="flex gap-1.5">
                <span className="text-tag">+</span>
                {perk}
              </li>
            ))}
          </ul>

          {check.canUpgrade && (
            <p className={`text-[11px] ${cashAfterUpgrade < rentNow * 5 ? 'text-amber-300' : 'text-slate-400'}`}>
              После перехода в кассе останется {rub(cashAfterUpgrade)} — на {Math.floor(cashAfterUpgrade / Math.max(1, rentNow))} дн. аренды
              {cashAfterUpgrade < rentNow * 5 ? '. Запас небольшой: подкопите ещё.' : '.'}
            </p>
          )}

          <button onClick={onUpgrade} disabled={!check.canUpgrade} className={`${btnPrimary} w-full`}>
            <ArrowUpCircle className="h-4 w-4" />
            Расширить до «{next.title}»
          </button>
          {!check.canUpgrade && (
            <p className="text-[11px] text-slate-500">Не хватает: {check.reasons.join('; ').toLowerCase()}</p>
          )}
        </div>
      ) : (
        <div className="space-y-3 text-xs text-slate-300">
          <p>
            Вы владелец торговой сети: <strong className="text-white">{state.shops.length} из 3</strong> точек.
          </p>
          {canBranch ? (
            <>
              <p>
                Следующий филиал «{branchTpl.name}» стоит {rub(NEW_BRANCH_COST)}, из них{' '}
                {rub(getStarterStockCost(state, 'CHAIN'))} — стартовая поставка на полки. Аренда +{rub(branchTpl.dailyRent)}/день.
              </p>
              {state.businessCash >= NEW_BRANCH_COST && (
                <p className={runwayAfterBranch < 5 ? 'text-amber-300' : 'text-slate-400'}>
                  После открытия в кассе останется {rub(cashAfterBranch)}: хватит на{' '}
                  {Math.max(0, Math.floor(runwayAfterBranch))} дн. аренды всей сети.
                  {runwayAfterBranch < 5 && ' Рискованно — выручки с пустых полок можно не дождаться.'}
                </p>
              )}
              <button
                onClick={onOpenBranch}
                disabled={state.businessCash < NEW_BRANCH_COST}
                className={`${btnPrimary} w-full`}
              >
                <Plus className="h-4 w-4" />
                Открыть филиал
              </button>
            </>
          ) : (
            <p className="text-emerald-300">Максимальный этап: все филиалы открыты.</p>
          )}
        </div>
      )}
    </Panel>
  );
}
