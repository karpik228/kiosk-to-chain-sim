import { describe, expect, it } from 'vitest';
import {
  buyStock,
  canUpgradeBusiness,
  investFromOwner,
  openNewBranch,
  reconcileLedger,
  resetDemandAdaptation,
  sellStock,
  simulateDays,
  transferStock,
  upgradeBusiness,
  withdrawToOwner,
} from '../engine/gameEngine';
import { createInitialState, NEW_BRANCH_COST } from '../engine/initialData';
import {
  buildDailySeries,
  getRuleStats,
  isBankrupt,
  ledgerToCsv,
  summarizeEntries,
} from '../engine/analytics';
import { decodeSave, encodeSave } from '../engine/storage';

describe('Экономика, автоматизация и адаптация бизнеса', () => {
  it('стартовое состояние сходится по журналу операций без расхождений', () => {
    const state = createInitialState();
    const audit = reconcileLedger(state);

    expect(state.businessCash).toBe(8460);
    expect(state.ownerWithdrawn).toBe(0);
    expect(audit.isBalanced).toBe(true);
    expect(audit.cashDiscrepancy).toBe(0);
  });

  it('корректно проводит закупку и отклоняет заказ при нехватке денег', () => {
    const state = createInitialState();

    // Успешная закупка 10 бутылок воды по 20 ₽ = 200 ₽
    const okRes = buyStock(state, 'shop_1', 'water', 10);
    expect(okRes.ok).toBe(true);
    expect(okRes.state.businessCash).toBe(8260);
    expect(okRes.state.shops[0].inventory.water.stock).toBe(25);

    // Попытка закупить 1000 батончиков (35 000 ₽ при кассе 8 260 ₽)
    const failRes = buyStock(okRes.state, 'shop_1', 'chocolate', 1000);
    expect(failRes.ok).toBe(false);
    expect(failRes.error).toContain('Недостаточно денег');
    expect(failRes.state.businessCash).toBe(8260);
  });

  it('проводит продажу и запрещает продавать товар, которого нет в наличии', () => {
    const state = createInitialState();

    // В наличии 8 пачек чипсов по 115 ₽
    const sellOk = sellStock(state, 'shop_1', 'chips', 8);
    expect(sellOk.ok).toBe(true);
    expect(sellOk.state.shops[0].inventory.chips.stock).toBe(0);
    expect(sellOk.state.businessCash).toBe(8460 + 8 * 115);

    // Попытка продать ещё 1 пачку при нулевом остатке
    const sellFail = sellStock(sellOk.state, 'shop_1', 'chips', 1);
    expect(sellFail.ok).toBe(false);
    expect(sellFail.error).toContain('в наличии только 0 шт.');
  });

  it('отдельно учитывает деньги, забранные игроком, и сохраняет баланс сверки', () => {
    let state = createInitialState();
    state = sellStock(state, 'shop_1', 'coffee', 5).state; // +550 ₽

    const drawRes = withdrawToOwner(state, 2000);
    expect(drawRes.ok).toBe(true);
    expect(drawRes.state.ownerWithdrawn).toBe(2000);
    expect(drawRes.state.businessCash).toBe(8460 + 550 - 2000);

    const audit = reconcileLedger(drawRes.state);
    expect(audit.isBalanced).toBe(true);
    expect(audit.ownerDraws).toBe(2000);
    expect(audit.cashDiscrepancy).toBe(0);
  });

  it('выполняет правило автозакупки и пропускает его при нехватке резерва', () => {
    let state = createInitialState();
    // Снижаем остаток воды до 2 шт. (порог в стартовом правиле = 6 шт.)
    state = sellStock(state, 'shop_1', 'water', 13).state;
    expect(state.shops[0].inventory.water.stock).toBe(2);

    // Симулируем 1 день — должно сработать правило автозакупки воды
    const afterDay = simulateDays(state, 1, () => 0.5);
    const autoOp = afterDay.ledger.find(
      (op) => op.type === 'PURCHASE' && op.source === 'AUTO_RULE'
    );
    expect(autoOp).toBeDefined();

    // Теперь забираем почти все деньги из кассы, чтобы резерв 1500 ₽ не позволил сделать автозакупку
    let lowCashState = createInitialState();
    lowCashState = sellStock(lowCashState, 'shop_1', 'water', 14).state; // остаток 1 шт.
    lowCashState = withdrawToOwner(
      lowCashState,
      lowCashState.businessCash - 1600
    ).state; // в кассе 1600 ₽, заказ 15*20=300 ₽ нарушит резерв 1500 ₽

    const afterLowCashDay = simulateDays(lowCashState, 1, () => 0.99);
    const skippedOp = afterLowCashDay.ledger.find(
      (op) => op.type === 'AUTO_SKIPPED'
    );
    expect(skippedOp).toBeDefined();
  });

  it('адаптирует коэффициенты спроса при дефиците без изменения прошлых записей и сбрасывает их', () => {
    let state = createInitialState();
    // Выкупаем весь кофе в ноль, чтобы покупатели в симуляции наткнулись на пустую полку
    state = sellStock(state, 'shop_1', 'coffee', 10).state;
    const ledgerCountBefore = state.ledger.length;

    // Прогоняем 3 дня с дефицитом кофе
    const adaptedState = simulateDays(state, 3, () => 0.35);
    expect(adaptedState.adaptation.multipliers.coffee).toBeLessThan(1.0);
    expect(adaptedState.adaptation.history.length).toBeGreaterThan(0);

    // Сброс адаптации возвращает коэффициенты к 1.00, но не удаляет историю операций
    const historyLength = adaptedState.ledger.length;
    expect(historyLength).toBeGreaterThan(ledgerCountBefore);

    const resetState = resetDemandAdaptation(adaptedState);
    expect(resetState.adaptation.multipliers.coffee).toBe(1.0);
    expect(resetState.adaptation.history).toHaveLength(0);
    expect(resetState.ledger).toHaveLength(historyLength);
  });

  it('проводит бизнес от ларька к минимаркету и торговой сети с перемещением товаров', () => {
    let state = createInitialState();

    // Выполняем условия перехода в Минимаркет (касса >= 35 000, выручка >= 50 000, лояльность >= 60)
    state = {
      ...state,
      businessCash: 60000,
      reputation: 65,
      ledger: [
        {
          id: 'op_boost_rev',
          day: 1,
          timestamp: new Date().toISOString(),
          shopId: 'shop_1',
          shopName: 'Ларёк «У остановки»',
          type: 'SALE',
          source: 'MANUAL',
          quantity: 1,
          unitPrice: 55000,
          cashDelta: 55000,
          ownerDelta: 0,
          cashAfter: 60000,
          comment: 'Тестовая выручка',
        },
        ...state.ledger,
      ],
    };

    expect(canUpgradeBusiness(state).canUpgrade).toBe(true);
    const toMini = upgradeBusiness(state);
    expect(toMini.ok).toBe(true);
    expect(toMini.state.stage).toBe('MINIMARKET');

    // Проверяем оптовую скидку 10% на 20 шт. сэндвичей (95 -> 86 ₽)
    const bulkBuy = buyStock(toMini.state, 'shop_1', 'sandwich', 20);
    expect(bulkBuy.ok).toBe(true);
    expect(bulkBuy.state.shops[0].inventory.sandwich.stock).toBe(20);

    // Переходим в Торговую сеть
    const readyForChain = {
      ...bulkBuy.state,
      businessCash: 150000,
      reputation: 80,
      ledger: [
        {
          id: 'op_boost_chain',
          day: 2,
          timestamp: new Date().toISOString(),
          shopId: 'shop_1',
          shopName: 'Минимаркет «Центральный»',
          type: 'SALE' as const,
          source: 'MANUAL' as const,
          quantity: 1,
          unitPrice: 160000,
          cashDelta: 160000,
          ownerDelta: 0,
          cashAfter: 150000,
          comment: 'Тестовая выручка для сети',
        },
        ...bulkBuy.state.ledger,
      ],
    };

    const toChain = upgradeBusiness(readyForChain);
    expect(toChain.ok).toBe(true);
    expect(toChain.state.stage).toBe('CHAIN');
    expect(toChain.state.shops).toHaveLength(2);

    // Открываем 3-й филиал и перемещаем туда 5 сэндвичей из 1-го магазина
    const withBranch3 = openNewBranch(toChain.state);
    expect(withBranch3.ok).toBe(true);
    expect(withBranch3.state.shops).toHaveLength(3);

    // Новый филиал получает стартовую поставку, а вся стоимость открытия списана ровно один раз
    const openingEntries = withBranch3.state.ledger.slice(
      0,
      withBranch3.state.ledger.length - toChain.state.ledger.length
    );
    expect(withBranch3.state.shops[2].inventory.water.stock).toBe(12);
    expect(openingEntries.reduce((sum, e) => sum + e.cashDelta, 0)).toBe(-NEW_BRANCH_COST);
    expect(withBranch3.state.businessCash).toBe(toChain.state.businessCash - NEW_BRANCH_COST);

    const moved = transferStock(
      withBranch3.state,
      'shop_1',
      'shop_3',
      'sandwich',
      5
    );
    expect(moved.ok).toBe(true);
    expect(moved.state.shops[0].inventory.sandwich.stock).toBe(15);
    expect(moved.state.shops[2].inventory.sandwich.stock).toBe(12 + 5);

    // Перемещение пишет две записи (отправка и приём) и не двигает деньги
    const [inEntry, outEntry] = moved.state.ledger;
    expect(inEntry.type).toBe('TRANSFER');
    expect(outEntry.type).toBe('TRANSFER');
    expect(inEntry.shopId).toBe('shop_3');
    expect(outEntry.shopId).toBe('shop_1');
    expect(outEntry.stockAfter).toBe(15);
    expect(inEntry.stockAfter).toBe(17);
    expect(moved.state.businessCash).toBe(withBranch3.state.businessCash);
  });

  it('сохраняет нулевое расхождение сверки после симуляции 30 игровых дней', () => {
    let state = createInitialState();
    // Пополняем ассортимент для длинной симуляции
    state = buyStock(state, 'shop_1', 'water', 40).state;
    state = buyStock(state, 'shop_1', 'coffee', 30).state;
    state = buyStock(state, 'shop_1', 'chips', 25).state;
    state = buyStock(state, 'shop_1', 'chocolate', 30).state;

    // Детерминированный генератор случайных чисел
    let seed = 42;
    const deterministicRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const after30Days = simulateDays(state, 30, deterministicRng);
    const audit = reconcileLedger(after30Days);

    expect(after30Days.day).toBe(31);
    expect(after30Days.ledger.length).toBeGreaterThan(200);
    expect(audit.isBalanced).toBe(true);
    expect(audit.cashDiscrepancy).toBe(0);
    expect(audit.ownerDiscrepancy).toBe(0);
  });
});

function seededRng(seed = 42) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

function stockedState() {
  let state = createInitialState();
  state = buyStock(state, 'shop_1', 'water', 40).state;
  state = buyStock(state, 'shop_1', 'coffee', 30).state;
  state = buyStock(state, 'shop_1', 'chips', 25).state;
  state = buyStock(state, 'shop_1', 'chocolate', 30).state;
  return state;
}

describe('Деньги владельца, аналитика и сохранение', () => {
  it('возврат денег владельцем в кассу сходится со сверкой', () => {
    let state = createInitialState();
    state = withdrawToOwner(state, 2000).state;
    const back = investFromOwner(state, 500);

    expect(back.ok).toBe(true);
    expect(back.state.businessCash).toBe(8460 - 2000 + 500);
    expect(back.state.ownerWithdrawn).toBe(1500);

    const audit = reconcileLedger(back.state);
    expect(audit.isBalanced).toBe(true);
    expect(audit.ownerInvested).toBe(500);

    const tooMuch = investFromOwner(back.state, 5000);
    expect(tooMuch.ok).toBe(false);
    expect(tooMuch.state.businessCash).toBe(back.state.businessCash);
  });

  it('понятно объясняет нехватку денег при закупке и не меняет баланс', () => {
    const state = createInitialState();
    const res = buyStock(state, 'shop_1', 'sandwich', 1);
    // Сэндвич доступен только в минимаркете
    expect(res.ok).toBe(false);

    const big = buyStock(state, 'shop_1', 'water', 5000);
    expect(big.ok).toBe(false);
    expect(big.error).toContain('Не хватает');
    expect(big.state).toBe(state);
  });

  it('итоги периода и ряд по дням совпадают с журналом и сверкой', () => {
    const after = simulateDays(stockedState(), 30, seededRng());
    const audit = reconcileLedger(after);
    const summary = summarizeEntries(after.ledger);
    const series = buildDailySeries(after.ledger);

    expect(summary.revenue).toBe(audit.revenue);
    expect(summary.expenses).toBe(audit.totalExpenses);
    expect(summary.net).toBe(audit.netProfit);
    expect(series[series.length - 1].cashEnd).toBe(after.businessCash);
    expect(series.reduce((sum, p) => sum + p.revenue, 0)).toBe(audit.revenue);
  });

  it('считает срабатывания правила автоматизации по записям журнала', () => {
    const after = simulateDays(stockedState(), 30, seededRng(7));
    const rule = after.rules[0];
    const stats = getRuleStats(after.ledger, rule.id);
    const direct = after.ledger.filter((e) => e.ruleId === rule.id && e.type === 'PURCHASE');

    expect(stats.fired).toBe(direct.length);
    expect(stats.spent).toBe(direct.reduce((sum, e) => sum - e.cashDelta, 0));
    expect(after.ledger.filter((e) => e.source === 'AUTO_RULE').every((e) => e.ruleId)).toBe(true);
  });

  it('сжатое сохранение восстанавливает состояние без потерь и занимает меньше места', async () => {
    const after = simulateDays(stockedState(), 30, seededRng());
    const encoded = await encodeSave(after);
    const decoded = await decodeSave(encoded);

    expect(decoded).toEqual(after);
    expect(encoded.length).toBeLessThan(JSON.stringify(after).length / 3);
    expect(await decodeSave('это не сохранение')).toBeNull();
  });

  it('распознаёт тупик: денег нет и продавать нечего', () => {
    const state = createInitialState();
    expect(isBankrupt(state)).toBe(false);

    const broke = {
      ...state,
      businessCash: 0,
      shops: state.shops.map((s) => ({
        ...s,
        inventory: Object.fromEntries(
          Object.entries(s.inventory).map(([id, inv]) => [id, { ...inv, stock: 0 }])
        ),
      })),
    };
    expect(isBankrupt(broke)).toBe(true);
  });

  it('выгружает журнал в CSV с заголовком и всеми записями', () => {
    const state = simulateDays(stockedState(), 2, seededRng());
    const csv = ledgerToCsv(state.ledger);
    expect(csv.split('\n')).toHaveLength(state.ledger.length + 1);
    expect(csv).toContain('изменение кассы');
  });
});
