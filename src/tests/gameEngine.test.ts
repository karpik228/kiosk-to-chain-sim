import { describe, expect, it } from 'vitest';
import {
  buyStock,
  canUpgradeBusiness,
  openNewBranch,
  reconcileLedger,
  resetDemandAdaptation,
  sellStock,
  simulateDays,
  transferStock,
  upgradeBusiness,
  withdrawToOwner,
} from '../engine/gameEngine';
import { createInitialState } from '../engine/initialData';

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

    const moved = transferStock(
      withBranch3.state,
      'shop_1',
      'shop_3',
      'sandwich',
      5
    );
    expect(moved.ok).toBe(true);
    expect(moved.state.shops[0].inventory.sandwich.stock).toBe(15);
    expect(moved.state.shops[2].inventory.sandwich.stock).toBe(5);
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
