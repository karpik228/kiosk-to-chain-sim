export type BusinessStage = 'KIOSK' | 'MINIMARKET' | 'CHAIN';

export type OperationType =
  | 'SALE'
  | 'PURCHASE'
  | 'OPEX'
  | 'UPGRADE'
  | 'OWNER_DRAW'
  | 'OWNER_INVEST'
  | 'TRANSFER'
  | 'MISSED_SALE'
  | 'AUTO_SKIPPED';

export type OperationSource = 'MANUAL' | 'AUTO_RULE' | 'SIMULATION';

export interface ProductCatalogItem {
  id: string;
  name: string;
  category: string;
  purchasePrice: number;
  baseRetailPrice: number;
  unlockStage: BusinessStage;
}

export interface ShopInventoryItem {
  productId: string;
  stock: number;
  retailPrice: number;
}

export interface Shop {
  id: string;
  name: string;
  stage: BusinessStage;
  dailyRent: number;
  baseFootTraffic: number;
  inventory: Record<string, ShopInventoryItem>;
}

export interface LedgerEntry {
  id: string;
  day: number;
  timestamp: string;
  shopId: string;
  shopName: string;
  type: OperationType;
  source: OperationSource;
  productId?: string;
  productName?: string;
  quantity: number;
  unitPrice: number;
  cashDelta: number;      // Изменение кассы бизнеса (+ приход, - расход)
  ownerDelta: number;     // Изменение личного кошелька игрока
  cashAfter: number;      // Остаток в кассе сразу после операции
  stockAfter?: number;    // Остаток товара в магазине после операции
  ruleId?: string;        // Правило автоматизации, породившее операцию
  comment: string;
}

export interface AutomationRule {
  id: string;
  enabled: boolean;
  shopId: string | 'ALL';
  productId: string | 'ALL';
  minStockThreshold: number; // Заказывать, если остаток < порога
  orderQuantity: number;     // Сколько штук заказывать
  minCashReserve: number;    // Не тратить ниже страхового резерва в кассе
}

export interface AdaptationChangeLog {
  day: number;
  productId: string;
  productName: string;
  oldMultiplier: number;
  newMultiplier: number;
  reason: string;
}

export interface DemandAdaptation {
  multipliers: Record<string, number>; // productId -> коэффициент (база 1.0)
  history: AdaptationChangeLog[];
}

export interface GameState {
  day: number;
  stage: BusinessStage;
  initialCash: number;
  businessCash: number;     // Деньги бизнеса
  ownerWithdrawn: number;   // Деньги, забранные игроком себе
  reputation: number;       // Лояльность покупателей (0..100)
  shops: Shop[];
  catalog: ProductCatalogItem[];
  ledger: LedgerEntry[];
  rules: AutomationRule[];
  adaptation: DemandAdaptation;
}
