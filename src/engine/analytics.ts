import type { GameState, LedgerEntry } from '../types/game';
import { isProductUnlocked } from './gameEngine';

/** Итоги по набору записей журнала. Все суммы положительные, знак задаётся названием поля. */
export interface PeriodSummary {
  revenue: number;
  purchases: number;
  opex: number;
  upgrades: number;
  expenses: number;
  net: number;
  ownerDraws: number;
  ownerInvested: number;
  unitsSold: number;
  missedSales: number;
  autoOrders: number;
  autoSpent: number;
  autoSkipped: number;
  operations: number;
}

export function summarizeEntries(entries: LedgerEntry[]): PeriodSummary {
  const r: PeriodSummary = {
    revenue: 0,
    purchases: 0,
    opex: 0,
    upgrades: 0,
    expenses: 0,
    net: 0,
    ownerDraws: 0,
    ownerInvested: 0,
    unitsSold: 0,
    missedSales: 0,
    autoOrders: 0,
    autoSpent: 0,
    autoSkipped: 0,
    operations: entries.length,
  };
  for (const op of entries) {
    switch (op.type) {
      case 'SALE':
        r.revenue += op.cashDelta;
        r.unitsSold += op.quantity;
        break;
      case 'PURCHASE':
        r.purchases += -op.cashDelta;
        if (op.source === 'AUTO_RULE') {
          r.autoOrders += 1;
          r.autoSpent += -op.cashDelta;
        }
        break;
      case 'OPEX':
        r.opex += -op.cashDelta;
        break;
      case 'UPGRADE':
        r.upgrades += -op.cashDelta;
        break;
      case 'OWNER_DRAW':
        r.ownerDraws += op.ownerDelta;
        break;
      case 'OWNER_INVEST':
        r.ownerInvested += op.cashDelta;
        break;
      case 'MISSED_SALE':
        r.missedSales += 1;
        break;
      case 'AUTO_SKIPPED':
        r.autoSkipped += 1;
        break;
    }
  }
  r.expenses = r.purchases + r.opex + r.upgrades;
  r.net = r.revenue - r.expenses;
  return r;
}

/** Записи журнала за диапазон игровых дней (включительно). */
export function entriesInDays(
  ledger: LedgerEntry[],
  fromDay: number,
  toDay: number
): LedgerEntry[] {
  return ledger.filter((e) => e.day >= fromDay && e.day <= toDay);
}

export interface DayPoint {
  day: number;
  revenue: number;
  expenses: number;
  net: number;
  cashEnd: number;
}

/** Ряд по дням для графиков. Журнал хранится от новых записей к старым. */
export function buildDailySeries(ledger: LedgerEntry[]): DayPoint[] {
  const byDay = new Map<number, DayPoint>();
  for (const op of ledger) {
    let point = byDay.get(op.day);
    if (!point) {
      // Первая встреченная запись дня — самая поздняя, её cashAfter и есть касса на конец дня
      point = { day: op.day, revenue: 0, expenses: 0, net: 0, cashEnd: op.cashAfter };
      byDay.set(op.day, point);
    }
    if (op.type === 'SALE') point.revenue += op.cashDelta;
    if (op.type === 'PURCHASE' || op.type === 'OPEX' || op.type === 'UPGRADE') {
      point.expenses += -op.cashDelta;
    }
  }
  const points = Array.from(byDay.values()).sort((a, b) => a.day - b.day);
  for (const p of points) p.net = p.revenue - p.expenses;
  return points;
}

export function dailyRentTotal(state: GameState): number {
  return state.shops.reduce((sum, s) => sum + s.dailyRent, 0);
}

/** На сколько дней аренды хватит денег в кассе. */
export function cashRunwayDays(state: GameState): number {
  const rent = dailyRentTotal(state);
  return rent > 0 ? state.businessCash / rent : Infinity;
}

/** Деньги, замороженные в товаре по закупочной цене. */
export function stockValue(state: GameState): number {
  let sum = 0;
  for (const shop of state.shops) {
    for (const inv of Object.values(shop.inventory)) {
      const product = state.catalog.find((p) => p.id === inv.productId);
      if (product) sum += inv.stock * product.purchasePrice;
    }
  }
  return sum;
}

export function totalStockUnits(state: GameState): number {
  let sum = 0;
  for (const shop of state.shops) {
    for (const inv of Object.values(shop.inventory)) sum += inv.stock;
  }
  return sum;
}

/** Бизнес в тупике: денег не хватает даже на день аренды, а продавать нечего. */
export function isBankrupt(state: GameState): boolean {
  return (
    state.businessCash < Math.min(...state.shops.map((s) => s.dailyRent)) &&
    totalStockUnits(state) === 0
  );
}

export interface ShopSummary {
  shopId: string;
  shopName: string;
  summary: PeriodSummary;
}

export function summarizeByShop(
  state: GameState,
  entries: LedgerEntry[]
): ShopSummary[] {
  return state.shops.map((shop) => ({
    shopId: shop.id,
    shopName: shop.name,
    summary: summarizeEntries(entries.filter((e) => e.shopId === shop.id)),
  }));
}

export interface RuleStats {
  fired: number;
  spent: number;
  skipped: number;
  lastFiredDay: number | null;
  lastEntry: LedgerEntry | null;
}

export function getRuleStats(ledger: LedgerEntry[], ruleId: string): RuleStats {
  const stats: RuleStats = {
    fired: 0,
    spent: 0,
    skipped: 0,
    lastFiredDay: null,
    lastEntry: null,
  };
  for (const op of ledger) {
    if (op.ruleId !== ruleId) continue;
    if (op.type === 'PURCHASE') {
      stats.fired += 1;
      stats.spent += -op.cashDelta;
      if (stats.lastFiredDay === null) {
        stats.lastFiredDay = op.day;
        stats.lastEntry = op;
      }
    } else if (op.type === 'AUTO_SKIPPED') {
      stats.skipped += 1;
    }
  }
  return stats;
}

/** Какие товары правило «поймает» при следующей проверке (остаток ниже порога). */
export function getRuleWatchlist(
  state: GameState,
  rule: { shopId: string; productId: string; minStockThreshold: number }
): { shopName: string; productName: string; stock: number }[] {
  const result: { shopName: string; productName: string; stock: number }[] = [];
  for (const shop of state.shops) {
    if (rule.shopId !== 'ALL' && rule.shopId !== shop.id) continue;
    for (const product of state.catalog) {
      if (!isProductUnlocked(product, state.stage)) continue;
      if (rule.productId !== 'ALL' && rule.productId !== product.id) continue;
      const stock = shop.inventory[product.id]?.stock ?? 0;
      if (stock < rule.minStockThreshold) {
        result.push({ shopName: shop.name, productName: product.name, stock });
      }
    }
  }
  return result;
}

/** Доля покупательского выбора, которую получает товар при текущих коэффициентах спроса. */
export function demandShares(state: GameState): Record<string, { base: number; now: number }> {
  const unlocked = state.catalog.filter((p) => isProductUnlocked(p, state.stage));
  const totalNow = unlocked.reduce(
    (sum, p) => sum + (state.adaptation.multipliers[p.id] ?? 1),
    0
  );
  const out: Record<string, { base: number; now: number }> = {};
  for (const p of unlocked) {
    out[p.id] = {
      base: unlocked.length > 0 ? 1 / unlocked.length : 0,
      now: totalNow > 0 ? (state.adaptation.multipliers[p.id] ?? 1) / totalNow : 0,
    };
  }
  return out;
}

/** Сводка изменения состояния после одного действия: для уведомлений. */
export function cashAndStockDelta(
  before: GameState,
  after: GameState,
  shopId: string,
  productId: string
): { cashBefore: number; cashAfter: number; stockBefore: number; stockAfter: number } {
  return {
    cashBefore: before.businessCash,
    cashAfter: after.businessCash,
    stockBefore:
      before.shops.find((s) => s.id === shopId)?.inventory[productId]?.stock ?? 0,
    stockAfter:
      after.shops.find((s) => s.id === shopId)?.inventory[productId]?.stock ?? 0,
  };
}

const CSV_HEAD = [
  'id',
  'день',
  'тип',
  'источник',
  'магазин',
  'товар',
  'количество',
  'цена за шт',
  'изменение кассы',
  'касса после',
  'остаток товара после',
  'владелец (изменение личных)',
  'правило',
  'комментарий',
];

export function ledgerToCsv(entries: LedgerEntry[]): string {
  const esc = (v: string | number | undefined) => {
    const s = v === undefined ? '' : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = entries.map((e) =>
    [
      e.id,
      e.day,
      e.type,
      e.source,
      e.shopName,
      e.productName,
      e.quantity,
      e.unitPrice,
      e.cashDelta,
      e.cashAfter,
      e.stockAfter,
      e.ownerDelta,
      e.ruleId,
      e.comment,
    ]
      .map(esc)
      .join(';')
  );
  // BOM, чтобы Excel корректно открыл кириллицу
  return '﻿' + [CSV_HEAD.join(';'), ...rows].join('\n');
}
