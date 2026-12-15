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
  sale: 7,
  missed: 3,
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
 * живых сценок: покупатели, грузовики поставок, курьеры между филиалами и действия владельца.
 */
export function buildSceneBatch(
  fresh: LedgerEntry[],
  dayFrom: number,
  dayTo: number
): SceneBatch | null {
  const all: SceneEvent[] = [];

  for (let i = 0; i < fresh.length; i++) {
    const e = fresh[i];
    switch (e.type) {
      case 'SALE':
        all.push({
          id: e.id,
          kind: 'sale',
          shopId: e.shopId,
          label: signedRub(e.cashDelta),
        });
        break;
      case 'MISSED_SALE':
        all.push({
          id: e.id,
          kind: 'missed',
          shopId: e.shopId,
          label: `нет: ${(e.productName ?? 'товар').split(' ')[0]}`,
        });
        break;
      case 'PURCHASE':
        all.push({
          id: e.id,
          kind: e.source === 'AUTO_RULE' ? 'auto' : 'delivery',
          shopId: e.shopId,
          label: `${e.source === 'AUTO_RULE' ? 'авто ' : ''}+${e.quantity} шт.`,
        });
        break;
      case 'AUTO_SKIPPED':
        all.push({
          id: e.id,
          kind: 'skip',
          shopId: e.shopId,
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
            label: `⇄ ${e.quantity} шт.`,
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
          label: 'Новый уровень!',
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

const WALK_MS = 2300;
const TRUCK_MS = 2600;

function timing(count: number, isMultiDay: boolean) {
  if (!isMultiDay && count <= 2) {
    return { stagger: 160, total: TRUCK_MS + 150 };
  }
  const stagger = Math.min(240, Math.max(110, 2100 / Math.max(1, count)));
  return { stagger, total: Math.min(4400, count * stagger + TRUCK_MS) };
}

/* ------------------------------------------------------------------ */
/*  SVG-сцена                                                          */
/* ------------------------------------------------------------------ */

const W = 960;
const H = 336;
const SIDEWALK_Y = 264;
const PEOPLE_COLORS = ['#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#fb923c', '#f87171'];
const HAIR_COLORS = ['#1e293b', '#78350f', '#d97706', '#475569', '#92400e', '#334155'];
const SIGN_NAMES = ['ЦЕНТРАЛЬНЫЙ', 'СЕВЕРНЫЙ', 'ВОКЗАЛЬНЫЙ'];
const SKYLINE = [
  { w: 112, h: 118, spire: false },
  { w: 124, h: 164, spire: true },
  { w: 108, h: 102, spire: false },
  { w: 130, h: 182, spire: true },
  { w: 116, h: 138, spire: false },
  { w: 110, h: 112, spire: false },
  { w: 132, h: 170, spire: true },
  { w: 128, h: 128, spire: false },
];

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
      {rows === 2 && (
        <line
          x1={x}
          x2={x + w}
          y1={y + rh - 1}
          y2={y + rh - 1}
          stroke="#263353"
          strokeWidth="1.5"
        />
      )}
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
      ? { w: 204, top: 142 }
      : stage === 'MINIMARKET'
        ? { w: 336, top: 92 }
        : { w: 256, top: 106 };
  const left = cx - g.w / 2;
  const bottom = 248;
  const win =
    stage === 'KIOSK'
      ? { x: left + 16, y: g.top + 36, w: g.w - 32, h: 48 }
      : stage === 'MINIMARKET'
        ? { x: left + 16, y: g.top + 48, w: 208, h: 86 }
        : { x: left + 14, y: g.top + 42, w: 154, h: 78 };

  const signName =
    stage === 'KIOSK'
      ? 'ЛАРЁК'
      : stage === 'MINIMARKET'
        ? 'МИНИМАРКЕТ'
        : `№${index + 1} ${SIGN_NAMES[index] ?? ''}`;

  const statusText = totalStock === 0 ? 'ПУСТО' : hasEmpty ? 'ДЕФИЦИТ' : 'ОТКРЫТО';
  const statusBg =
    totalStock === 0 ? '#be123c' : hasEmpty ? '#b45309' : '#047857';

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
        opacity: active || state.shops.length === 1 ? 1 : 0.86,
      }}
    >
      {/* Лёгкая подсветка выбранной точки без затратных SVG-фильтров */}
      {active && state.shops.length > 1 && (
        <rect
          x={left - 5}
          y={g.top - 5}
          width={g.w + 10}
          height={bottom - g.top + 8}
          rx="10"
          fill="none"
          stroke="#ffd23f"
          strokeWidth="2"
          strokeOpacity="0.85"
        />
      )}

      {/* Основной корпус */}
      <rect
        x={left}
        y={g.top}
        width={g.w}
        height={bottom - g.top}
        rx="6"
        fill="#1a2440"
        stroke={active ? '#ffd23f' : '#33426b'}
        strokeWidth={active ? 2.2 : 1.5}
      />

      {stage === 'KIOSK' ? (
        <>
          {/* Козырёк с полосами */}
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
          <text
            x={cx - 22}
            y={g.top - 9}
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill="#ffd23f"
          >
            {signName}
          </text>
          {/* Индикатор статуса */}
          <rect
            x={cx + 16}
            y={g.top - 22}
            width="58"
            height="16"
            rx="8"
            fill={statusBg}
          />
          <text
            x={cx + 45}
            y={g.top - 11}
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fill="#fff"
          >
            {statusText}
          </text>
          {/* Прилавок */}
          <rect
            x={left + 8}
            y={g.top + 86}
            width={g.w - 16}
            height={11}
            rx="3"
            fill="#3b4c7c"
          />
        </>
      ) : (
        <>
          {/* Вывеска минимаркета / филиала */}
          <rect
            x={left}
            y={g.top}
            width={g.w}
            height={stage === 'MINIMARKET' ? 32 : 28}
            rx="6"
            fill="#ffd23f"
          />
          <text
            x={cx - (stage === 'MINIMARKET' ? 28 : 22)}
            y={g.top + (stage === 'MINIMARKET' ? 21 : 18)}
            textAnchor="middle"
            fontSize={stage === 'MINIMARKET' ? 14 : 11}
            fontWeight="700"
            fill="#0b1020"
          >
            {signName}
          </text>
          <rect
            x={left + g.w - 64}
            y={g.top + (stage === 'MINIMARKET' ? 8 : 6)}
            width="56"
            height="16"
            rx="8"
            fill={statusBg}
          />
          <text
            x={left + g.w - 36}
            y={g.top + (stage === 'MINIMARKET' ? 19 : 17)}
            textAnchor="middle"
            fontSize="8"
            fontWeight="700"
            fill="#fff"
          >
            {statusText}
          </text>

          {/* Входная дверь с тёплым свечением */}
          <rect
            x={stage === 'MINIMARKET' ? left + g.w - 92 : left + g.w - 74}
            y={g.top + (stage === 'MINIMARKET' ? 48 : 42)}
            width={stage === 'MINIMARKET' ? 66 : 52}
            height={bottom - g.top - (stage === 'MINIMARKET' ? 48 : 42)}
            rx="4"
            fill="#26355c"
            stroke="#3b4c7c"
          />
          <rect
            className={busy ? 'door-active' : undefined}
            x={stage === 'MINIMARKET' ? left + g.w - 86 : left + g.w - 69}
            y={g.top + (stage === 'MINIMARKET' ? 54 : 48)}
            width={stage === 'MINIMARKET' ? 54 : 42}
            height={bottom - g.top - (stage === 'MINIMARKET' ? 60 : 54)}
            rx="2"
            fill="#ffd23f"
            opacity="0.28"
          />
        </>
      )}

      {/* Витрина с полками */}
      <rect
        x={win.x}
        y={win.y}
        width={win.w}
        height={win.h}
        rx="4"
        fill="#0c1228"
        stroke={busy ? '#ffd23f' : '#38bdf8'}
        strokeOpacity={busy ? '0.85' : '0.45'}
      />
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

function Person({
  color,
  hair,
  showBag,
  showMissed,
  dur,
  delay,
}: {
  color: string;
  hair: string;
  showBag?: boolean;
  showMissed?: boolean;
  dur: number;
  delay: number;
}) {
  const vars = { '--dur': `${dur}ms`, '--delay': `${delay}ms` } as CSSProperties;
  return (
    <g className="bob">
      {/* Тень на тротуаре */}
      <ellipse cx="0" cy="1" rx="8" ry="2.2" fill="#000" opacity=".28" />
      {/* Ноги с шагом */}
      <g transform="translate(-2,-10)">
        <rect className="limb-a" x="-1.5" y="0" width="3" height="10" rx="1.5" fill="#1e293b" />
      </g>
      <g transform="translate(2,-10)">
        <rect className="limb-b" x="-1.5" y="0" width="3" height="10" rx="1.5" fill="#0f172a" />
      </g>
      {/* Задняя рука */}
      <g transform="translate(-5,-22)">
        <rect className="limb-b" x="-1.3" y="0" width="2.6" height="9" rx="1.3" fill={color} opacity="0.85" />
      </g>
      {/* Туловище */}
      <rect x="-5" y="-25" width="10" height="16" rx="4.5" fill={color} />
      {/* Передняя рука + пакет покупок */}
      <g transform="translate(5,-22)">
        <g className="limb-a">
          <rect x="-1.3" y="0" width="2.6" height="9" rx="1.3" fill={color} />
          {showBag && (
            <g className="bag-carry" style={vars} transform="translate(0,8)">
              <path
                d="M-3,0 C-3,-3 3,-3 3,0"
                fill="none"
                stroke="#f8fafc"
                strokeWidth="1.2"
              />
              <rect x="-4.5" y="0" width="9" height="9" rx="1.5" fill="#ffd23f" />
            </g>
          )}
        </g>
      </g>
      {/* Голова и причёска */}
      <circle cx="0" cy="-31" r="5.5" fill="#f1c9a5" />
      <path d="M-5.5,-32 C-5.5,-37 5.5,-37 5.5,-32 C3,-34 -3,-34 -5.5,-32 Z" fill={hair} />
      {/* Реакция на пустую полку */}
      {showMissed && (
        <g className="missed-mark" style={vars} transform="translate(0,-44)">
          <circle r="7" fill="#fb7185" />
          <text textAnchor="middle" y="3.5" fontSize="10" fontWeight="700" fill="#0b1020">
            !
          </text>
        </g>
      )}
    </g>
  );
}

function TruckSprite({ color, badge }: { color: string; badge: string }) {
  return (
    <g>
      {/* Тень */}
      <ellipse cx="-26" cy="2" rx="46" ry="3.5" fill="#000" opacity=".32" />
      {/* Кузов */}
      <rect x="-72" y="-36" width="60" height="32" rx="4" fill={color} />
      <rect x="-68" y="-32" width="52" height="24" rx="2" fill="#0b1020" opacity="0.16" />
      {/* Кабина */}
      <path d="M-12,-28 L4,-28 L12,-18 L12,-4 L-12,-4 Z" fill="#e2e8f0" />
      <path d="M-7,-25 L2,-25 L8,-17 L-7,-17 Z" fill="#0c1228" />
      {/* Фара */}
      <rect x="10" y="-12" width="3" height="4" rx="1" fill="#ffd23f" />
      <text x="-42" y="-14" textAnchor="middle" fontSize="15">
        {badge}
      </text>
      {/* Колёса */}
      <circle cx="-54" cy="-3" r="6.5" fill="#0b1020" stroke="#94a3b8" strokeWidth="2" />
      <circle cx="-54" cy="-3" r="2" fill="#cbd5e1" />
      <circle cx="0" cy="-3" r="6.5" fill="#0b1020" stroke="#94a3b8" strokeWidth="2" />
      <circle cx="0" cy="-3" r="2" fill="#cbd5e1" />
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
  tone: 'good' | 'bad' | 'auto' | 'neutral' | 'transfer' | 'owner';
  delay: number;
  dur: number;
}) {
  const w = text.length * 6.4 + 20;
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
              : '#e2e8f0';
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
  const days = batch ? batch.dayTo - batch.dayFrom : 0;
  const { stagger, total } = timing(batch?.items.length ?? 0, days > 0);
  const iters = Math.min(5, Math.max(1, days));
  const sunVars = { '--dur': `${total / iters}ms`, '--iters': iters } as CSSProperties;

  const busyShopIds = useMemo(() => {
    if (!playing || !batch) return new Set<string>();
    const ids = new Set<string>();
    for (const ev of batch.items) {
      ids.add(ev.shopId);
      if (ev.toShopId) ids.add(ev.toShopId);
    }
    return ids;
  }, [playing, batch]);

  let skylineX = 0;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="scene-svg block h-auto w-full select-none"
      role="img"
      aria-label={`Сцена: ${STAGE_CONFIG[state.stage].title}`}
    >
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#131e42" />
          <stop offset="0.6" stopColor="#263d73" />
          <stop offset="1" stopColor="#3b5a94" />
        </linearGradient>
        <pattern id="lit" width="14" height="16" patternUnits="userSpaceOnUse">
          <rect x="3" y="4" width="4" height="5" fill="#ffd23f" opacity=".24" />
        </pattern>
      </defs>

      <rect width={W} height={H} fill="url(#sky)" />

      {/* Облака */}
      <g className="cloud-slow" opacity=".18">
        <g transform="translate(0,48)">
          <circle cx="0" cy="0" r="16" fill="#fff" />
          <circle cx="18" cy="-4" r="20" fill="#fff" />
          <circle cx="38" cy="2" r="15" fill="#fff" />
        </g>
      </g>
      <g className="cloud-mid" opacity=".14">
        <g transform="translate(0,82)">
          <circle cx="0" cy="0" r="13" fill="#fff" />
          <circle cx="15" cy="-3" r="16" fill="#fff" />
          <circle cx="31" cy="1" r="12" fill="#fff" />
        </g>
      </g>

      {/* Солнце */}
      {playing && days > 0 ? (
        <g className="sun" style={sunVars}>
          <circle r="16" fill="#ffd23f" />
          <circle r="28" fill="#ffd23f" opacity=".18" />
        </g>
      ) : (
        <g transform="translate(860,54)">
          <circle r="15" fill="#ffd23f" opacity=".92" />
          <circle r="27" fill="#ffd23f" opacity=".14" />
        </g>
      )}

      {/* Силуэты домов на заднем плане */}
      {SKYLINE.map((b, i) => {
        const x = skylineX;
        skylineX += b.w + 2;
        return (
          <g key={i}>
            {b.spire && (
              <line
                x1={x + b.w / 2}
                y1={248 - b.h}
                x2={x + b.w / 2}
                y2={248 - b.h - 18}
                stroke="#33426b"
                strokeWidth="2"
              />
            )}
            <rect x={x} y={248 - b.h} width={b.w} height={b.h} fill="#101833" />
            <rect x={x} y={248 - b.h} width={b.w} height={b.h} fill="url(#lit)" />
          </g>
        );
      })}

      {/* Деревья и уличные фонари вдоль тротуара */}
      {[70, 330, 630, 890].map((tx) => (
        <g key={`tree_${tx}`} transform={`translate(${tx},248)`}>
          <rect x="-2.5" y="-26" width="5" height="26" fill="#3f2e21" />
          <circle cx="0" cy="-34" r="15" fill="#155e49" />
          <circle cx="-7" cy="-29" r="11" fill="#1b755b" />
          <circle cx="7" cy="-30" r="11" fill="#134e3d" />
        </g>
      ))}
      {[120, 480, 840].map((lx) => (
        <g key={`lamp_${lx}`} transform={`translate(${lx},248)`}>
          <rect x="-1.5" y="-48" width="3" height="48" fill="#475569" />
          <circle cx="0" cy="-50" r="4" fill="#ffd23f" />
          <circle cx="0" cy="-50" r="14" fill="#ffd23f" opacity=".12" />
        </g>
      ))}

      {/* Тротуар и дорога */}
      <rect x="0" y="248" width={W} height="22" fill="#2a3558" />
      <line x1="0" y1="248" x2={W} y2="248" stroke="#3b4c7c" strokeWidth="1.5" />
      <rect x="0" y="270" width={W} height="66" fill="#151c34" />
      <line x1="0" y1="270" x2={W} y2="270" stroke="#3b4c7c" strokeWidth="2" />
      <line
        x1="0"
        y1="306"
        x2={W}
        y2="306"
        stroke="#33426b"
        strokeWidth="2"
        strokeDasharray="24 18"
      />

      {/* Фоновые машины на дороге */}
      <g className="road-car" transform="translate(0,0)">
        <g transform="translate(0,294)">
          <rect x="0" y="-15" width="46" height="13" rx="5" fill="#fb7185" />
          <rect x="10" y="-23" width="24" height="9" rx="4" fill="#fda4af" />
          <circle cx="11" cy="-2" r="4" fill="#0b1020" />
          <circle cx="35" cy="-2" r="4" fill="#0b1020" />
        </g>
      </g>
      <g className="road-car-slow" transform="translate(0,0)">
        <g transform="translate(0,322)">
          <rect x="0" y="-15" width="50" height="13" rx="5" fill="#38bdf8" />
          <rect x="12" y="-23" width="24" height="9" rx="4" fill="#bae6fd" />
          <circle cx="12" cy="-2" r="4" fill="#0b1020" />
          <circle cx="38" cy="-2" r="4" fill="#0b1020" />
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
              busy={busyShopIds.has(shop.id)}
              onSelect={() => onSelectShop(shop.id)}
            />
          );
        }
        return (
          <g key={`lot_${i}`} opacity=".85">
            <rect
              x={cx - 114}
              y={146}
              width="228"
              height="102"
              rx="8"
              fill="#0b1020"
              fillOpacity=".35"
              stroke="#ffd23f"
              strokeOpacity=".55"
              strokeDasharray="6 6"
            />
            <text x={cx} y={192} textAnchor="middle" fontSize="12" fontWeight="700" fill="#ffd23f">
              СВОБОДНЫЙ УЧАСТОК
            </text>
            <text x={cx} y={212} textAnchor="middle" fontSize="11" fill="#cbd5e1">
              Открыть филиал · {rub(NEW_BRANCH_COST)}
            </text>
          </g>
        );
      })}

      {/* Смена времени суток во время проигрывания дня */}
      {playing && days > 0 && (
        <rect
          className="daylight"
          width={W}
          height={H}
          fill="#0b1020"
          style={{ ...sunVars, pointerEvents: 'none' }}
        />
      )}

      {/* Покупатели, поставки, перемещения и действия владельца */}
      {playing &&
        batch?.items.map((ev, i) => {
          const shopIdx = Math.max(0, state.shops.findIndex((s) => s.id === ev.shopId));
          const door = centers[Math.min(shopIdx, centers.length - 1)];
          const delay = Math.round(i * stagger);
          const key = `${batch.key}_${ev.id}`;

          if (ev.kind === 'sale' || ev.kind === 'missed') {
            const fromLeft = i % 2 === 0;
            const x0 = fromLeft ? -36 : W + 36;
            const x1 = door + ((i % 3) - 1) * 18;
            const x2 = fromLeft ? W + 36 : -36;
            const isSale = ev.kind === 'sale';
            const vars = {
              '--x0': `${x0}px`,
              '--x1': `${x1}px`,
              '--x2': `${x2}px`,
              '--dur': `${WALK_MS}ms`,
              '--delay': `${delay}ms`,
            } as CSSProperties;
            return (
              <g key={key}>
                <g transform={`translate(0,${SIDEWALK_Y})`}>
                  <g className={isSale ? 'actor-pass' : 'actor-turn'} style={vars}>
                    <Person
                      color={PEOPLE_COLORS[i % PEOPLE_COLORS.length]}
                      hair={HAIR_COLORS[i % HAIR_COLORS.length]}
                      showBag={isSale}
                      showMissed={!isSale}
                      dur={WALK_MS}
                      delay={delay}
                    />
                  </g>
                </g>
                <Pill
                  x={x1}
                  y={SIDEWALK_Y - 52}
                  text={ev.label}
                  tone={isSale ? 'good' : 'bad'}
                  delay={delay + Math.round(WALK_MS * 0.4)}
                  dur={1150}
                />
              </g>
            );
          }

          if (ev.kind === 'delivery' || ev.kind === 'auto') {
            const x1 = door + 64;
            const vars = {
              '--x0': `${-120}px`,
              '--x1': `${x1}px`,
              '--x2': `${W + 120}px`,
              '--dur': `${TRUCK_MS}ms`,
              '--delay': `${delay}ms`,
            } as CSSProperties;
            return (
              <g key={key}>
                <g transform="translate(0,326)">
                  <g className="truck" style={vars}>
                    <TruckSprite
                      color={ev.kind === 'auto' ? '#a78bfa' : '#38bdf8'}
                      badge={ev.kind === 'auto' ? '🤖' : '📦'}
                    />
                  </g>
                </g>
                {/* Выгруженная коробка у входа */}
                <g
                  className="crate-pop"
                  style={{ '--dur': `${TRUCK_MS}ms`, '--delay': `${delay}ms` } as CSSProperties}
                  transform={`translate(${door + 24},256)`}
                >
                  <rect x="-8" y="-8" width="16" height="14" rx="2" fill="#ffd23f" />
                  <line x1="-8" y1="-1" x2="8" y2="-1" stroke="#0b1020" strokeWidth="1.5" />
                </g>
                <Pill
                  x={x1 - 36}
                  y={284}
                  text={ev.label}
                  tone={ev.kind === 'auto' ? 'auto' : 'good'}
                  delay={delay + Math.round(TRUCK_MS * 0.36)}
                  dur={1300}
                />
              </g>
            );
          }

          if (ev.kind === 'transfer') {
            const toIdx = ev.toShopId
              ? Math.max(0, state.shops.findIndex((s) => s.id === ev.toShopId))
              : (shopIdx + 1) % centers.length;
            const targetDoor = centers[Math.min(toIdx, centers.length - 1)];
            const vars = {
              '--x0': `${door}px`,
              '--x1': `${Math.round((door + targetDoor) / 2)}px`,
              '--x2': `${targetDoor}px`,
              '--dur': `${TRUCK_MS}ms`,
              '--delay': `${delay}ms`,
            } as CSSProperties;
            return (
              <g key={key}>
                <g transform="translate(0,326)">
                  <g className="truck" style={vars}>
                    <TruckSprite color="#22d3ee" badge="⇄" />
                  </g>
                </g>
                <Pill
                  x={Math.round((door + targetDoor) / 2)}
                  y={284}
                  text={ev.label}
                  tone="transfer"
                  delay={delay + Math.round(TRUCK_MS * 0.3)}
                  dur={1300}
                />
              </g>
            );
          }

          if (ev.kind === 'owner_draw' || ev.kind === 'owner_invest') {
            const isDraw = ev.kind === 'owner_draw';
            const vars = {
              '--x0': `${isDraw ? door : -36}px`,
              '--x1': `${door + 24}px`,
              '--x2': `${isDraw ? -36 : door}px`,
              '--dur': `${WALK_MS}ms`,
              '--delay': `${delay}ms`,
            } as CSSProperties;
            return (
              <g key={key}>
                <g transform={`translate(0,${SIDEWALK_Y})`}>
                  <g className="actor-pass" style={vars}>
                    <Person
                      color="#c084fc"
                      hair="#0f172a"
                      showBag
                      dur={WALK_MS}
                      delay={delay}
                    />
                  </g>
                </g>
                <Pill
                  x={door}
                  y={SIDEWALK_Y - 56}
                  text={ev.label}
                  tone="owner"
                  delay={delay + 300}
                  dur={1300}
                />
              </g>
            );
          }

          if (ev.kind === 'upgrade') {
            return (
              <Pill
                key={key}
                x={door}
                y={64}
                text={`★ ${ev.label}`}
                tone="good"
                delay={delay}
                dur={1800}
              />
            );
          }

          return (
            <Pill
              key={key}
              x={door}
              y={ev.kind === 'rent' ? 74 : 86}
              text={ev.label}
              tone={ev.kind === 'skip' ? 'bad' : 'neutral'}
              delay={delay}
              dur={1500}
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
  const [replaySeed, setReplaySeed] = useState(0);
  const [shownDay, setShownDay] = useState(state.day);

  useEffect(() => {
    if (!batch) return;
    setPlaying(true);
    const days = batch.dayTo - batch.dayFrom;
    const { total } = timing(batch.items.length, days > 0);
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
            <span className="rounded-full bg-ink/80 px-3 py-1 font-display text-xs font-bold text-tag backdrop-blur">
              День {shownDay}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/80 px-3 py-1 text-xs font-medium text-slate-200 backdrop-blur">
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
                  className="inline-flex items-center gap-1 rounded-full bg-ink/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur hover:bg-ink cursor-pointer"
                >
                  <SkipForward className="h-3 w-3 text-tag" />
                  Пропустить
                </button>
              ) : (
                <button
                  onClick={() => setReplaySeed((s) => s + 1)}
                  className="inline-flex items-center gap-1 rounded-full bg-ink/80 px-2.5 py-1 text-[11px] font-medium text-slate-300 backdrop-blur hover:bg-ink cursor-pointer"
                >
                  <RotateCw className="h-3 w-3 text-tag" />
                  Повторить сценку
                </button>
              )}
            </div>
          )}

          {playing && batch && batch.hidden > 0 && (
            <span className="pointer-events-none absolute bottom-2 left-3 rounded-full bg-ink/80 px-3 py-1 text-[11px] text-slate-300 backdrop-blur">
              На сцене {batch.items.length} ключевых событий из {batch.items.length + batch.hidden} · остальные в журнале
            </span>
          )}
        </div>

        {/* Легенда сцены для интуитивного понимания */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line/70 bg-ink/60 px-3 py-2 text-[11px] text-slate-400 sm:px-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#ffd23f]" />
            Покупатель с пакетом — продажа
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-400" />
            Развернулся у двери — полка пуста
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            Синий фургон — ручная поставка
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-violet-400" />
            Фиолетовый фургон — автозакупка по правилу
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
