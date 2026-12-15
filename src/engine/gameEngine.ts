import type {
  AdaptationChangeLog,
  BusinessStage,
  GameState,
  LedgerEntry,
  OperationSource,
  ProductCatalogItem,
  Shop,
} from '../types/game';
import {
  BRANCH_TEMPLATES,
  NEW_BRANCH_COST,
  STAGE_CONFIG,
  STAGE_ORDER,
} from './initialData';

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function isProductUnlocked(
  product: ProductCatalogItem,
  currentStage: BusinessStage
): boolean {
  return (
    STAGE_ORDER.indexOf(product.unlockStage) <=
    STAGE_ORDER.indexOf(currentStage)
  );
}

export function getUnitPurchaseCost(
  product: ProductCatalogItem,
  quantity: number,
  stage: BusinessStage
): { unitCost: number; discountApplied: boolean } {
  const discountRate = STAGE_CONFIG[stage].wholesaleDiscount;
  const discountApplied = discountRate > 0 && quantity >= 20;
  const unitCost = discountApplied
    ? Math.round(product.purchasePrice * (1 - discountRate))
    : product.purchasePrice;
  return { unitCost, discountApplied };
}

function createEntry(
  state: GameState,
  params: Omit<LedgerEntry, 'id' | 'day' | 'timestamp'>
): LedgerEntry {
  return {
    id: `op_${state.day}_${state.ledger.length + 1}_${Math.random().toString(36).slice(2, 6)}`,
    day: state.day,
    timestamp: new Date().toISOString(),
    ...params,
  };
}

export function buyStock(
  state: GameState,
  shopId: string,
  productId: string,
  quantity: number,
  source: OperationSource = 'MANUAL',
  customComment?: string,
  ruleId?: string
): { state: GameState; ok: boolean; error?: string } {
  const shop = state.shops.find((s) => s.id === shopId);
  const product = state.catalog.find((p) => p.id === productId);

  if (
    !shop ||
    !product ||
    !Number.isFinite(quantity) ||
    !Number.isInteger(quantity) ||
    quantity <= 0
  ) {
    return { state, ok: false, error: 'Некорректные параметры закупки' };
  }

  if (!isProductUnlocked(product, state.stage)) {
    return {
      state,
      ok: false,
      error: `Товар «${product.name}» откроется на этапе «${STAGE_CONFIG[product.unlockStage].title}»`,
    };
  }

  const { unitCost, discountApplied } = getUnitPurchaseCost(
    product,
    quantity,
    state.stage
  );
  const totalCost = unitCost * quantity;

  if (state.businessCash < totalCost) {
    return {
      state,
      ok: false,
      error: `Недостаточно денег в кассе: нужно ${totalCost} ₽, доступно ${state.businessCash} ₽. Не хватает ${totalCost - state.businessCash} ₽ — закажите меньшую партию или дождитесь выручки`,
    };
  }

  const nextCash = state.businessCash - totalCost;
  const currentInv = shop.inventory[productId] ?? {
    productId,
    stock: 0,
    retailPrice: product.baseRetailPrice,
  };
  const nextStock = currentInv.stock + quantity;

  const updatedShops = state.shops.map((s) =>
    s.id === shopId
      ? {
          ...s,
          inventory: {
            ...s.inventory,
            [productId]: { ...currentInv, stock: nextStock },
          },
        }
      : s
  );

  const discountPct = Math.round(STAGE_CONFIG[state.stage].wholesaleDiscount * 100);
  const entry = createEntry(state, {
    shopId: shop.id,
    shopName: shop.name,
    type: 'PURCHASE',
    source,
    productId,
    productName: product.name,
    quantity,
    unitPrice: unitCost,
    cashDelta: -totalCost,
    ownerDelta: 0,
    cashAfter: nextCash,
    stockAfter: nextStock,
    ruleId,
    comment:
      customComment ??
      `Закупка ${quantity} шт. по ${unitCost} ₽${discountApplied ? ` (опт -${discountPct}%)` : ''}`,
  });

  return {
    ok: true,
    state: {
      ...state,
      businessCash: nextCash,
      shops: updatedShops,
      ledger: [entry, ...state.ledger],
    },
  };
}

export function sellStock(
  state: GameState,
  shopId: string,
  productId: string,
  quantity: number,
  source: OperationSource = 'MANUAL'
): { state: GameState; ok: boolean; error?: string } {
  const shop = state.shops.find((s) => s.id === shopId);
  const product = state.catalog.find((p) => p.id === productId);
  const inv = shop?.inventory[productId];

  if (
    !shop ||
    !product ||
    !inv ||
    !Number.isFinite(quantity) ||
    !Number.isInteger(quantity) ||
    quantity <= 0
  ) {
    return { state, ok: false, error: 'Товар не найден в ассортименте точки' };
  }

  if (inv.stock < quantity) {
    return {
      state,
      ok: false,
      error: `Нельзя продать ${quantity} шт. — в наличии только ${inv.stock} шт.`,
    };
  }

  const revenue = inv.retailPrice * quantity;
  const nextCash = state.businessCash + revenue;
  const nextStock = inv.stock - quantity;

  const updatedShops = state.shops.map((s) =>
    s.id === shopId
      ? {
          ...s,
          inventory: {
            ...s.inventory,
            [productId]: { ...inv, stock: nextStock },
          },
        }
      : s
  );

  const entry = createEntry(state, {
    shopId: shop.id,
    shopName: shop.name,
    type: 'SALE',
    source,
    productId,
    productName: product.name,
    quantity,
    unitPrice: inv.retailPrice,
    cashDelta: revenue,
    ownerDelta: 0,
    cashAfter: nextCash,
    stockAfter: nextStock,
    comment: `Продажа ${quantity} шт. по ${inv.retailPrice} ₽`,
  });

  return {
    ok: true,
    state: {
      ...state,
      businessCash: nextCash,
      shops: updatedShops,
      ledger: [entry, ...state.ledger],
    },
  };
}

export function updateRetailPrice(
  state: GameState,
  shopId: string,
  productId: string,
  newPrice: number
): GameState {
  if (!Number.isFinite(newPrice) || newPrice <= 0) return state;
  const roundedPrice = Math.max(1, Math.round(newPrice));
  return {
    ...state,
    shops: state.shops.map((shop) => {
      if (shop.id !== shopId || !shop.inventory[productId]) return shop;
      return {
        ...shop,
        inventory: {
          ...shop.inventory,
          [productId]: {
            ...shop.inventory[productId],
            retailPrice: roundedPrice,
          },
        },
      };
    }),
  };
}

export function withdrawToOwner(
  state: GameState,
  amount: number
): { state: GameState; ok: boolean; error?: string } {
  if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
    return { state, ok: false, error: 'Введите целую сумму больше нуля' };
  }
  if (amount > state.businessCash) {
    return {
      state,
      ok: false,
      error: `В кассе только ${state.businessCash} ₽ — забрать ${amount} ₽ нельзя`,
    };
  }

  const nextCash = state.businessCash - amount;
  const nextOwner = state.ownerWithdrawn + amount;
  const mainShop = state.shops[0];

  const entry = createEntry(state, {
    shopId: mainShop.id,
    shopName: mainShop.name,
    type: 'OWNER_DRAW',
    source: 'MANUAL',
    quantity: 1,
    unitPrice: amount,
    cashDelta: -amount,
    ownerDelta: amount,
    cashAfter: nextCash,
    comment: `Вывод прибыли владельцу: ${amount} ₽`,
  });

  return {
    ok: true,
    state: {
      ...state,
      businessCash: nextCash,
      ownerWithdrawn: nextOwner,
      ledger: [entry, ...state.ledger],
    },
  };
}

/** Вернуть ранее забранные деньги обратно в кассу магазина (страховка от кассового разрыва). */
export function investFromOwner(
  state: GameState,
  amount: number
): { state: GameState; ok: boolean; error?: string } {
  if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
    return { state, ok: false, error: 'Введите целую сумму больше нуля' };
  }
  if (amount > state.ownerWithdrawn) {
    return {
      state,
      ok: false,
      error: `Вернуть в бизнес можно только то, что вы забрали себе: сейчас это ${state.ownerWithdrawn} ₽`,
    };
  }

  const nextCash = state.businessCash + amount;
  const mainShop = state.shops[0];
  const entry = createEntry(state, {
    shopId: mainShop.id,
    shopName: mainShop.name,
    type: 'OWNER_INVEST',
    source: 'MANUAL',
    quantity: 1,
    unitPrice: amount,
    cashDelta: amount,
    ownerDelta: -amount,
    cashAfter: nextCash,
    comment: `Возврат владельцем в кассу магазина: ${amount} ₽`,
  });

  return {
    ok: true,
    state: {
      ...state,
      businessCash: nextCash,
      ownerWithdrawn: state.ownerWithdrawn - amount,
      ledger: [entry, ...state.ledger],
    },
  };
}

export function getTotalRevenue(state: GameState): number {
  let sum = 0;
  for (const op of state.ledger) {
    if (op.type === 'SALE') sum += op.cashDelta;
  }
  return sum;
}

export function canUpgradeBusiness(state: GameState): {
  canUpgrade: boolean;
  nextStage: BusinessStage | null;
  reasons: string[];
} {
  const currentIdx = STAGE_ORDER.indexOf(state.stage);
  if (currentIdx === -1 || currentIdx >= STAGE_ORDER.length - 1) {
    return { canUpgrade: false, nextStage: null, reasons: ['Достигнут максимальный этап'] };
  }

  const nextStage = STAGE_ORDER[currentIdx + 1];
  const cfg = STAGE_CONFIG[nextStage];
  const totalRevenue = getTotalRevenue(state);
  const reasons: string[] = [];

  if (state.businessCash < cfg.minCashRequired) {
    reasons.push(`Нужно в кассе минимум ${cfg.minCashRequired.toLocaleString('ru-RU')} ₽`);
  }
  if (totalRevenue < cfg.minRevenueRequired) {
    reasons.push(`Нужна накопительная выручка ${cfg.minRevenueRequired.toLocaleString('ru-RU')} ₽`);
  }
  if (state.reputation < cfg.minReputationRequired) {
    reasons.push(`Нужна лояльность покупателей от ${cfg.minReputationRequired}%`);
  }

  return {
    canUpgrade: reasons.length === 0,
    nextStage,
    reasons,
  };
}

function buildFullInventoryForStage(
  state: GameState,
  existingInventory: Shop['inventory'] = {}
): Shop['inventory'] {
  const nextInventory: Shop['inventory'] = { ...existingInventory };
  for (const item of state.catalog) {
    if (isProductUnlocked(item, state.stage) && !nextInventory[item.id]) {
      nextInventory[item.id] = {
        productId: item.id,
        stock: 0,
        retailPrice: item.baseRetailPrice,
      };
    }
  }
  return nextInventory;
}

export const BRANCH_STARTER_QTY = 12;

export interface StarterItem {
  product: ProductCatalogItem;
  qty: number;
  cost: number;
}

/** Первая партия нового филиала: входит в стоимость открытия, чтобы точка не стартовала с пустыми полками. */
function applyStarterStock(
  inventory: Shop['inventory'],
  state: GameState
): { inventory: Shop['inventory']; plan: StarterItem[] } {
  const next = { ...inventory };
  const plan: StarterItem[] = [];
  for (const product of state.catalog) {
    if (!isProductUnlocked(product, state.stage)) continue;
    const current = next[product.id] ?? {
      productId: product.id,
      stock: 0,
      retailPrice: product.baseRetailPrice,
    };
    next[product.id] = { ...current, stock: current.stock + BRANCH_STARTER_QTY };
    plan.push({
      product,
      qty: BRANCH_STARTER_QTY,
      cost: product.purchasePrice * BRANCH_STARTER_QTY,
    });
  }
  return { inventory: next, plan };
}

export function getStarterStockCost(state: GameState, stage: BusinessStage): number {
  return state.catalog
    .filter((p) => isProductUnlocked(p, stage))
    .reduce((sum, p) => sum + p.purchasePrice * BRANCH_STARTER_QTY, 0);
}

/** Записи журнала (от старых к новым) для открытия точки: сначала расширение, затем стартовая поставка. */
function buildOpeningEntries(
  state: GameState,
  shop: Shop,
  totalCost: number,
  plan: StarterItem[],
  upgradeComment: string,
  cashStart: number
): { entries: LedgerEntry[]; cashEnd: number } {
  const starterCost = plan.reduce((sum, item) => sum + item.cost, 0);
  const upgradePart = totalCost - starterCost;
  let cash = cashStart - upgradePart;
  const entries: LedgerEntry[] = [
    createEntry(state, {
      shopId: shop.id,
      shopName: shop.name,
      type: 'UPGRADE',
      source: 'MANUAL',
      quantity: 1,
      unitPrice: upgradePart,
      cashDelta: -upgradePart,
      ownerDelta: 0,
      cashAfter: cash,
      comment: upgradeComment,
    }),
  ];
  for (const item of plan) {
    cash -= item.cost;
    entries.push(
      createEntry(state, {
        shopId: shop.id,
        shopName: shop.name,
        type: 'PURCHASE',
        source: 'MANUAL',
        productId: item.product.id,
        productName: item.product.name,
        quantity: item.qty,
        unitPrice: item.product.purchasePrice,
        cashDelta: -item.cost,
        ownerDelta: 0,
        cashAfter: cash,
        stockAfter: item.qty,
        comment: `Стартовая поставка нового филиала (входит в стоимость открытия)`,
      })
    );
  }
  return { entries, cashEnd: cash };
}

export function upgradeBusiness(state: GameState): {
  state: GameState;
  ok: boolean;
  error?: string;
} {
  const check = canUpgradeBusiness(state);
  if (!check.canUpgrade || !check.nextStage) {
    return {
      state,
      ok: false,
      error: check.reasons[0] ?? 'Условия перехода не выполнены',
    };
  }

  const nextStage = check.nextStage;
  const cfg = STAGE_CONFIG[nextStage];
  const nextCash = state.businessCash - cfg.upgradeCost;

  const intermediateState: GameState = {
    ...state,
    stage: nextStage,
    businessCash: nextCash,
  };

  let updatedShops: Shop[] = state.shops.map((shop, idx) => {
    const tpl = BRANCH_TEMPLATES[idx];
    return {
      ...shop,
      name: idx === 0 && tpl ? tpl.minimarketName : shop.name,
      stage: nextStage,
      dailyRent: idx === 0 && tpl ? tpl.minimarketRent : shop.dailyRent,
      baseFootTraffic: idx === 0 && tpl ? tpl.minimarketTraffic : shop.baseFootTraffic,
      inventory: buildFullInventoryForStage(intermediateState, shop.inventory),
    };
  });

  // При переходе в торговую сеть автоматически открываем 2-й филиал со стартовой поставкой
  let branch2Plan: StarterItem[] = [];
  let branch2: Shop | null = null;
  if (nextStage === 'CHAIN' && updatedShops.length < 2) {
    const branch2Tpl = BRANCH_TEMPLATES[1];
    const provisioned = applyStarterStock(
      buildFullInventoryForStage(intermediateState),
      intermediateState
    );
    branch2Plan = provisioned.plan;
    branch2 = {
      id: branch2Tpl.id,
      name: branch2Tpl.name,
      stage: 'CHAIN',
      dailyRent: branch2Tpl.dailyRent,
      baseFootTraffic: branch2Tpl.baseFootTraffic,
      inventory: provisioned.inventory,
    };
    updatedShops = [...updatedShops, branch2];
  }

  const mainShop = updatedShops[0];
  const opening = buildOpeningEntries(
    intermediateState,
    branch2 ?? mainShop,
    cfg.upgradeCost,
    branch2Plan,
    branch2
      ? `Расширение бизнеса до уровня «${cfg.title}» (включая открытие «${branch2.name}»)`
      : `Расширение бизнеса до уровня «${cfg.title}»`,
    state.businessCash
  );
  if (!branch2) {
    opening.entries[0] = { ...opening.entries[0], shopId: mainShop.id, shopName: mainShop.name };
  }

  return {
    ok: true,
    state: {
      ...intermediateState,
      businessCash: opening.cashEnd,
      shops: updatedShops,
      ledger: [...opening.entries.reverse(), ...state.ledger],
    },
  };
}

export function openNewBranch(state: GameState): {
  state: GameState;
  ok: boolean;
  error?: string;
} {
  if (state.stage !== 'CHAIN') {
    return { state, ok: false, error: 'Новые филиалы доступны только на этапе «Торговая сеть»' };
  }
  if (state.shops.length >= STAGE_CONFIG.CHAIN.maxShops) {
    return { state, ok: false, error: 'Открыто максимальное количество филиалов (3)' };
  }
  if (state.businessCash < NEW_BRANCH_COST) {
    return {
      state,
      ok: false,
      error: `Для открытия филиала нужно ${NEW_BRANCH_COST.toLocaleString('ru-RU')} ₽`,
    };
  }

  const tpl = BRANCH_TEMPLATES[state.shops.length];
  const provisioned = applyStarterStock(buildFullInventoryForStage(state), state);
  const newShop: Shop = {
    id: tpl.id,
    name: tpl.name,
    stage: 'CHAIN',
    dailyRent: tpl.dailyRent,
    baseFootTraffic: tpl.baseFootTraffic,
    inventory: provisioned.inventory,
  };

  const opening = buildOpeningEntries(
    state,
    newShop,
    NEW_BRANCH_COST,
    provisioned.plan,
    `Открытие нового филиала: ${newShop.name}`,
    state.businessCash
  );

  return {
    ok: true,
    state: {
      ...state,
      businessCash: opening.cashEnd,
      shops: [...state.shops, newShop],
      ledger: [...opening.entries.reverse(), ...state.ledger],
    },
  };
}

export function transferStock(
  state: GameState,
  fromShopId: string,
  toShopId: string,
  productId: string,
  quantity: number
): { state: GameState; ok: boolean; error?: string } {
  if (
    fromShopId === toShopId ||
    !Number.isFinite(quantity) ||
    !Number.isInteger(quantity) ||
    quantity <= 0
  ) {
    return {
      state,
      ok: false,
      error: 'Выберите два разных филиала и целое количество > 0',
    };
  }

  const fromShop = state.shops.find((s) => s.id === fromShopId);
  const toShop = state.shops.find((s) => s.id === toShopId);
  const product = state.catalog.find((p) => p.id === productId);
  const fromInv = fromShop?.inventory[productId];

  if (!fromShop || !toShop || !product || !fromInv || fromInv.stock < quantity) {
    return {
      state,
      ok: false,
      error: 'Недостаточно товара в магазине-отправителе',
    };
  }

  const toInv = toShop.inventory[productId] ?? {
    productId,
    stock: 0,
    retailPrice: product.baseRetailPrice,
  };

  const nextFromStock = fromInv.stock - quantity;
  const nextToStock = toInv.stock + quantity;

  const updatedShops = state.shops.map((s) => {
    if (s.id === fromShopId) {
      return {
        ...s,
        inventory: {
          ...s.inventory,
          [productId]: { ...fromInv, stock: nextFromStock },
        },
      };
    }
    if (s.id === toShopId) {
      return {
        ...s,
        inventory: {
          ...s.inventory,
          [productId]: { ...toInv, stock: nextToStock },
        },
      };
    }
    return s;
  });

  const outEntry = createEntry(state, {
    shopId: fromShop.id,
    shopName: fromShop.name,
    type: 'TRANSFER',
    source: 'MANUAL',
    productId,
    productName: product.name,
    quantity,
    unitPrice: 0,
    cashDelta: 0,
    ownerDelta: 0,
    cashAfter: state.businessCash,
    stockAfter: nextFromStock,
    comment: `Отправка ${quantity} шт. в «${toShop.name}»`,
  });
  const inEntry = createEntry(state, {
    shopId: toShop.id,
    shopName: toShop.name,
    type: 'TRANSFER',
    source: 'MANUAL',
    productId,
    productName: product.name,
    quantity,
    unitPrice: 0,
    cashDelta: 0,
    ownerDelta: 0,
    cashAfter: state.businessCash,
    stockAfter: nextToStock,
    comment: `Приём ${quantity} шт. из «${fromShop.name}»`,
  });

  return {
    ok: true,
    state: {
      ...state,
      shops: updatedShops,
      ledger: [inEntry, outEntry, ...state.ledger],
    },
  };
}

export function resetDemandAdaptation(state: GameState): GameState {
  const resetMultipliers: Record<string, number> = {};
  for (const item of state.catalog) {
    resetMultipliers[item.id] = 1.0;
  }

  return {
    ...state,
    adaptation: {
      multipliers: resetMultipliers,
      history: [],
    },
  };
}

function applyDailyAdaptationForDay(
  adaptation: GameState['adaptation'],
  unlockedProducts: ProductCatalogItem[],
  shops: Shop[],
  day: number,
  dailySold: Record<string, number>,
  dailyMissed: Record<string, number>
): GameState['adaptation'] {
  const nextMultipliers = { ...adaptation.multipliers };
  const newLogs: AdaptationChangeLog[] = [];

  for (const product of unlockedProducts) {
    const oldMult = nextMultipliers[product.id] ?? 1.0;
    const missed = dailyMissed[product.id] ?? 0;
    const sold = dailySold[product.id] ?? 0;

    let priceSum = 0;
    let shopCount = 0;
    for (const shop of shops) {
      const inv = shop.inventory[product.id];
      if (inv) {
        priceSum += inv.retailPrice;
        shopCount += 1;
      }
    }
    const avgRetail = shopCount > 0 ? priceSum / shopCount : product.baseRetailPrice;
    const markupRatio = avgRetail / product.baseRetailPrice;

    let delta = 0;
    let reason = '';

    if (missed > 0) {
      delta = -Math.min(0.12, missed * 0.03);
      reason = `Дефицит на полке: ${missed} упущенных продаж за день`;
    } else if (markupRatio > 1.25) {
      delta = -0.04;
      reason = `Завышенная наценка (+${Math.round((markupRatio - 1) * 100)}% к рынку)`;
    } else if (sold >= 10) {
      delta = 0.03;
      reason = `Высокий спрос: продано ${sold} шт. без дефицита`;
    } else if (markupRatio <= 1.15 && oldMult < 1.0) {
      delta = 0.02;
      reason = 'Восстановление спроса при стабильном наличии и умеренной цене';
    }

    if (delta !== 0) {
      const newMult = Number(clamp(oldMult + delta, 0.4, 1.8).toFixed(2));
      if (newMult !== oldMult) {
        nextMultipliers[product.id] = newMult;
        newLogs.push({
          day,
          productId: product.id,
          productName: product.name,
          oldMultiplier: oldMult,
          newMultiplier: newMult,
          reason,
        });
      }
    }
  }

  if (newLogs.length === 0) return adaptation;

  return {
    multipliers: nextMultipliers,
    history: [...newLogs, ...adaptation.history].slice(0, 100),
  };
}

export function simulateDays(
  initialState: GameState,
  daysCount: number,
  rng: () => number = Math.random
): GameState {
  if (!Number.isFinite(daysCount) || daysCount <= 0) return initialState;

  const unlockedProducts = initialState.catalog.filter((p) =>
    isProductUnlocked(p, initialState.stage)
  );
  if (unlockedProducts.length === 0) return initialState;

  // Рабочая копия магазинов для O(N) симуляции без квадратичного копирования массива журнала
  const workingShops: Shop[] = initialState.shops.map((shop) => {
    const clonedInventory: Shop['inventory'] = {};
    for (const [id, item] of Object.entries(shop.inventory)) {
      clonedInventory[id] = { ...item };
    }
    return {
      ...shop,
      inventory: clonedInventory,
    };
  });

  let day = initialState.day;
  let businessCash = initialState.businessCash;
  let reputation = initialState.reputation;
  let adaptation = initialState.adaptation;
  const newEntries: LedgerEntry[] = [];
  const batchTimestamp = new Date().toISOString();
  let seq = initialState.ledger.length + 1;

  const pushEntry = (
    params: Omit<LedgerEntry, 'id' | 'day' | 'timestamp'>
  ) => {
    newEntries.push({
      id: `op_${day}_${seq++}_${Math.random().toString(36).slice(2, 6)}`,
      day,
      timestamp: batchTimestamp,
      ...params,
    });
  };

  for (let d = 0; d < daysCount; d++) {
    day += 1;

    const dailySold: Record<string, number> = {};
    const dailyMissed: Record<string, number> = {};

    const weights = unlockedProducts.map(
      (p) => adaptation.multipliers[p.id] ?? 1.0
    );
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);

    for (const shop of workingShops) {
      // 1. Поток покупателей за день
      const reputationFactor = 0.65 + (reputation / 100) * 0.75;
      const variance = 0.85 + rng() * 0.3;
      const visitors = Math.max(
        3,
        Math.round(shop.baseFootTraffic * reputationFactor * variance)
      );

      for (let v = 0; v < visitors; v++) {
        let roll = rng() * totalWeight;
        let chosen = unlockedProducts[0];
        for (let i = 0; i < unlockedProducts.length; i++) {
          roll -= weights[i];
          if (roll <= 0) {
            chosen = unlockedProducts[i];
            break;
          }
        }

        let inv = shop.inventory[chosen.id];
        if (!inv) {
          inv = {
            productId: chosen.id,
            stock: 0,
            retailPrice: chosen.baseRetailPrice,
          };
          shop.inventory[chosen.id] = inv;
        }

        const priceRatio = inv.retailPrice / chosen.baseRetailPrice;
        if (priceRatio > 1.55) {
          reputation = clamp(Number((reputation - 0.15).toFixed(2)), 0, 100);
          continue;
        }

        const buyProbability = clamp(1.12 - (priceRatio - 1) * 1.05, 0.25, 0.96);
        if (rng() > buyProbability) continue;

        const desiredQty = rng() > 0.78 ? 2 : 1;

        if (inv.stock > 0) {
          const actualQty = Math.min(desiredQty, inv.stock);
          const revenue = inv.retailPrice * actualQty;
          businessCash += revenue;
          inv.stock -= actualQty;
          reputation = clamp(Number((reputation + 0.12).toFixed(2)), 0, 100);
          dailySold[chosen.id] = (dailySold[chosen.id] ?? 0) + actualQty;

          pushEntry({
            shopId: shop.id,
            shopName: shop.name,
            type: 'SALE',
            source: 'SIMULATION',
            productId: chosen.id,
            productName: chosen.name,
            quantity: actualQty,
            unitPrice: inv.retailPrice,
            cashDelta: revenue,
            ownerDelta: 0,
            cashAfter: businessCash,
            stockAfter: inv.stock,
            comment: `Продажа ${actualQty} шт. по ${inv.retailPrice} ₽`,
          });
        } else {
          reputation = clamp(Number((reputation - 0.5).toFixed(2)), 0, 100);
          dailyMissed[chosen.id] = (dailyMissed[chosen.id] ?? 0) + 1;

          pushEntry({
            shopId: shop.id,
            shopName: shop.name,
            type: 'MISSED_SALE',
            source: 'SIMULATION',
            productId: chosen.id,
            productName: chosen.name,
            quantity: desiredQty,
            unitPrice: inv.retailPrice,
            cashDelta: 0,
            ownerDelta: 0,
            cashAfter: businessCash,
            stockAfter: 0,
            comment: `Упущенный спрос: «${chosen.name}» отсутствует на полке`,
          });
        }
      }

      // 2. Проверка правил автоматизации закупок
      for (const rule of initialState.rules) {
        if (!rule.enabled) continue;
        if (rule.shopId !== 'ALL' && rule.shopId !== shop.id) continue;

        for (const product of unlockedProducts) {
          if (rule.productId !== 'ALL' && rule.productId !== product.id) continue;

          let inv = shop.inventory[product.id];
          const stock = inv?.stock ?? 0;

          if (stock < rule.minStockThreshold) {
            const { unitCost } = getUnitPurchaseCost(
              product,
              rule.orderQuantity,
              initialState.stage
            );
            const totalCost = unitCost * rule.orderQuantity;

            if (
              Number.isInteger(rule.orderQuantity) &&
              rule.orderQuantity > 0 &&
              businessCash - totalCost >= rule.minCashReserve
            ) {
              businessCash -= totalCost;
              const nextStock = stock + rule.orderQuantity;
              if (inv) {
                inv.stock = nextStock;
              } else {
                inv = {
                  productId: product.id,
                  stock: nextStock,
                  retailPrice: product.baseRetailPrice,
                };
                shop.inventory[product.id] = inv;
              }

              pushEntry({
                shopId: shop.id,
                shopName: shop.name,
                type: 'PURCHASE',
                source: 'AUTO_RULE',
                productId: product.id,
                productName: product.name,
                quantity: rule.orderQuantity,
                unitPrice: unitCost,
                cashDelta: -totalCost,
                ownerDelta: 0,
                cashAfter: businessCash,
                stockAfter: nextStock,
                ruleId: rule.id,
                comment: `Автозакупка: остаток ${stock} шт. < порога ${rule.minStockThreshold} шт. (резерв ${rule.minCashReserve} ₽ соблюдён)`,
              });
            } else {
              pushEntry({
                shopId: shop.id,
                shopName: shop.name,
                type: 'AUTO_SKIPPED',
                source: 'AUTO_RULE',
                productId: product.id,
                productName: product.name,
                quantity: rule.orderQuantity,
                unitPrice: unitCost,
                cashDelta: 0,
                ownerDelta: 0,
                cashAfter: businessCash,
                stockAfter: stock,
                ruleId: rule.id,
                comment: `Автозакупка отменена: нужно ${totalCost} ₽ + резерв ${rule.minCashReserve} ₽, в кассе ${businessCash} ₽`,
              });
            }
          }
        }
      }

      // 3. Списание ежедневной аренды точки (OPEX)
      const rentPaid = Math.min(businessCash, shop.dailyRent);
      businessCash -= rentPaid;
      const isPartialRent = rentPaid < shop.dailyRent;

      if (isPartialRent) {
        reputation = clamp(Number((reputation - 2).toFixed(2)), 0, 100);
      }

      pushEntry({
        shopId: shop.id,
        shopName: shop.name,
        type: 'OPEX',
        source: 'SIMULATION',
        quantity: 1,
        unitPrice: shop.dailyRent,
        cashDelta: -rentPaid,
        ownerDelta: 0,
        cashAfter: businessCash,
        comment: isPartialRent
          ? `Частичная оплата аренды (${rentPaid} из ${shop.dailyRent} ₽ — нехватка в кассе)`
          : `Ежедневная аренда и содержание точки (${shop.dailyRent} ₽)`,
      });
    }

    // 4. Адаптация коэффициентов спроса по итогам дня
    adaptation = applyDailyAdaptationForDay(
      adaptation,
      unlockedProducts,
      workingShops,
      day,
      dailySold,
      dailyMissed
    );
  }

  newEntries.reverse();

  return {
    ...initialState,
    day,
    businessCash,
    reputation,
    shops: workingShops,
    adaptation,
    ledger:
      newEntries.length > 0
        ? [...newEntries, ...initialState.ledger]
        : initialState.ledger,
  };
}

export interface LedgerReconciliation {
  initialCash: number;
  revenue: number;
  purchases: number;
  opex: number;
  upgrades: number;
  totalExpenses: number;
  netProfit: number;
  ownerDraws: number;
  ownerInvested: number;
  expectedBusinessCash: number;
  actualBusinessCash: number;
  cashDiscrepancy: number;
  ownerDiscrepancy: number;
  missedSalesCount: number;
  autoSkippedCount: number;
  isBalanced: boolean;
}

export function reconcileLedger(state: GameState): LedgerReconciliation {
  let revenue = 0;
  let purchases = 0;
  let opex = 0;
  let upgrades = 0;
  let ownerDraws = 0;
  let ownerInvested = 0;
  let missedSalesCount = 0;
  let autoSkippedCount = 0;

  for (const op of state.ledger) {
    switch (op.type) {
      case 'SALE':
        revenue += op.cashDelta;
        break;
      case 'PURCHASE':
        purchases += Math.abs(op.cashDelta);
        break;
      case 'OPEX':
        opex += Math.abs(op.cashDelta);
        break;
      case 'UPGRADE':
        upgrades += Math.abs(op.cashDelta);
        break;
      case 'OWNER_DRAW':
        ownerDraws += op.ownerDelta;
        break;
      case 'OWNER_INVEST':
        ownerInvested += op.cashDelta;
        break;
      case 'MISSED_SALE':
        missedSalesCount += 1;
        break;
      case 'AUTO_SKIPPED':
        autoSkippedCount += 1;
        break;
    }
  }

  const totalExpenses = purchases + opex + upgrades;
  const netProfit = revenue - totalExpenses;
  const expectedBusinessCash =
    state.initialCash + revenue - totalExpenses - ownerDraws + ownerInvested;
  const cashDiscrepancy = state.businessCash - expectedBusinessCash;
  const ownerDiscrepancy = state.ownerWithdrawn - (ownerDraws - ownerInvested);

  return {
    initialCash: state.initialCash,
    revenue,
    purchases,
    opex,
    upgrades,
    totalExpenses,
    netProfit,
    ownerDraws,
    ownerInvested,
    expectedBusinessCash,
    actualBusinessCash: state.businessCash,
    cashDiscrepancy,
    ownerDiscrepancy,
    missedSalesCount,
    autoSkippedCount,
    isBalanced: cashDiscrepancy === 0 && ownerDiscrepancy === 0,
  };
}
