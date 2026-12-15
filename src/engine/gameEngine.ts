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
  customComment?: string
): { state: GameState; ok: boolean; error?: string } {
  const shop = state.shops.find((s) => s.id === shopId);
  const product = state.catalog.find((p) => p.id === productId);

  if (!shop || !product || quantity <= 0 || !Number.isInteger(quantity)) {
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
      error: `Недостаточно денег в кассе: нужно ${totalCost} ₽, доступно ${state.businessCash} ₽`,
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

  if (!shop || !product || !inv || quantity <= 0 || !Number.isInteger(quantity)) {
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
  if (newPrice <= 0) return state;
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
            retailPrice: Math.round(newPrice),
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
  if (amount <= 0 || amount > state.businessCash) {
    return {
      state,
      ok: false,
      error: 'Недостаточно средств в кассе бизнеса для вывода',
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

  // При переходе в торговую сеть автоматически открываем 2-й филиал
  if (nextStage === 'CHAIN' && updatedShops.length < 2) {
    const branch2Tpl = BRANCH_TEMPLATES[1];
    updatedShops = [
      ...updatedShops,
      {
        id: branch2Tpl.id,
        name: branch2Tpl.name,
        stage: 'CHAIN',
        dailyRent: branch2Tpl.dailyRent,
        baseFootTraffic: branch2Tpl.baseFootTraffic,
        inventory: buildFullInventoryForStage(intermediateState),
      },
    ];
  }

  const mainShop = updatedShops[0];
  const entry = createEntry(intermediateState, {
    shopId: mainShop.id,
    shopName: mainShop.name,
    type: 'UPGRADE',
    source: 'MANUAL',
    quantity: 1,
    unitPrice: cfg.upgradeCost,
    cashDelta: -cfg.upgradeCost,
    ownerDelta: 0,
    cashAfter: nextCash,
    comment: `Расширение бизнеса до уровня «${cfg.title}»`,
  });

  return {
    ok: true,
    state: {
      ...intermediateState,
      shops: updatedShops,
      ledger: [entry, ...state.ledger],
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
  const nextCash = state.businessCash - NEW_BRANCH_COST;
  const newShop: Shop = {
    id: tpl.id,
    name: tpl.name,
    stage: 'CHAIN',
    dailyRent: tpl.dailyRent,
    baseFootTraffic: tpl.baseFootTraffic,
    inventory: buildFullInventoryForStage(state),
  };

  const entry = createEntry(state, {
    shopId: newShop.id,
    shopName: newShop.name,
    type: 'UPGRADE',
    source: 'MANUAL',
    quantity: 1,
    unitPrice: NEW_BRANCH_COST,
    cashDelta: -NEW_BRANCH_COST,
    ownerDelta: 0,
    cashAfter: nextCash,
    comment: `Открытие нового филиала: ${newShop.name}`,
  });

  return {
    ok: true,
    state: {
      ...state,
      businessCash: nextCash,
      shops: [...state.shops, newShop],
      ledger: [entry, ...state.ledger],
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
  if (fromShopId === toShopId || quantity <= 0) {
    return { state, ok: false, error: 'Выберите два разных филиала и количество > 0' };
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

  const entry = createEntry(state, {
    shopId: toShop.id,
    shopName: toShop.name,
    type: 'PURCHASE',
    source: 'MANUAL',
    productId,
    productName: product.name,
    quantity,
    unitPrice: 0,
    cashDelta: 0,
    ownerDelta: 0,
    cashAfter: state.businessCash,
    stockAfter: nextToStock,
    comment: `Перемещение ${quantity} шт. из «${fromShop.name}» в «${toShop.name}»`,
  });

  return {
    ok: true,
    state: {
      ...state,
      shops: updatedShops,
      ledger: [entry, ...state.ledger],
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

function runAutomationForShop(state: GameState, shop: Shop): GameState {
  let current = state;

  for (const rule of current.rules) {
    if (!rule.enabled) continue;
    if (rule.shopId !== 'ALL' && rule.shopId !== shop.id) continue;

    const targetProducts = current.catalog.filter(
      (p) =>
        isProductUnlocked(p, current.stage) &&
        (rule.productId === 'ALL' || rule.productId === p.id)
    );

    for (const product of targetProducts) {
      const freshShop = current.shops.find((s) => s.id === shop.id);
      const stock = freshShop?.inventory[product.id]?.stock ?? 0;

      if (stock < rule.minStockThreshold) {
        const { unitCost } = getUnitPurchaseCost(
          product,
          rule.orderQuantity,
          current.stage
        );
        const totalCost = unitCost * rule.orderQuantity;

        if (current.businessCash - totalCost >= rule.minCashReserve) {
          const res = buyStock(
            current,
            shop.id,
            product.id,
            rule.orderQuantity,
            'AUTO_RULE',
            `Автозакупка: остаток ${stock} шт. < порога ${rule.minStockThreshold} шт. (резерв ${rule.minCashReserve} ₽ соблюдён)`
          );
          if (res.ok) {
            current = res.state;
          }
        } else {
          const skipEntry = createEntry(current, {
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
            cashAfter: current.businessCash,
            stockAfter: stock,
            comment: `Автозакупка отменена: нужно ${totalCost} ₽ + резерв ${rule.minCashReserve} ₽, в кассе ${current.businessCash} ₽`,
          });
          current = {
            ...current,
            ledger: [skipEntry, ...current.ledger],
          };
        }
      }
    }
  }

  return current;
}

function applyDailyAdaptation(
  state: GameState,
  dailySold: Record<string, number>,
  dailyMissed: Record<string, number>
): GameState {
  const nextMultipliers = { ...state.adaptation.multipliers };
  const newLogs: AdaptationChangeLog[] = [];

  for (const product of state.catalog) {
    if (!isProductUnlocked(product, state.stage)) continue;

    const oldMult = nextMultipliers[product.id] ?? 1.0;
    const missed = dailyMissed[product.id] ?? 0;
    const sold = dailySold[product.id] ?? 0;

    // Средняя наценка по открытым магазинам
    let priceSum = 0;
    let shopCount = 0;
    for (const shop of state.shops) {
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
          day: state.day,
          productId: product.id,
          productName: product.name,
          oldMultiplier: oldMult,
          newMultiplier: newMult,
          reason,
        });
      }
    }
  }

  return {
    ...state,
    adaptation: {
      multipliers: nextMultipliers,
      history: [...newLogs, ...state.adaptation.history].slice(0, 100),
    },
  };
}

export function simulateDays(
  initialState: GameState,
  daysCount: number,
  rng: () => number = Math.random
): GameState {
  let current = initialState;

  for (let d = 0; d < daysCount; d++) {
    current = {
      ...current,
      day: current.day + 1,
    };

    const dailySold: Record<string, number> = {};
    const dailyMissed: Record<string, number> = {};

    const unlockedProducts = current.catalog.filter((p) =>
      isProductUnlocked(p, current.stage)
    );

    for (const shop of current.shops) {
      // 1. Поток покупателей за день
      const reputationFactor = 0.65 + (current.reputation / 100) * 0.75;
      const variance = 0.85 + rng() * 0.3;
      const visitors = Math.max(
        3,
        Math.round(shop.baseFootTraffic * reputationFactor * variance)
      );

      const weights = unlockedProducts.map(
        (p) => current.adaptation.multipliers[p.id] ?? 1.0
      );
      const totalWeight = weights.reduce((acc, w) => acc + w, 0);

      for (let v = 0; v < visitors; v++) {
        // Выбор товара пропорционально коэффициентам адаптации спроса
        let roll = rng() * totalWeight;
        let chosen = unlockedProducts[0];
        for (let i = 0; i < unlockedProducts.length; i++) {
          roll -= weights[i];
          if (roll <= 0) {
            chosen = unlockedProducts[i];
            break;
          }
        }

        const freshShop = current.shops.find((s) => s.id === shop.id)!;
        const inv = freshShop.inventory[chosen.id] ?? {
          productId: chosen.id,
          stock: 0,
          retailPrice: chosen.baseRetailPrice,
        };

        const priceRatio = inv.retailPrice / chosen.baseRetailPrice;
        if (priceRatio > 1.55) {
          current = {
            ...current,
            reputation: clamp(Number((current.reputation - 0.15).toFixed(2)), 0, 100),
          };
          continue;
        }

        const buyProbability = clamp(1.12 - (priceRatio - 1) * 1.05, 0.25, 0.96);
        if (rng() > buyProbability) continue;

        const desiredQty = rng() > 0.78 ? 2 : 1;

        if (inv.stock > 0) {
          const actualQty = Math.min(desiredQty, inv.stock);
          const saleRes = sellStock(
            current,
            shop.id,
            chosen.id,
            actualQty,
            'SIMULATION'
          );
          if (saleRes.ok) {
            current = {
              ...saleRes.state,
              reputation: clamp(Number((saleRes.state.reputation + 0.12).toFixed(2)), 0, 100),
            };
            dailySold[chosen.id] = (dailySold[chosen.id] ?? 0) + actualQty;
          }
        } else {
          // Товар закончился — фиксируем упущенный спрос
          const missedEntry = createEntry(current, {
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
            cashAfter: current.businessCash,
            stockAfter: 0,
            comment: `Упущенный спрос: «${chosen.name}» отсутствует на полке`,
          });

          current = {
            ...current,
            reputation: clamp(Number((current.reputation - 0.5).toFixed(2)), 0, 100),
            ledger: [missedEntry, ...current.ledger],
          };
          dailyMissed[chosen.id] = (dailyMissed[chosen.id] ?? 0) + 1;
        }
      }

      // 2. Проверка правил автоматизации закупок
      current = runAutomationForShop(current, shop);

      // 3. Списание ежедневной аренды точки (OPEX)
      const latestShop = current.shops.find((s) => s.id === shop.id)!;
      const rentPaid = Math.min(current.businessCash, latestShop.dailyRent);
      const nextCashAfterRent = current.businessCash - rentPaid;
      const isPartialRent = rentPaid < latestShop.dailyRent;

      const opexEntry = createEntry(current, {
        shopId: latestShop.id,
        shopName: latestShop.name,
        type: 'OPEX',
        source: 'SIMULATION',
        quantity: 1,
        unitPrice: latestShop.dailyRent,
        cashDelta: -rentPaid,
        ownerDelta: 0,
        cashAfter: nextCashAfterRent,
        comment: isPartialRent
          ? `Частичная оплата аренды (${rentPaid} из ${latestShop.dailyRent} ₽ — нехватка в кассе)`
          : `Ежедневная аренда и содержание точки (${latestShop.dailyRent} ₽)`,
      });

      current = {
        ...current,
        businessCash: nextCashAfterRent,
        reputation: isPartialRent
          ? clamp(Number((current.reputation - 2).toFixed(2)), 0, 100)
          : current.reputation,
        ledger: [opexEntry, ...current.ledger],
      };
    }

    // 4. Адаптация коэффициентов спроса по итогам дня (влияет только на будущие дни)
    current = applyDailyAdaptation(current, dailySold, dailyMissed);
  }

  return current;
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
    state.initialCash + revenue - totalExpenses - ownerDraws;
  const cashDiscrepancy = state.businessCash - expectedBusinessCash;
  const ownerDiscrepancy = state.ownerWithdrawn - ownerDraws;

  return {
    initialCash: state.initialCash,
    revenue,
    purchases,
    opex,
    upgrades,
    totalExpenses,
    netProfit,
    ownerDraws,
    expectedBusinessCash,
    actualBusinessCash: state.businessCash,
    cashDiscrepancy,
    ownerDiscrepancy,
    missedSalesCount,
    autoSkippedCount,
    isBalanced: cashDiscrepancy === 0 && ownerDiscrepancy === 0,
  };
}
