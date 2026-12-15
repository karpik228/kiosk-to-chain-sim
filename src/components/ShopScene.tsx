import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Building2,
  Check,
  FastForward,
  Play,
  Plus,
  RotateCw,
  SkipForward,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  canUpgradeBusiness,
  getStarterStockCost,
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

export type SceneEventKind =
  | 'sale'
  | 'missed'
  | 'delivery'
  | 'auto'
  | 'skip'
  | 'rent'
  | 'transfer'
  | 'owner_draw'
  | 'owner_invest'
  | 'upgrade';

export interface SceneEvent {
  id: string;
  kind: SceneEventKind;
  shopId: string;
  toShopId?: string;
  productId?: string;
  label: string;
}

export interface SceneBatch {
  key: number;
  items: SceneEvent[];
  hidden: number;
  dayFrom: number;
  dayTo: number;
}

function sampleEvenly<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.floor((i * arr.length) / n)]);
  return out;
}

const QUOTA: Record<SceneEventKind, number> = {
  sale: 8,
  missed: 4,
  delivery: 3,
  auto: 3,
  skip: 2,
  rent: 1,
  transfer: 2,
  owner_draw: 2,
  owner_invest: 2,
  upgrade: 2,
};

/**
 * Превращает новые записи журнала (в хронологическом порядке) в выборку
 * живых сценок: покупатели с товаром, грузовики поставок, курьеры между филиалами и действия владельца.
 */
export function buildSceneBatch(
  fresh: LedgerEntry[],
  dayFrom: number,
  dayTo: number
): SceneBatch | null {
  const all: SceneEvent[] = [];

  for (let i = 0; i < fresh.length; i++) {
    const e = fresh[i];
    const icon = e.productId ? styleOf(e.productId).emoji : '';
    switch (e.type) {
      case 'SALE':
        all.push({
          id: e.id,
          kind: 'sale',
          shopId: e.shopId,
          productId: e.productId,
          label: `${icon ? `${icon} ` : ''}${signedRub(e.cashDelta)}`,
        });
        break;
      case 'MISSED_SALE':
        all.push({
          id: e.id,
          kind: 'missed',
          shopId: e.shopId,
          productId: e.productId,
          label: `${icon ? `${icon} ` : ''}нет на полке`,
        });
        break;
      case 'PURCHASE':
        all.push({
          id: e.id,
          kind: e.source === 'AUTO_RULE' ? 'auto' : 'delivery',
          shopId: e.shopId,
          productId: e.productId,
          label: `${icon ? `${icon} ` : ''}${e.source === 'AUTO_RULE' ? 'авто ' : ''}+${e.quantity} шт.`,
        });
        break;
      case 'AUTO_SKIPPED':
        all.push({
          id: e.id,
          kind: 'skip',
          shopId: e.shopId,
          productId: e.productId,
          label: 'автозаказ отклонён',
        });
        break;
      case 'OPEX':
        all.push({
          id: e.id,
          kind: 'rent',
          shopId: e.shopId,
          label: `аренда ${signedRub(e.cashDelta)}`,
        });
        break;
      case 'TRANSFER':
        if (e.comment.startsWith('Отправка')) {
          const next = fresh[i + 1];
          all.push({
            id: e.id,
            kind: 'transfer',
            shopId: e.shopId,
            toShopId: next?.type === 'TRANSFER' ? next.shopId : undefined,
            productId: e.productId,
            label: `${icon ? `${icon} ` : ''}⇄ ${e.quantity} шт.`,
          });
        }
        break;
      case 'OWNER_DRAW':
        all.push({
          id: e.id,
          kind: 'owner_draw',
          shopId: e.shopId,
          label: `${signedRub(e.cashDelta)} себе`,
        });
        break;
      case 'OWNER_INVEST':
        all.push({
          id: e.id,
          kind: 'owner_invest',
          shopId: e.shopId,
          label: `${signedRub(e.cashDelta)} в кассу`,
        });
        break;
      case 'UPGRADE':
        all.push({
          id: e.id,
          kind: 'upgrade',
          shopId: e.shopId,
          label: 'Новый уровень бизнеса!',
        });
        break;
    }
  }

  if (all.length === 0) return null;

  const picked = new Set<string>();
  (Object.keys(QUOTA) as SceneEventKind[]).forEach((kind) => {
    sampleEvenly(
      all.filter((ev) => ev.kind === kind),
      QUOTA[kind]
    ).forEach((ev) => picked.add(ev.id));
  });

  const items = all.filter((ev) => picked.has(ev.id));
  return {
    key: Date.now() + Math.random(),
    items,
    hidden: all.length - items.length,
    dayFrom,
    dayTo,
  };
}

function getBatchTiming(count: number, days: number) {
  if (days === 0) {
    return { total: 1950, actorDur: 1650, maxDelay: 250 };
  }
  if (days === 1) {
    return { total: 2600, actorDur: 1900, maxDelay: 600 };
  }
  const total = 3100;
  const actorDur = 1950;
  const maxDelay = count > 1 ? 1050 : 0;
  return { total, actorDur, maxDelay };
}

/* ------------------------------------------------------------------ */
/*  Web Animations API трек: надёжная анимация в SVG без багов с var() */
/* ------------------------------------------------------------------ */

function AnimatedTrack({
  keyframes,
  duration,
  delay = 0,
  easing = 'ease-in-out',
  initialOpacity = 0,
  children,
}: {
  keyframes: Keyframe[];
  duration: number;
  delay?: number;
  easing?: string;
  initialOpacity?: number;
  children: ReactNode;
}) {
  const ref = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || keyframes.length === 0) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduceMotion || typeof el.animate !== 'function') {
      const last = keyframes[keyframes.length - 1];
      if (last.transform) el.style.transform = String(last.transform);
      if (last.opacity !== undefined) el.style.opacity = String(last.opacity);
      return;
    }

    const anim = el.animate(keyframes, {
      duration,
      delay,
      easing,
      fill: 'both',
    });

    return () => {
      anim.cancel();
    };
  }, [keyframes, duration, delay, easing]);

  return (
    <g ref={ref} style={{ opacity: initialOpacity }}>
      {children}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/*  SVG-сцена                                                          */
/* ------------------------------------------------------------------ */

const W = 960;
const H = 352;
const BUILDING_BOTTOM = 256;
const SIDEWALK_Y = 278;

const SHIRT_COLORS = ['#0284c7', '#e11d48', '#7c3aed', '#059669', '#ea580c', '#dc2626', '#0891b2'];
const PANTS_COLORS = ['#1e293b', '#334155', '#1e3a5f', '#312e81', '#27272a'];
const HAIR_COLORS = ['#1e293b', '#78350f', '#b45309', '#475569', '#92400e', '#0f172a'];
const SIGN_NAMES = ['ЦЕНТРАЛЬНЫЙ', 'СЕВЕРНЫЙ', 'ВОКЗАЛЬНЫЙ'];

const DISTANT_SILHOUETTE = [
  { x: 0, w: 96, h: 142 },
  { x: 92, w: 118, h: 186 },
  { x: 204, w: 102, h: 156 },
  { x: 300, w: 136, h: 204 },
  { x: 430, w: 110, h: 168 },
  { x: 534, w: 128, h: 196 },
  { x: 656, w: 104, h: 150 },
  { x: 754, w: 122, h: 190 },
  { x: 870, w: 90, h: 148 },
];

const SKYLINE = [
  { x: 6, w: 114, h: 118, spire: false },
  { x: 128, w: 126, h: 166, spire: true },
  { x: 262, w: 112, h: 104, spire: false },
  { x: 382, w: 134, h: 184, spire: true },
  { x: 524, w: 116, h: 136, spire: false },
  { x: 648, w: 112, h: 112, spire: false },
  { x: 768, w: 128, h: 172, spire: true },
  { x: 904, w: 50, h: 126, spire: false },
];

const BUILDING_TONES = ['#3b5278', '#46608a', '#354b6e', '#4c6794', '#3d557d'];

interface BuildingWindowSlot {
  wx: number;
  wy: number;
  lit: boolean;
  key: string;
}

function getBuildingWindows(
  b: (typeof SKYLINE)[number],
  index: number
): BuildingWindowSlot[] {
  const topY = BUILDING_BOTTOM - b.h;
  const winW = 6;
  const winH = 9;
  const gapX = 10;
  const gapY = 12;
  const padX = 10;
  const padTop = 14;
  const padBottom = 18;

  const cols = Math.max(1, Math.floor((b.w - padX * 2 + gapX) / (winW + gapX)));
  const gridW = cols * winW + (cols - 1) * gapX;
  const startX = b.x + (b.w - gridW) / 2;

  const rows = Math.max(1, Math.floor((b.h - padTop - padBottom + gapY) / (winH + gapY)));
  const startY = topY + padTop;

  const slots: BuildingWindowSlot[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit =
        (index * 7 + r * 13 + c * 5) % 5 === 0 ||
        (index + r * 3 + c * 7) % 11 === 0;
      slots.push({
        wx: startX + c * (winW + gapX),
        wy: startY + r * (winH + gapY),
        lit,
        key: `${index}_${r}_${c}`,
      });
    }
  }
  return slots;
}

const SKYLINE_WINDOWS = SKYLINE.map((b, i) => getBuildingWindows(b, i));

function centersFor(state: GameState): number[] {
  return state.stage === 'CHAIN' ? [175, 480, 785] : [480];
}

function propsLayoutFor(stage: GameState['stage']): { trees: number[]; lamps: number[] } {
  if (stage === 'CHAIN') {
    return { trees: [22, 938], lamps: [328, 632] };
  }
  if (stage === 'MINIMARKET') {
    return { trees: [68, 224, 736, 892], lamps: [146, 814] };
  }
  return { trees: [72, 248, 712, 888], lamps: [160, 800] };
}

function SkylineBuilding({
  b,
  index,
}: {
  b: (typeof SKYLINE)[number];
  index: number;
}) {
  const topY = BUILDING_BOTTOM - b.h;
  const wallFill = BUILDING_TONES[index % BUILDING_TONES.length];
  const windows = SKYLINE_WINDOWS[index];

  return (
    <g>
      {b.spire && (
        <>
          <rect
            x={b.x + b.w / 2 - 14}
            y={topY - 9}
            width="28"
            height="6"
            rx="1.5"
            fill="#2b3f63"
          />
          <line
            x1={b.x + b.w / 2}
            y1={topY - 9}
            x2={b.x + b.w / 2}
            y2={topY - 24}
            stroke="#334155"
            strokeWidth="2"
          />
          <circle cx={b.x + b.w / 2} cy={topY - 25} r="2" fill="#e11d48" />
        </>
      )}
      <rect
        x={b.x}
        y={topY}
        width={b.w}
        height={b.h}
        rx="2"
        fill={wallFill}
        stroke="#2a3d5e"
        strokeWidth="1"
      />
      <rect
        x={b.x - 2}
        y={topY - 4}
        width={b.w + 4}
        height="5"
        rx="1.5"
        fill="#5a76a3"
      />
      {windows.map((win) => (
        <rect
          key={win.key}
          x={win.wx}
          y={win.wy}
          width={6}
          height={9}
          rx="1"
          fill="#bae6fd"
          opacity="0.72"
        />
      ))}
    </g>
  );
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
  const bh = rows === 2 ? 4.5 : 5.5;
  const bw = Math.min(20, cw - 6);

  return (
    <g>
      {rows === 2 && (
        <line
          x1={x}
          x2={x + w}
          y1={y + rh - 1}
          y2={y + rh - 1}
          stroke="#33426b"
          strokeWidth="2"
        />
      )}
      {products.map((p, i) => {
        const r = Math.floor(i / cols);
        const c = i % cols;
        const inv = shop.inventory[p.id];
        const stock = inv?.stock ?? 0;
        const price = inv?.retailPrice ?? p.baseRetailPrice;
        const filled = Math.min(maxBoxes, Math.ceil(stock / 5));
        const st = styleOf(p.id);
        const cx = x + c * cw + cw / 2;
        const baseY = y + r * rh + rh - 9;
        return (
          <g key={p.id}>
            <text
              x={cx}
              y={y + r * rh + Math.min(13, rh * 0.36)}
              textAnchor="middle"
              fontSize={Math.min(13, cw * 0.56)}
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
                rx="1.2"
                fill={k < filled ? st.color : 'none'}
                stroke={k < filled ? 'none' : '#33426b'}
                strokeDasharray={k < filled ? undefined : '2 2'}
                opacity={k < filled ? 1 : 0.65}
              />
            ))}
            <rect
              x={cx - 12}
              y={y + r * rh + rh - 8}
              width="24"
              height="7.5"
              rx="1.5"
              fill={stock > 0 ? '#ffd23f' : '#33426b'}
            />
            <text
              x={cx}
              y={y + r * rh + rh - 2.2}
              textAnchor="middle"
              fontSize="5.6"
              fontWeight="700"
              fill={stock > 0 ? '#0b1020' : '#94a3b8'}
            >
              {price}₽
            </text>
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
  busy,
  onSelect,
}: {
  cx: number;
  index: number;
  state: GameState;
  shop: Shop;
  active: boolean;
  busy: boolean;
  onSelect: () => void;
}) {
  const products = state.catalog.filter((p) => isProductUnlocked(p, state.stage));
  const stage = state.stage;
  const totalStock = products.reduce(
    (sum, p) => sum + (shop.inventory[p.id]?.stock ?? 0),
    0
  );
  const hasEmpty = products.some((p) => (shop.inventory[p.id]?.stock ?? 0) === 0);

  const g =
    stage === 'KIOSK'
      ? { w: 232, top: 136 }
      : stage === 'MINIMARKET'
        ? { w: 368, top: 86 }
        : { w: 264, top: 102 };
  const left = cx - g.w / 2;
  const bottom = BUILDING_BOTTOM;

  const win =
    stage === 'KIOSK'
      ? { x: left + 16, y: g.top + 36, w: g.w - 32, h: 60 }
      : stage === 'MINIMARKET'
        ? { x: left + 16, y: g.top + 48, w: 232, h: 102 }
        : { x: left + 14, y: g.top + 42, w: 164, h: 90 };

  const signName =
    stage === 'KIOSK'
      ? 'ЛАРЁК'
      : stage === 'MINIMARKET'
        ? 'МИНИМАРКЕТ'
        : `№${index + 1} ${SIGN_NAMES[index] ?? ''}`;

  const statusText = totalStock === 0 ? 'ПУСТО' : hasEmpty ? 'ДЕФИЦИТ' : 'ОТКРЫТО';
  const statusBg =
    totalStock === 0 ? '#be123c' : hasEmpty ? '#b45309' : '#047857';

  const awningCols = 8;
  const stripeW = g.w / awningCols;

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
        opacity: active || state.shops.length === 1 ? 1 : 0.94,
      }}
    >
      {/* Рамка выбора точки в режиме сети */}
      {active && state.shops.length > 1 && (
        <rect
          x={left - 6}
          y={g.top - 6}
          width={g.w + 12}
          height={bottom - g.top + 10}
          rx="11"
          fill="none"
          stroke="#ffd23f"
          strokeWidth="2.4"
        />
      )}

      {/* Основной корпус здания */}
      <rect
        x={left}
        y={g.top}
        width={g.w}
        height={bottom - g.top}
        rx="7"
        fill="#1e293b"
        stroke={active ? '#ffd23f' : '#334155'}
        strokeWidth={active ? 2 : 1.5}
      />
      {/* Цоколь здания */}
      <rect
        x={left}
        y={bottom - 12}
        width={g.w}
        height="12"
        rx="2"
        fill="#0f172a"
      />

      {stage === 'KIOSK' ? (
        <>
          {/* Вывеска над ларьком */}
          <rect
            x={cx - 88}
            y={g.top - 28}
            width="176"
            height="21"
            rx="6"
            fill="#121a30"
            stroke="#334155"
            strokeWidth="1.2"
          />
          <text
            x={cx - 32}
            y={g.top - 13.5}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            fill="#ffd23f"
          >
            {signName}
          </text>
          <rect
            x={cx + 16}
            y={g.top - 24.5}
            width="64"
            height="14"
            rx="7"
            fill={statusBg}
          />
          <text
            x={cx + 48}
            y={g.top - 15}
            textAnchor="middle"
            fontSize="8"
            fontWeight="700"
            fill="#fff"
          >
            {statusText}
          </text>

          {/* Карниз крыши */}
          <rect
            x={left - 5}
            y={g.top - 5}
            width={g.w + 10}
            height="7"
            rx="3"
            fill="#334155"
          />

          {/* Полосатый козырёк с волнистым краем */}
          {Array.from({ length: awningCols }).map((_, i) => {
            const sx = left + i * stripeW;
            const fill = i % 2 === 0 ? '#ffd23f' : '#ffffff';
            return (
              <g key={i}>
                <rect x={sx} y={g.top + 2} width={stripeW} height={21} fill={fill} />
                <circle cx={sx + stripeW / 2} cy={g.top + 23} r={stripeW / 2} fill={fill} />
              </g>
            );
          })}
          <rect x={left} y={g.top + 26} width={g.w} height="4" fill="#0b1020" opacity="0.2" />

          {/* Подоконник-прилавок */}
          <rect
            x={left + 10}
            y={g.top + 97}
            width={g.w - 20}
            height={11}
            rx="3"
            fill="#334155"
          />
          <line
            x1={left + 12}
            y1={g.top + 98}
            x2={left + g.w - 12}
            y2={g.top + 98}
            stroke="#64748b"
            strokeWidth="1"
          />
        </>
      ) : (
        <>
          {/* Карниз крыши */}
          <rect
            x={left - 4}
            y={g.top - 4}
            width={g.w + 8}
            height="6"
            rx="2"
            fill="#334155"
          />
          {/* Световая вывеска минимаркета / филиала */}
          <rect
            x={left}
            y={g.top}
            width={g.w}
            height={stage === 'MINIMARKET' ? 34 : 30}
            rx="6"
            fill="#ffd23f"
          />
          <text
            x={cx - (stage === 'MINIMARKET' ? 32 : 26)}
            y={g.top + (stage === 'MINIMARKET' ? 22 : 19)}
            textAnchor="middle"
            fontSize={stage === 'MINIMARKET' ? 14 : 11}
            fontWeight="700"
            fill="#0b1020"
          >
            {signName}
          </text>
          <rect
            x={left + g.w - 68}
            y={g.top + (stage === 'MINIMARKET' ? 9 : 7)}
            width="60"
            height="16"
            rx="8"
            fill={statusBg}
          />
          <text
            x={left + g.w - 38}
            y={g.top + (stage === 'MINIMARKET' ? 20 : 18)}
            textAnchor="middle"
            fontSize="8"
            fontWeight="700"
            fill="#fff"
          >
            {statusText}
          </text>

          {/* Входная дверь и кассовая стойка */}
          <rect
            x={stage === 'MINIMARKET' ? left + g.w - 98 : left + g.w - 74}
            y={g.top + (stage === 'MINIMARKET' ? 48 : 42)}
            width={stage === 'MINIMARKET' ? 74 : 54}
            height={bottom - g.top - (stage === 'MINIMARKET' ? 48 : 42)}
            rx="4"
            fill="#243359"
            stroke="#43578c"
          />
          <rect
            className={busy ? 'door-active' : undefined}
            x={stage === 'MINIMARKET' ? left + g.w - 92 : left + g.w - 69}
            y={g.top + (stage === 'MINIMARKET' ? 54 : 48)}
            width={stage === 'MINIMARKET' ? 62 : 44}
            height={bottom - g.top - (stage === 'MINIMARKET' ? 60 : 54)}
            rx="2"
            fill="#ffd23f"
            opacity="0.3"
          />
          {/* Продавец за кассой внутри двери */}
          <g
            transform={`translate(${
              stage === 'MINIMARKET' ? left + g.w - 61 : left + g.w - 47
            },${g.top + (stage === 'MINIMARKET' ? 90 : 82)})`}
          >
            <circle cx="0" cy="-10" r="5" fill="#e6b892" />
            <rect x="-6" y="-4" width="12" height="14" rx="4" fill="#2563eb" />
          </g>
          {/* Вазон с растением у входа */}
          <g transform={`translate(${left + g.w - 13},${bottom})`}>
            <polygon points="-6,0 -4.5,-10 4.5,-10 6,0" fill="#9a3412" />
            <circle cx="0" cy="-15" r="6.5" fill="#15803d" />
            <circle cx="-3.5" cy="-13" r="4.5" fill="#22c55e" />
          </g>
        </>
      )}

      {/* Панорамная витрина */}
      <rect
        x={win.x}
        y={win.y}
        width={win.w}
        height={win.h}
        rx="4"
        fill="#0c1326"
        stroke={busy ? '#ffd23f' : '#38bdf8'}
        strokeWidth={busy ? 1.8 : 1.2}
        strokeOpacity={busy ? '0.95' : '0.6'}
      />
      <Shelves
        x={win.x + 5}
        y={win.y + 5}
        w={win.w - 10}
        h={win.h - 8}
        products={products}
        shop={shop}
      />
    </g>
  );
}

/** Полностью непрозрачный детализированный персонаж (~54 px высотой) */
function PersonSprite({
  shirt,
  pants,
  hair,
  bagColor,
  isOwner,
  scale = 1,
}: {
  shirt: string;
  pants: string;
  hair: string;
  bagColor?: string;
  isOwner?: boolean;
  scale?: number;
}) {
  return (
    <g transform={`scale(${scale})`}>
      <g className="bob">
        <ellipse cx="0" cy="2" rx="11" ry="2.6" fill="#0f172a" opacity="0.32" />

        {/* Левая нога */}
        <g transform="translate(-3.5,-16)">
          <g className="limb-a">
            <rect x="-2.4" y="0" width="4.8" height="15" rx="2.4" fill={pants} />
            <ellipse cx="0.6" cy="15.5" rx="3.4" ry="2" fill="#0b1020" />
          </g>
        </g>

        {/* Правая нога */}
        <g transform="translate(3.5,-16)">
          <g className="limb-b">
            <rect x="-2.4" y="0" width="4.8" height="15" rx="2.4" fill={pants} />
            <ellipse cx="0.6" cy="15.5" rx="3.4" ry="2" fill="#0b1020" />
          </g>
        </g>

        {/* Задняя рука */}
        <g transform="translate(-8,-35)">
          <g className="limb-b">
            <rect x="-2" y="0" width="4" height="13" rx="2" fill={shirt} />
            <circle cx="0" cy="13.5" r="2" fill="#f1c9a5" />
          </g>
        </g>

        {/* Туловище */}
        <rect x="-7.5" y="-38" width="15" height="23" rx="6" fill={shirt} />
        {isOwner && <polygon points="-2,-38 2,-38 0,-25" fill="#ffd23f" />}

        {/* Передняя рука + пакет покупок */}
        <g transform="translate(8,-35)">
          <g className="limb-a">
            <rect x="-2" y="0" width="4" height="13" rx="2" fill={shirt} />
            <circle cx="0" cy="13.5" r="2" fill="#f1c9a5" />
            {bagColor && (
              <g transform="translate(0,14)">
                <path
                  d="M-4,0 C-4,-4.5 4,-4.5 4,0"
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
                <rect
                  x="-6.5"
                  y="0"
                  width="13"
                  height="13"
                  rx="2.2"
                  fill={bagColor}
                  stroke="#0b1020"
                  strokeWidth="0.8"
                />
              </g>
            )}
          </g>
        </g>

        {/* Голова и причёска */}
        <circle cx="0" cy="-46.5" r="8" fill="#f1c9a5" />
        <path
          d="M-8,-48 C-8,-56 8,-56 8,-48 C4,-51 -4,-51 -8,-48 Z"
          fill={hair}
        />
        <circle cx="-2.5" cy="-46.5" r="1" fill="#0f172a" />
        <circle cx="2.5" cy="-46.5" r="1" fill="#0f172a" />
      </g>
    </g>
  );
}

function TruckSprite({
  color,
  badge,
  facingLeft = false,
}: {
  color: string;
  badge: string;
  facingLeft?: boolean;
}) {
  return (
    <g transform={facingLeft ? 'scale(-1, 1)' : undefined}>
      <ellipse cx="-26" cy="3" rx="52" ry="3.2" fill="#0f172a" opacity="0.42" />
      <rect x="-80" y="-42" width="66" height="36" rx="5" fill={color} />
      <rect x="-75" y="-37" width="56" height="26" rx="3" fill="#0b1020" opacity="0.16" />
      <path d="M-14,-33 L5,-33 L15,-21 L15,-6 L-14,-6 Z" fill="#f8fafc" />
      <path d="M-9,-29 L3,-29 L10,-20 L-9,-20 Z" fill="#1e293b" />
      <rect x="13" y="-14" width="3.5" height="5" rx="1" fill="#e2e8f0" />
      <text
        x="-47"
        y="-18"
        textAnchor="middle"
        fontSize="16"
        transform={facingLeft ? 'scale(-1, 1) translate(94, 0)' : undefined}
      >
        {badge}
      </text>
      <circle cx="-60" cy="-4" r="7.5" fill="#0b1020" stroke="#94a3b8" strokeWidth="2.2" />
      <circle cx="-60" cy="-4" r="2.5" fill="#cbd5e1" />
      <circle cx="0" cy="-4" r="7.5" fill="#0b1020" stroke="#94a3b8" strokeWidth="2.2" />
      <circle cx="0" cy="-4" r="2.5" fill="#cbd5e1" />
    </g>
  );
}

function EventBadge({
  text,
  tone,
}: {
  text: string;
  tone: 'good' | 'bad' | 'auto' | 'neutral' | 'transfer' | 'owner';
}) {
  const w = Math.max(54, text.length * 7.2 + 22);
  const fill =
    tone === 'good'
      ? '#ffd23f'
      : tone === 'bad'
        ? '#fb7185'
        : tone === 'auto'
          ? '#a78bfa'
          : tone === 'transfer'
            ? '#22d3ee'
            : tone === 'owner'
              ? '#c084fc'
              : '#f8fafc';
  return (
    <g>
      <rect x={-w / 2} y={-13} width={w} height={24} rx={12} fill={fill} stroke="#0b1020" strokeWidth="1.2" />
      <text textAnchor="middle" y={3.5} fontSize="11" fontWeight="700" fill="#0b1020">
        {text}
      </text>
    </g>
  );
}

/* ------------------------------------------------------------------ */
/*  Отдельные анимированные актёры через Web Animations API            */
/* ------------------------------------------------------------------ */

function CustomerActor({
  event,
  index,
  doorX,
  duration,
  delay,
}: {
  event: SceneEvent;
  index: number;
  doorX: number;
  duration: number;
  delay: number;
}) {
  const isSale = event.kind === 'sale';
  const fromLeft = index % 2 === 0;
  const startX = fromLeft ? -45 : W + 45;
  const stopX = doorX + ((index % 3) - 1) * 24;
  const endX = isSale ? (fromLeft ? W + 45 : -45) : startX;

  const approachDir = fromLeft ? 1 : -1;
  const departDir = isSale ? approachDir : -approachDir;

  const walkKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${startX}px, ${SIDEWALK_Y}px)`, opacity: 0, offset: 0 },
      { transform: `translate(${startX}px, ${SIDEWALK_Y}px)`, opacity: 1, offset: 0.06 },
      { transform: `translate(${stopX}px, ${SIDEWALK_Y}px)`, opacity: 1, offset: 0.42 },
      { transform: `translate(${stopX}px, ${SIDEWALK_Y}px)`, opacity: 1, offset: 0.62 },
      { transform: `translate(${endX}px, ${SIDEWALK_Y}px)`, opacity: 1, offset: 0.94 },
      { transform: `translate(${endX}px, ${SIDEWALK_Y}px)`, opacity: 0, offset: 1 },
    ],
    [startX, stopX, endX]
  );

  const facingKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `scaleX(${approachDir})`, offset: 0 },
      { transform: `scaleX(${departDir})`, offset: 0.56 },
      { transform: `scaleX(${departDir})`, offset: 1 },
    ],
    [approachDir, departDir]
  );

  const badgeKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${stopX}px, ${SIDEWALK_Y - 62}px) scale(0.7)`, opacity: 0, offset: 0 },
      { transform: `translate(${stopX}px, ${SIDEWALK_Y - 62}px) scale(0.7)`, opacity: 0, offset: 0.36 },
      { transform: `translate(${stopX}px, ${SIDEWALK_Y - 72}px) scale(1)`, opacity: 1, offset: 0.46 },
      { transform: `translate(${stopX}px, ${SIDEWALK_Y - 78}px) scale(1)`, opacity: 1, offset: 0.84 },
      { transform: `translate(${stopX}px, ${SIDEWALK_Y - 86}px) scale(0.95)`, opacity: 0, offset: 1 },
    ],
    [stopX]
  );

  const sprite = (
    <PersonSprite
      shirt={SHIRT_COLORS[index % SHIRT_COLORS.length]}
      pants={PANTS_COLORS[index % PANTS_COLORS.length]}
      hair={HAIR_COLORS[index % HAIR_COLORS.length]}
      bagColor={isSale ? '#ffd23f' : undefined}
    />
  );

  return (
    <g>
      <AnimatedTrack keyframes={walkKeyframes} duration={duration} delay={delay}>
        {approachDir === departDir ? (
          <g transform={approachDir === -1 ? 'scale(-1, 1)' : undefined}>{sprite}</g>
        ) : (
          <AnimatedTrack
            keyframes={facingKeyframes}
            duration={duration}
            delay={delay}
            easing="steps(1, end)"
            initialOpacity={1}
          >
            {sprite}
          </AnimatedTrack>
        )}
      </AnimatedTrack>
      <AnimatedTrack keyframes={badgeKeyframes} duration={duration} delay={delay} easing="ease-out">
        <EventBadge text={event.label} tone={isSale ? 'good' : 'bad'} />
      </AnimatedTrack>
    </g>
  );
}

function DeliveryActor({
  event,
  doorX,
  duration,
  delay,
}: {
  event: SceneEvent;
  doorX: number;
  duration: number;
  delay: number;
}) {
  const stopX = doorX + 58;
  const boxColor = event.productId ? styleOf(event.productId).color : '#ffd23f';

  const truckKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(-120px, 340px)`, opacity: 0, offset: 0 },
      { transform: `translate(-120px, 340px)`, opacity: 1, offset: 0.06 },
      { transform: `translate(${stopX}px, 340px)`, opacity: 1, offset: 0.36 },
      { transform: `translate(${stopX}px, 340px)`, opacity: 1, offset: 0.7 },
      { transform: `translate(${W + 130}px, 340px)`, opacity: 1, offset: 0.94 },
      { transform: `translate(${W + 130}px, 340px)`, opacity: 0, offset: 1 },
    ],
    [stopX]
  );

  const crateKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${doorX + 26}px, 254px) scale(0.5)`, opacity: 0, offset: 0 },
      { transform: `translate(${doorX + 26}px, 254px) scale(0.5)`, opacity: 0, offset: 0.38 },
      { transform: `translate(${doorX + 26}px, 268px) scale(1)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${doorX + 26}px, 268px) scale(1)`, opacity: 1, offset: 0.85 },
      { transform: `translate(${doorX + 26}px, 268px) scale(0.9)`, opacity: 0, offset: 1 },
    ],
    [doorX]
  );

  const badgeKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${doorX}px, 232px) scale(0.8)`, opacity: 0, offset: 0 },
      { transform: `translate(${doorX}px, 232px) scale(0.8)`, opacity: 0, offset: 0.36 },
      { transform: `translate(${doorX}px, 222px) scale(1)`, opacity: 1, offset: 0.48 },
      { transform: `translate(${doorX}px, 214px) scale(1)`, opacity: 1, offset: 0.86 },
      { transform: `translate(${doorX}px, 206px) scale(0.95)`, opacity: 0, offset: 1 },
    ],
    [doorX]
  );

  return (
    <g>
      <AnimatedTrack keyframes={truckKeyframes} duration={duration} delay={delay}>
        <TruckSprite
          color={event.kind === 'auto' ? '#8b5cf6' : '#0284c7'}
          badge={event.kind === 'auto' ? '🤖' : '📦'}
        />
      </AnimatedTrack>
      <AnimatedTrack keyframes={crateKeyframes} duration={duration} delay={delay} easing="ease-out">
        <g>
          <rect x="-11" y="-11" width="22" height="18" rx="3" fill={boxColor} stroke="#0b1020" strokeWidth="1.5" />
          <line x1="-11" y1="-2" x2="11" y2="-2" stroke="#0b1020" strokeWidth="1.5" />
        </g>
      </AnimatedTrack>
      <AnimatedTrack keyframes={badgeKeyframes} duration={duration} delay={delay} easing="ease-out">
        <EventBadge text={event.label} tone={event.kind === 'auto' ? 'auto' : 'good'} />
      </AnimatedTrack>
    </g>
  );
}

function TransferActor({
  event,
  fromX,
  toX,
  duration,
  delay,
}: {
  event: SceneEvent;
  fromX: number;
  toX: number;
  duration: number;
  delay: number;
}) {
  const midX = Math.round((fromX + toX) / 2);
  const facingLeft = toX < fromX;

  const truckKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${fromX}px, 340px)`, opacity: 0, offset: 0 },
      { transform: `translate(${fromX}px, 340px)`, opacity: 1, offset: 0.1 },
      { transform: `translate(${toX}px, 340px)`, opacity: 1, offset: 0.9 },
      { transform: `translate(${toX}px, 340px)`, opacity: 0, offset: 1 },
    ],
    [fromX, toX]
  );

  const badgeKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${midX}px, 286px) scale(0.8)`, opacity: 0, offset: 0 },
      { transform: `translate(${midX}px, 276px) scale(1)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${midX}px, 268px) scale(1)`, opacity: 1, offset: 0.85 },
      { transform: `translate(${midX}px, 260px) scale(0.95)`, opacity: 0, offset: 1 },
    ],
    [midX]
  );

  return (
    <g>
      <AnimatedTrack keyframes={truckKeyframes} duration={duration} delay={delay}>
        <TruckSprite color="#0891b2" badge="⇄" facingLeft={facingLeft} />
      </AnimatedTrack>
      <AnimatedTrack keyframes={badgeKeyframes} duration={duration} delay={delay} easing="ease-out">
        <EventBadge text={event.label} tone="transfer" />
      </AnimatedTrack>
    </g>
  );
}

function OwnerActor({
  event,
  doorX,
  duration,
  delay,
}: {
  event: SceneEvent;
  doorX: number;
  duration: number;
  delay: number;
}) {
  const isDraw = event.kind === 'owner_draw';
  const startX = isDraw ? doorX : -45;
  const endX = isDraw ? -45 : doorX;

  const walkKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${startX}px, ${SIDEWALK_Y}px)`, opacity: 0, offset: 0 },
      { transform: `translate(${startX}px, ${SIDEWALK_Y}px)`, opacity: 1, offset: 0.1 },
      { transform: `translate(${endX}px, ${SIDEWALK_Y}px)`, opacity: 1, offset: 0.9 },
      { transform: `translate(${endX}px, ${SIDEWALK_Y}px)`, opacity: 0, offset: 1 },
    ],
    [startX, endX]
  );

  const badgeKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${doorX}px, ${SIDEWALK_Y - 68}px) scale(0.8)`, opacity: 0, offset: 0 },
      { transform: `translate(${doorX}px, ${SIDEWALK_Y - 76}px) scale(1)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${doorX}px, ${SIDEWALK_Y - 84}px) scale(1)`, opacity: 1, offset: 0.85 },
      { transform: `translate(${doorX}px, ${SIDEWALK_Y - 92}px) scale(0.95)`, opacity: 0, offset: 1 },
    ],
    [doorX]
  );

  return (
    <g>
      <AnimatedTrack keyframes={walkKeyframes} duration={duration} delay={delay}>
        <g transform={isDraw ? 'scale(-1, 1)' : undefined}>
          <PersonSprite
            shirt="#7c3aed"
            pants="#0f172a"
            hair="#1e293b"
            bagColor="#c084fc"
            isOwner
          />
        </g>
      </AnimatedTrack>
      <AnimatedTrack keyframes={badgeKeyframes} duration={duration} delay={delay} easing="ease-out">
        <EventBadge text={event.label} tone="owner" />
      </AnimatedTrack>
    </g>
  );
}

function FloatingBanner({
  x,
  y,
  text,
  tone,
  duration,
  delay,
}: {
  x: number;
  y: number;
  text: string;
  tone: 'good' | 'bad' | 'neutral';
  duration: number;
  delay: number;
}) {
  const keyframes = useMemo<Keyframe[]>(
    () => [
      { transform: `translate(${x}px, ${y + 8}px) scale(0.85)`, opacity: 0, offset: 0 },
      { transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1, offset: 0.2 },
      { transform: `translate(${x}px, ${y - 8}px) scale(1)`, opacity: 1, offset: 0.85 },
      { transform: `translate(${x}px, ${y - 16}px) scale(0.95)`, opacity: 0, offset: 1 },
    ],
    [x, y]
  );

  return (
    <AnimatedTrack keyframes={keyframes} duration={duration} delay={delay} easing="ease-out">
      <EventBadge text={text} tone={tone} />
    </AnimatedTrack>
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
  const propsLayout = propsLayoutFor(state.stage);
  const days = batch ? batch.dayTo - batch.dayFrom : 0;
  const itemCount = batch?.items.length ?? 0;
  const { total, actorDur, maxDelay } = getBatchTiming(itemCount, days);
  const isDayCycle = playing && days >= 1;

  const busyShopIds = useMemo(() => {
    if (!playing || !batch) return new Set<string>();
    const ids = new Set<string>();
    for (const ev of batch.items) {
      ids.add(ev.shopId);
      if (ev.toShopId) ids.add(ev.toShopId);
    }
    return ids;
  }, [playing, batch]);

  const sunsetSkyKeyframes = useMemo<Keyframe[]>(
    () => [
      { opacity: 0, offset: 0 },
      { opacity: 0, offset: 0.22 },
      { opacity: 0.88, offset: 0.36 },
      { opacity: 0.15, offset: 0.48 },
      { opacity: 0.15, offset: 0.72 },
      { opacity: 0.82, offset: 0.84 },
      { opacity: 0, offset: 1 },
    ],
    []
  );

  const nightSkyKeyframes = useMemo<Keyframe[]>(
    () => [
      { opacity: 0, offset: 0 },
      { opacity: 0, offset: 0.3 },
      { opacity: 1, offset: 0.46 },
      { opacity: 1, offset: 0.74 },
      { opacity: 0, offset: 0.9 },
      { opacity: 0, offset: 1 },
    ],
    []
  );

  const daySunKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: 'translate(868px, 54px)', opacity: 1, offset: 0 },
      { transform: 'translate(868px, 68px)', opacity: 1, offset: 0.22 },
      { transform: 'translate(868px, 196px)', opacity: 0.3, offset: 0.38 },
      { transform: 'translate(868px, 236px)', opacity: 0, offset: 0.45 },
      { transform: 'translate(868px, 236px)', opacity: 0, offset: 0.78 },
      { transform: 'translate(868px, 186px)', opacity: 0.35, offset: 0.86 },
      { transform: 'translate(868px, 54px)', opacity: 1, offset: 1 },
    ],
    []
  );

  const nightMoonKeyframes = useMemo<Keyframe[]>(
    () => [
      { transform: 'translate(868px, 210px)', opacity: 0, offset: 0 },
      { transform: 'translate(868px, 190px)', opacity: 0, offset: 0.34 },
      { transform: 'translate(868px, 54px)', opacity: 1, offset: 0.48 },
      { transform: 'translate(868px, 54px)', opacity: 1, offset: 0.74 },
      { transform: 'translate(868px, 195px)', opacity: 0, offset: 0.88 },
      { transform: 'translate(868px, 210px)', opacity: 0, offset: 1 },
    ],
    []
  );

  const nightLightsKeyframes = useMemo<Keyframe[]>(
    () => [
      { opacity: 0, offset: 0 },
      { opacity: 0, offset: 0.32 },
      { opacity: 1, offset: 0.46 },
      { opacity: 1, offset: 0.74 },
      { opacity: 0, offset: 0.88 },
      { opacity: 0, offset: 1 },
    ],
    []
  );

  const nightShadeKeyframes = useMemo<Keyframe[]>(
    () => [
      { opacity: 0, offset: 0 },
      { opacity: 0, offset: 0.3 },
      { opacity: 0.46, offset: 0.46 },
      { opacity: 0.46, offset: 0.74 },
      { opacity: 0, offset: 0.9 },
      { opacity: 0, offset: 1 },
    ],
    []
  );

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="scene-svg block h-auto w-full select-none"
      role="img"
      aria-label={`Сцена: ${STAGE_CONFIG[state.stage].title}`}
    >
      <defs>
        <linearGradient id="skyDay" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2563eb" />
          <stop offset="0.55" stopColor="#60a5fa" />
          <stop offset="1" stopColor="#bae6fd" />
        </linearGradient>
        <linearGradient id="skySunset" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e1b4b" />
          <stop offset="0.52" stopColor="#be185d" />
          <stop offset="1" stopColor="#fb923c" />
        </linearGradient>
        <linearGradient id="skyNight" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#070b1a" />
          <stop offset="0.58" stopColor="#101d42" />
          <stop offset="1" stopColor="#1e3469" />
        </linearGradient>
        <linearGradient id="roadDay" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#334155" />
          <stop offset="1" stopColor="#1e293b" />
        </linearGradient>
        <radialGradient id="daySunGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fef9c3" stopOpacity="0.9" />
          <stop offset="45%" stopColor="#fde047" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#fde047" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="moonGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#e2e8f0" stopOpacity="0.4" />
          <stop offset="55%" stopColor="#94a3b8" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#94a3b8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lampGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffd23f" stopOpacity="0.42" />
          <stop offset="55%" stopColor="#ffd23f" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#ffd23f" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Дневное небо по умолчанию */}
      <rect width={W} height={H} fill="url(#skyDay)" />

      {/* Закат и ночь появляются только во время проживания дней */}
      {isDayCycle && (
        <>
          <AnimatedTrack keyframes={sunsetSkyKeyframes} duration={total}>
            <rect width={W} height={H} fill="url(#skySunset)" />
          </AnimatedTrack>
          <AnimatedTrack keyframes={nightSkyKeyframes} duration={total}>
            <rect width={W} height={H} fill="url(#skyNight)" />
          </AnimatedTrack>
        </>
      )}

      {/* Звёзды (только ночью) */}
      {isDayCycle && (
        <AnimatedTrack keyframes={nightLightsKeyframes} duration={total}>
          <g>
            {[
              [95, 26],
              [210, 42],
              [340, 22],
              [520, 34],
              [670, 24],
              [760, 46],
              [430, 48],
              [155, 62],
            ].map(([sx, sy]) => (
              <circle key={`star_${sx}`} cx={sx} cy={sy} r="1.5" fill="#fff" opacity="0.85" />
            ))}
          </g>
        </AnimatedTrack>
      )}

      {/* Солнце днём */}
      {isDayCycle ? (
        <AnimatedTrack keyframes={daySunKeyframes} duration={total} initialOpacity={1}>
          <g>
            <circle className="sun-halo" r="46" fill="url(#daySunGlow)" />
            <circle r="17" fill="#fde047" />
          </g>
        </AnimatedTrack>
      ) : (
        <g transform="translate(868,54)">
          <circle className="sun-halo" r="46" fill="url(#daySunGlow)" />
          <circle r="17" fill="#fde047" />
        </g>
      )}

      {/* Серебристый полумесяц (только ночью) */}
      {isDayCycle && (
        <AnimatedTrack keyframes={nightMoonKeyframes} duration={total}>
          <g>
            <circle r="38" fill="url(#moonGlow)" />
            <path
              d="M 0,-14 A 14,14 0 0,0 0,14 A 8,14 0 0,1 0,-14 Z"
              fill="#f8fafc"
              transform="rotate(-24)"
            />
          </g>
        </AnimatedTrack>
      )}

      {/* Дневные белые облака */}
      <g className="cloud-slow" opacity="0.82">
        <g transform="translate(0,52)">
          <circle cx="0" cy="0" r="18" fill="#ffffff" />
          <circle cx="20" cy="-5" r="22" fill="#ffffff" />
          <circle cx="42" cy="2" r="16" fill="#ffffff" />
        </g>
      </g>
      <g className="cloud-mid" opacity="0.68">
        <g transform="translate(0,86)">
          <circle cx="0" cy="0" r="14" fill="#ffffff" />
          <circle cx="17" cy="-3" r="18" fill="#ffffff" />
          <circle cx="35" cy="2" r="13" fill="#ffffff" />
        </g>
      </g>

      {/* Дальний силуэт города (дневная воздушная перспектива) */}
      {DISTANT_SILHOUETTE.map((d, i) => (
        <rect
          key={`dist_${i}`}
          x={d.x}
          y={BUILDING_BOTTOM - d.h}
          width={d.w}
          height={d.h}
          fill="#688bb8"
        />
      ))}

      {/* Основной городской горизонт */}
      {SKYLINE.map((b, i) => (
        <SkylineBuilding key={`sky_${i}`} b={b} index={i} />
      ))}

      {/* Деревья и дневные уличные фонари */}
      {propsLayout.trees.map((tx) => (
        <g key={`tree_${tx}`} transform={`translate(${tx},${BUILDING_BOTTOM})`}>
          <ellipse cx="0" cy="1" rx="14" ry="2.5" fill="#0f172a" opacity="0.25" />
          <rect x="-2.8" y="-28" width="5.6" height="28" rx="1.5" fill="#6b4423" />
          <circle cx="0" cy="-40" r="17" fill="#16a34a" />
          <circle cx="-9" cy="-33" r="12" fill="#22c55e" />
          <circle cx="9" cy="-34" r="12" fill="#15803d" />
        </g>
      ))}
      {propsLayout.lamps.map((lx) => (
        <g key={`lamp_${lx}`} transform={`translate(${lx},${BUILDING_BOTTOM})`}>
          <rect x="-3.5" y="-5" width="7" height="5" rx="1" fill="#334155" />
          <rect x="-1.6" y="-56" width="3.2" height="52" fill="#475569" />
          <path d="M-5.5,-56 L5.5,-56 L3.5,-61 L-3.5,-61 Z" fill="#1e293b" />
          <circle cx="0" cy="-55" r="3.6" fill="#e2e8f0" />
        </g>
      ))}

      {/* Тротуар с плиткой и бордюром */}
      <rect x="0" y={BUILDING_BOTTOM} width={W} height="28" fill="#8fa0b5" />
      <line x1="0" y1={BUILDING_BOTTOM} x2={W} y2={BUILDING_BOTTOM} stroke="#64748b" strokeWidth="1.5" />
      {Array.from({ length: 24 }).map((_, i) => (
        <line
          key={`tile_${i}`}
          x1={i * 40}
          y1={BUILDING_BOTTOM}
          x2={i * 40 - 10}
          y2={BUILDING_BOTTOM + 28}
          stroke="#78889e"
          strokeWidth="1"
        />
      ))}

      {/* Дорога и разметка */}
      <rect x="0" y={BUILDING_BOTTOM + 28} width={W} height={H - (BUILDING_BOTTOM + 28)} fill="url(#roadDay)" />
      <line x1="0" y1={BUILDING_BOTTOM + 28} x2={W} y2={BUILDING_BOTTOM + 28} stroke="#cbd5e1" strokeWidth="2.5" />
      <line
        x1="0"
        y1="318"
        x2={W}
        y2="318"
        stroke="#94a3b8"
        strokeOpacity="0.65"
        strokeWidth="2.5"
        strokeDasharray="28 20"
      />

      {/* Ночное затемнение фоновой архитектуры + включение окон и фонарей */}
      {isDayCycle && (
        <>
          <AnimatedTrack keyframes={nightShadeKeyframes} duration={total}>
            <rect width={W} height={H} fill="#070b1a" pointerEvents="none" />
          </AnimatedTrack>
          <AnimatedTrack keyframes={nightLightsKeyframes} duration={total}>
            <g pointerEvents="none">
              {SKYLINE_WINDOWS.map((wins) =>
                wins
                  .filter((w) => w.lit)
                  .map((win) => (
                    <rect
                      key={`n_${win.key}`}
                      x={win.wx}
                      y={win.wy}
                      width={6}
                      height={9}
                      rx="1"
                      fill="#ffd23f"
                    />
                  ))
              )}
              {propsLayout.lamps.map((lx) => (
                <g key={`nlamp_${lx}`} transform={`translate(${lx},${BUILDING_BOTTOM})`}>
                  <circle cx="0" cy="-56" r="28" fill="url(#lampGlow)" />
                  <circle cx="0" cy="-55" r="3.8" fill="#ffd23f" />
                </g>
              ))}
            </g>
          </AnimatedTrack>
        </>
      )}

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
              busy={busyShopIds.has(shop.id)}
              onSelect={() => onSelectShop(shop.id)}
            />
          );
        }
        return (
          <g key={`lot_${i}`} opacity="0.92">
            <rect
              x={cx - 118}
              y={152}
              width="236"
              height="104"
              rx="8"
              fill="#0b1020"
              fillOpacity="0.55"
              stroke="#ffd23f"
              strokeWidth="1.5"
              strokeDasharray="6 6"
            />
            <text x={cx} y={198} textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffd23f">
              СВОБОДНЫЙ УЧАСТОК
            </text>
            <text x={cx} y={218} textAnchor="middle" fontSize="11" fill="#f8fafc">
              Открыть филиал · {rub(NEW_BRANCH_COST)}
            </text>
          </g>
        );
      })}

      {/* Фоновые автомобили на дороге */}
      <g className="road-car-right">
        <g transform="translate(0,307)">
          <ellipse cx="29" cy="1" rx="28" ry="2.8" fill="#070b17" opacity="0.45" />
          <path d="M2,-5 L6,-14 L18,-15 L25,-22 L43,-22 L50,-14 L57,-12 L58,-5 Z" fill="#e11d48" />
          <path d="M21,-14 L26,-20 L41,-20 L46,-14 Z" fill="#bae6fd" />
          <rect x="54" y="-10" width="4" height="3.5" rx="1" fill="#f8fafc" />
          <rect x="2" y="-10" width="3" height="3.5" rx="1" fill="#fda4af" />
          <circle cx="14" cy="-3" r="5" fill="#0b1020" stroke="#94a3b8" strokeWidth="1.6" />
          <circle cx="14" cy="-3" r="1.8" fill="#cbd5e1" />
          <circle cx="45" cy="-3" r="5" fill="#0b1020" stroke="#94a3b8" strokeWidth="1.6" />
          <circle cx="45" cy="-3" r="1.8" fill="#cbd5e1" />
        </g>
      </g>
      <g className="road-car-left">
        <g transform="translate(0,340)">
          <ellipse cx="30" cy="1" rx="29" ry="2.8" fill="#070b17" opacity="0.45" />
          <path d="M2,-5 L3,-12 L10,-14 L17,-22 L36,-22 L43,-15 L55,-14 L59,-5 Z" fill="#0284c7" />
          <path d="M14,-14 L19,-20 L35,-20 L40,-14 Z" fill="#bae6fd" />
          <rect x="2" y="-10" width="4" height="3.5" rx="1" fill="#f8fafc" />
          <rect x="56" y="-10" width="3" height="3.5" rx="1" fill="#fb7185" />
          <circle cx="15" cy="-3" r="5" fill="#0b1020" stroke="#94a3b8" strokeWidth="1.6" />
          <circle cx="15" cy="-3" r="1.8" fill="#cbd5e1" />
          <circle cx="46" cy="-3" r="5" fill="#0b1020" stroke="#94a3b8" strokeWidth="1.6" />
          <circle cx="46" cy="-3" r="1.8" fill="#cbd5e1" />
        </g>
      </g>

      {/* Постоянные непрозрачные прохожие на переднем плане тротуара */}
      <g className="ambient-walk-r">
        <g transform={`translate(0,${SIDEWALK_Y})`}>
          <PersonSprite shirt="#0284c7" pants="#1e293b" hair="#0f172a" scale={0.94} />
        </g>
      </g>
      <g className="ambient-walk-l">
        <g transform={`translate(0,${SIDEWALK_Y}) scale(-1, 1)`}>
          <PersonSprite shirt="#ea580c" pants="#1e3a5f" hair="#78350f" scale={0.92} />
        </g>
      </g>

      {/* Активные события текущего действия или прожитых дней */}
      {playing &&
        batch?.items.map((ev, i) => {
          const shopIdx = Math.max(0, state.shops.findIndex((s) => s.id === ev.shopId));
          const doorX = centers[Math.min(shopIdx, centers.length - 1)];
          const delay =
            itemCount > 1 ? Math.round((i / (itemCount - 1)) * maxDelay) : 0;
          const key = `${batch.key}_${ev.id}`;

          if (ev.kind === 'sale' || ev.kind === 'missed') {
            return (
              <CustomerActor
                key={key}
                event={ev}
                index={i}
                doorX={doorX}
                duration={actorDur}
                delay={delay}
              />
            );
          }

          if (ev.kind === 'delivery' || ev.kind === 'auto') {
            return (
              <DeliveryActor
                key={key}
                event={ev}
                doorX={doorX}
                duration={actorDur}
                delay={delay}
              />
            );
          }

          if (ev.kind === 'transfer') {
            const toIdx = ev.toShopId
              ? Math.max(0, state.shops.findIndex((s) => s.id === ev.toShopId))
              : (shopIdx + 1) % centers.length;
            const targetDoorX = centers[Math.min(toIdx, centers.length - 1)];
            return (
              <TransferActor
                key={key}
                event={ev}
                fromX={doorX}
                toX={targetDoorX}
                duration={actorDur}
                delay={delay}
              />
            );
          }

          if (ev.kind === 'owner_draw' || ev.kind === 'owner_invest') {
            return (
              <OwnerActor
                key={key}
                event={ev}
                doorX={doorX}
                duration={actorDur}
                delay={delay}
              />
            );
          }

          return (
            <FloatingBanner
              key={key}
              x={doorX}
              y={ev.kind === 'upgrade' ? 66 : 82}
              text={ev.kind === 'upgrade' ? `★ ${ev.label}` : ev.label}
              tone={
                ev.kind === 'upgrade'
                  ? 'good'
                  : ev.kind === 'skip'
                    ? 'bad'
                    : 'neutral'
              }
              duration={1500}
              delay={delay}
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
  totalRevenue: number;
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
  totalRevenue,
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
  const [replaySeed, setReplaySeed] = useState(0);
  const [shownDay, setShownDay] = useState(state.day);

  useEffect(() => {
    if (!batch) return;
    setPlaying(true);
    const days = batch.dayTo - batch.dayFrom;
    const { total } = getBatchTiming(batch.items.length, days);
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
      setShownDay(batch.dayTo);
    }, total);
    return () => {
      clearInterval(interval);
      clearTimeout(stop);
    };
  }, [batch, replaySeed]);

  useEffect(() => {
    if (!playing) setShownDay(state.day);
  }, [state.day, playing]);

  const unlocked = useMemo(
    () => state.catalog.filter((p) => isProductUnlocked(p, state.stage)),
    [state.catalog, state.stage]
  );
  const recent = state.ledger.slice(0, 6);

  const activeBatch = useMemo(
    () => (batch ? { ...batch, key: batch.key + replaySeed } : null),
    [batch, replaySeed]
  );

  return (
    <div className="space-y-4">
      {/* Сцена */}
      <div className="overflow-hidden rounded-2xl border border-line bg-panel">
        <div className="relative">
          <SceneSvg
            state={state}
            activeShopId={activeShop.id}
            onSelectShop={onSelectShop}
            batch={activeBatch}
            playing={playing}
          />
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-ink/85 px-3 py-1 font-display text-xs font-bold text-tag backdrop-blur">
              День {shownDay}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/85 px-3 py-1 text-xs font-medium text-slate-200 backdrop-blur">
              <Store className="h-3.5 w-3.5 text-tag" />
              {stageCfg.title}
            </span>
          </div>

          {batch && (
            <div className="absolute right-3 top-3 flex items-center gap-1.5">
              {playing ? (
                <button
                  onClick={() => {
                    setPlaying(false);
                    setShownDay(state.day);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-ink/85 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur hover:bg-ink cursor-pointer"
                >
                  <SkipForward className="h-3 w-3 text-tag" />
                  Пропустить
                </button>
              ) : (
                <button
                  onClick={() => setReplaySeed((s) => s + 1)}
                  className="inline-flex items-center gap-1 rounded-full bg-ink/85 px-2.5 py-1 text-[11px] font-medium text-slate-300 backdrop-blur hover:bg-ink cursor-pointer"
                >
                  <RotateCw className="h-3 w-3 text-tag" />
                  Повторить сценку
                </button>
              )}
            </div>
          )}

          {playing && batch && batch.hidden > 0 && (
            <span className="pointer-events-none absolute bottom-2 left-3 rounded-full bg-ink/85 px-3 py-1 text-[11px] text-slate-300 backdrop-blur">
              На сцене {batch.items.length} ключевых событий из {batch.items.length + batch.hidden} · остальные в журнале
            </span>
          )}
        </div>

        {/* Легенда сцены */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line/70 bg-ink/60 px-3 py-2 text-[11px] text-slate-400 sm:px-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#ffd23f]" />
            Покупатель с жёлтым пакетом — продажа
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-400" />
            Развернулся у витрины — полка пуста
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            Синий фургон — ручная поставка
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-violet-400" />
            Фиолетовый фургон — автозакупка
          </span>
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
          <Roadmap
            state={state}
            totalRevenue={totalRevenue}
            onUpgrade={onUpgrade}
            onOpenBranch={onOpenBranch}
          />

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
  totalRevenue,
  onUpgrade,
  onOpenBranch,
}: {
  state: GameState;
  totalRevenue: number;
  onUpgrade: () => void;
  onOpenBranch: () => void;
}) {
  const check = canUpgradeBusiness(state, totalRevenue);
  const next = check.nextStage ? STAGE_CONFIG[check.nextStage] : null;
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

  const cashAfterUpgrade = next ? state.businessCash - next.upgradeCost : 0;
  const branchTpl = BRANCH_TEMPLATES[state.shops.length];
  const canBranch =
    state.stage === 'CHAIN' &&
    state.shops.length < STAGE_CONFIG.CHAIN.maxShops &&
    branchTpl;
  const cashAfterBranch = state.businessCash - NEW_BRANCH_COST;
  const runwayAfterBranch = branchTpl
    ? cashAfterBranch / (rentNow + branchTpl.dailyRent)
    : 0;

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
          {req('Выручка за всё время', totalRevenue, next.minRevenueRequired, rub)}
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
