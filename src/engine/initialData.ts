import type {
  AutomationRule,
  BusinessStage,
  GameState,
  ProductCatalogItem,
} from '../types/game';

export const INITIAL_CASH = 10000;

export const STAGE_ORDER: BusinessStage[] = ['KIOSK', 'MINIMARKET', 'CHAIN'];

export interface StageDefinition {
  id: BusinessStage;
  title: string;
  subtitle: string;
  upgradeCost: number;
  minCashRequired: number;
  minRevenueRequired: number;
  minReputationRequired: number;
  maxShops: number;
  maxRules: number;
  wholesaleDiscount: number; // Скидка при закупке от 20 шт.
  perks: string[];
}

export const STAGE_CONFIG: Record<BusinessStage, StageDefinition> = {
  KIOSK: {
    id: 'KIOSK',
    title: 'Уличный ларёк',
    subtitle: 'Небольшая точка у остановки с базовым ассортиментом',
    upgradeCost: 0,
    minCashRequired: 0,
    minRevenueRequired: 0,
    minReputationRequired: 0,
    maxShops: 1,
    maxRules: 1,
    wholesaleDiscount: 0,
    perks: [
      '1 торговая точка (аренда 400 ₽/день)',
      '4 базовых товара повседневного спроса',
      '1 правило автозакупки',
    ],
  },
  MINIMARKET: {
    id: 'MINIMARKET',
    title: 'Минимаркет',
    subtitle: 'Просторный магазин у дома с расширенной выкладкой',
    upgradeCost: 20000,
    minCashRequired: 35000,
    minRevenueRequired: 50000,
    minReputationRequired: 60,
    maxShops: 1,
    maxRules: 5,
    wholesaleDiscount: 0.1,
    perks: [
      'Расширение ассортимента до 8 товаров',
      'Оптовая скидка 10% при заказе от 20 шт.',
      'До 5 правил автоматизации закупок',
      'Рост базового трафика покупателей почти в 2 раза',
    ],
  },
  CHAIN: {
    id: 'CHAIN',
    title: 'Торговая сеть',
    subtitle: 'Сеть филиалов по городу с единым управлением и логистикой',
    upgradeCost: 80000,
    minCashRequired: 120000,
    minRevenueRequired: 200000,
    minReputationRequired: 75,
    maxShops: 3,
    maxRules: 15,
    wholesaleDiscount: 0.15,
    perks: [
      'Открытие 2-го и 3-го филиалов со своими остатками',
      'Перемещение товаров между магазинами сети',
      'Оптовая скидка 15% при заказе от 20 шт.',
      'До 15 правил автозакупки на отдельные точки или всю сеть',
    ],
  },
};

export const PRODUCT_CATALOG: ProductCatalogItem[] = [
  {
    id: 'water',
    name: 'Вода питьевая 0.5 л',
    category: 'Напитки',
    purchasePrice: 20,
    baseRetailPrice: 45,
    unlockStage: 'KIOSK',
  },
  {
    id: 'coffee',
    name: 'Кофе зерновой стакан',
    category: 'Напитки',
    purchasePrice: 45,
    baseRetailPrice: 110,
    unlockStage: 'KIOSK',
  },
  {
    id: 'chips',
    name: 'Чипсы картофельные',
    category: 'Снеки',
    purchasePrice: 55,
    baseRetailPrice: 115,
    unlockStage: 'KIOSK',
  },
  {
    id: 'chocolate',
    name: 'Батончик шоколадный',
    category: 'Сладости',
    purchasePrice: 35,
    baseRetailPrice: 75,
    unlockStage: 'KIOSK',
  },
  {
    id: 'sandwich',
    name: 'Сэндвич с курицей',
    category: 'Готовая еда',
    purchasePrice: 95,
    baseRetailPrice: 190,
    unlockStage: 'MINIMARKET',
  },
  {
    id: 'energy_drink',
    name: 'Энергетик 0.45 л',
    category: 'Напитки',
    purchasePrice: 65,
    baseRetailPrice: 140,
    unlockStage: 'MINIMARKET',
  },
  {
    id: 'bakery',
    name: 'Круассан свежий',
    category: 'Выпечка',
    purchasePrice: 40,
    baseRetailPrice: 90,
    unlockStage: 'MINIMARKET',
  },
  {
    id: 'ice_cream',
    name: 'Пломбир в стаканчике',
    category: 'Десерты',
    purchasePrice: 30,
    baseRetailPrice: 70,
    unlockStage: 'MINIMARKET',
  },
];

export const BRANCH_TEMPLATES = [
  {
    id: 'shop_1',
    name: 'Ларёк «У остановки»',
    minimarketName: 'Минимаркет «Центральный»',
    dailyRent: 400,
    minimarketRent: 950,
    baseFootTraffic: 18,
    minimarketTraffic: 34,
  },
  {
    id: 'shop_2',
    name: 'Филиал №2 «Северный»',
    minimarketName: 'Филиал №2 «Северный»',
    dailyRent: 1100,
    minimarketRent: 1100,
    baseFootTraffic: 32,
    minimarketTraffic: 32,
  },
  {
    id: 'shop_3',
    name: 'Филиал №3 «Вокзальный»',
    minimarketName: 'Филиал №3 «Вокзальный»',
    dailyRent: 1400,
    minimarketRent: 1400,
    baseFootTraffic: 42,
    minimarketTraffic: 42,
  },
];

export const NEW_BRANCH_COST = 40000;

export function createInitialState(): GameState {
  const multipliers: Record<string, number> = {};
  for (const item of PRODUCT_CATALOG) {
    multipliers[item.id] = 1.0;
  }

  const starterRules: AutomationRule[] = [
    {
      id: 'rule_starter_1',
      enabled: true,
      shopId: 'shop_1',
      productId: 'water',
      minStockThreshold: 6,
      orderQuantity: 15,
      minCashReserve: 1500,
    },
  ];

  // Стартовая закупка фиксируется в журнале, чтобы итоги сходились с initialCash = 10 000 ₽
  const waterCost = 15 * 20; // 300 ₽
  const coffeeCost = 10 * 45; // 450 ₽
  const chipsCost = 8 * 55; // 440 ₽
  const chocCost = 10 * 35; // 350 ₽
  const totalStartPurchase = waterCost + coffeeCost + chipsCost + chocCost; // 1540 ₽
  const cashAfterStart = INITIAL_CASH - totalStartPurchase; // 8460 ₽

  return {
    day: 1,
    stage: 'KIOSK',
    initialCash: INITIAL_CASH,
    businessCash: cashAfterStart,
    ownerWithdrawn: 0,
    reputation: 55,
    shops: [
      {
        id: 'shop_1',
        name: 'Ларёк «У остановки»',
        stage: 'KIOSK',
        dailyRent: 400,
        baseFootTraffic: 18,
        inventory: {
          water: { productId: 'water', stock: 15, retailPrice: 45 },
          coffee: { productId: 'coffee', stock: 10, retailPrice: 110 },
          chips: { productId: 'chips', stock: 8, retailPrice: 115 },
          chocolate: { productId: 'chocolate', stock: 10, retailPrice: 75 },
        },
      },
    ],
    catalog: PRODUCT_CATALOG,
    ledger: [
      {
        id: 'op_init_4',
        day: 1,
        timestamp: new Date().toISOString(),
        shopId: 'shop_1',
        shopName: 'Ларёк «У остановки»',
        type: 'PURCHASE',
        source: 'MANUAL',
        productId: 'chocolate',
        productName: 'Батончик шоколадный',
        quantity: 10,
        unitPrice: 35,
        cashDelta: -chocCost,
        ownerDelta: 0,
        cashAfter: cashAfterStart,
        stockAfter: 10,
        comment: 'Стартовая поставка при открытии ларька',
      },
      {
        id: 'op_init_3',
        day: 1,
        timestamp: new Date().toISOString(),
        shopId: 'shop_1',
        shopName: 'Ларёк «У остановки»',
        type: 'PURCHASE',
        source: 'MANUAL',
        productId: 'chips',
        productName: 'Чипсы картофельные',
        quantity: 8,
        unitPrice: 55,
        cashDelta: -chipsCost,
        ownerDelta: 0,
        cashAfter: cashAfterStart + chocCost,
        stockAfter: 8,
        comment: 'Стартовая поставка при открытии ларька',
      },
      {
        id: 'op_init_2',
        day: 1,
        timestamp: new Date().toISOString(),
        shopId: 'shop_1',
        shopName: 'Ларёк «У остановки»',
        type: 'PURCHASE',
        source: 'MANUAL',
        productId: 'coffee',
        productName: 'Кофе зерновой стакан',
        quantity: 10,
        unitPrice: 45,
        cashDelta: -coffeeCost,
        ownerDelta: 0,
        cashAfter: INITIAL_CASH - waterCost - coffeeCost,
        stockAfter: 10,
        comment: 'Стартовая поставка при открытии ларька',
      },
      {
        id: 'op_init_1',
        day: 1,
        timestamp: new Date().toISOString(),
        shopId: 'shop_1',
        shopName: 'Ларёк «У остановки»',
        type: 'PURCHASE',
        source: 'MANUAL',
        productId: 'water',
        productName: 'Вода питьевая 0.5 л',
        quantity: 15,
        unitPrice: 20,
        cashDelta: -waterCost,
        ownerDelta: 0,
        cashAfter: INITIAL_CASH - waterCost,
        stockAfter: 15,
        comment: 'Стартовая поставка при открытии ларька',
      },
    ],
    rules: starterRules,
    adaptation: {
      multipliers,
      history: [],
    },
  };
}
