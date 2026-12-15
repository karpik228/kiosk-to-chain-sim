import {
  AlertTriangle,
  ArrowUpCircle,
  Building2,
  FastForward,
  Play,
  Plus,
  ShoppingBag,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
} from 'lucide-react';
import {
  canUpgradeBusiness,
  getTotalRevenue,
  getUnitPurchaseCost,
  isProductUnlocked,
} from '../engine/gameEngine';
import {
  NEW_BRANCH_COST,
  STAGE_CONFIG,
  STAGE_ORDER,
} from '../engine/initialData';
import type { GameState, Shop } from '../types/game';

interface ShopSceneProps {
  state: GameState;
  activeShop: Shop;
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
  onSelectShop,
  onQuickBuy,
  onQuickSell,
  onUpgrade,
  onOpenBranch,
  onSimulate,
}: ShopSceneProps) {
  const stageCfg = STAGE_CONFIG[state.stage];
  const upgradeCheck = canUpgradeBusiness(state);
  const nextStageCfg = upgradeCheck.nextStage
    ? STAGE_CONFIG[upgradeCheck.nextStage]
    : null;
  const totalRevenue = getTotalRevenue(state);

  const unlockedProducts = state.catalog.filter((p) =>
    isProductUnlocked(p, state.stage)
  );

  // Последние 5 визуальных событий из журнала для «живой» сцены
  const recentBubbles = state.ledger.slice(0, 5);

  return (
    <section className="rounded-2xl border border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950 p-4 sm:p-6 shadow-xl">
      {/* Верхняя полоса: этап, выбор филиала и кнопки симуляции дней */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-3 py-1 text-xs font-semibold text-indigo-300 border border-indigo-500/30">
              <Store className="h-3.5 w-3.5" />
              Этап {STAGE_ORDER.indexOf(state.stage) + 1} из 3: {stageCfg.title}
            </span>
            <span className="text-xs text-slate-400">{stageCfg.subtitle}</span>
          </div>

          {/* Переключатель филиалов */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {state.shops.map((shop) => {
              const isSelected = shop.id === activeShop.id;
              return (
                <button
                  key={shop.id}
                  onClick={() => onSelectShop(shop.id)}
                  className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-500 text-slate-950 font-semibold shadow-md shadow-emerald-500/20'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 border border-slate-700'
                  }`}
                >
                  <Building2 className="h-3.5 w-3.5" />
                  {shop.name}
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      isSelected
                        ? 'bg-slate-950/20 text-slate-950'
                        : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    аренда {shop.dailyRent} ₽/д
                  </span>
                </button>
              );
            })}

            {state.stage === 'CHAIN' &&
              state.shops.length < STAGE_CONFIG.CHAIN.maxShops && (
                <button
                  onClick={onOpenBranch}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-amber-500/50 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Открыть филиал ({NEW_BRANCH_COST.toLocaleString('ru-RU')} ₽)
                </button>
              )}
          </div>
        </div>

        {/* Кнопки симуляции потока покупателей */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onSimulate(1)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 transition shadow-lg shadow-emerald-500/20 cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            Прожить 1 день
          </button>
          <button
            onClick={() => onSimulate(7)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-700 border border-slate-700 transition cursor-pointer"
          >
            <FastForward className="h-4 w-4 text-emerald-400" />
            +7 дней
          </button>
          <button
            onClick={() => onSimulate(30)}
            title="Сгенерировать большой поток операций за 30 игровых дней"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2.5 text-sm font-medium text-amber-300 hover:bg-slate-700 border border-amber-500/30 transition cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            +30 дней (поток)
          </button>
        </div>
      </div>

      {/* Визуальный мир: слева здание и поток покупателей, справа витрина полок */}
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Иллюстрация торговой точки + лента событий */}
        <div className="xl:col-span-5 flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-4 relative overflow-hidden">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Визуализация точки</span>
            <span>Трафик: ~{activeShop.baseFootTraffic} чел./день</span>
          </div>

          {/* SVG-сцена магазина, меняющаяся в зависимости от этапа */}
          <div className="my-2 flex items-center justify-center rounded-xl bg-gradient-to-b from-sky-950/40 via-slate-900 to-slate-950 border border-slate-800/80 p-3">
            <svg
              viewBox="0 0 360 140"
              className="w-full max-w-[360px] h-32 select-none"
              role="img"
              aria-label={stageCfg.title}
            >
              {/* Дорога и тротуар */}
              <rect x="0" y="114" width="360" height="26" fill="#0f172a" />
              <line
                x1="0"
                y1="114"
                x2="360"
                y2="114"
                stroke="#334155"
                strokeWidth="2"
              />

              {/* Здание в зависимости от этапа */}
              {state.stage === 'KIOSK' && (
                <g>
                  <rect
                    x="115"
                    y="42"
                    width="130"
                    height="72"
                    rx="6"
                    fill="#1e293b"
                    stroke="#475569"
                    strokeWidth="2"
                  />
                  {/* Козырёк ларька */}
                  <polygon points="105,42 255,42 245,26 115,26" fill="#10b981" />
                  <rect x="132" y="54" width="96" height="34" rx="4" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
                  <text x="180" y="37" textAnchor="middle" fill="#022c22" fontSize="10" fontWeight="bold">
                    ЛАРЁК 24/7
                  </text>
                  <text x="180" y="75" textAnchor="middle" fill="#7dd3fc" fontSize="10">
                    ВИТРИНА
                  </text>
                </g>
              )}

              {state.stage === 'MINIMARKET' && (
                <g>
                  <rect
                    x="70"
                    y="30"
                    width="220"
                    height="84"
                    rx="6"
                    fill="#1e293b"
                    stroke="#6366f1"
                    strokeWidth="2"
                  />
                  <rect x="70" y="18" width="220" height="16" rx="4" fill="#6366f1" />
                  <text x="180" y="29" textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="bold">
                    МИНИМАРКЕТ «ЦЕНТРАЛЬНЫЙ»
                  </text>
                  {/* Дверь и два широких окна */}
                  <rect x="86" y="46" width="66" height="44" rx="3" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
                  <rect x="164" y="52" width="32" height="62" rx="2" fill="#334155" />
                  <rect x="208" y="46" width="66" height="44" rx="3" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
                </g>
              )}

              {state.stage === 'CHAIN' && (
                <g>
                  {/* Главный супермаркет + соседний корпус */}
                  <rect x="35" y="36" width="175" height="78" rx="6" fill="#1e293b" stroke="#f59e0b" strokeWidth="2" />
                  <rect x="35" y="20" width="175" height="18" rx="4" fill="#f59e0b" />
                  <text x="122" y="32" textAnchor="middle" fill="#1e1b4b" fontSize="10" fontWeight="bold">
                    ТОРГОВАЯ СЕТЬ ({state.shops.length} ФИЛИАЛА)
                  </text>
                  <rect x="50" y="48" width="62" height="42" rx="3" fill="#0f172a" stroke="#fbbf24" strokeWidth="1.5" />
                  <rect x="126" y="48" width="68" height="42" rx="3" fill="#0f172a" stroke="#fbbf24" strokeWidth="1.5" />
                  {/* Логистический фургон */}
                  <rect x="232" y="72" width="76" height="34" rx="4" fill="#10b981" />
                  <rect x="308" y="82" width="24" height="24" rx="3" fill="#059669" />
                  <circle cx="250" cy="109" r="6" fill="#cbd5e1" />
                  <circle cx="314" cy="109" r="6" fill="#cbd5e1" />
                  <text x="270" y="93" textAnchor="middle" fill="#022c22" fontSize="9" fontWeight="bold">
                    СЕТЬ ЛОГИСТИКА
                  </text>
                </g>
              )}

              {/* Покупатели на тротуаре */}
              <g transform="translate(24, 92)">
                <circle cx="0" cy="0" r="5" fill="#38bdf8" />
                <rect x="-4" y="6" width="8" height="14" rx="3" fill="#0284c7" />
              </g>
              <g transform="translate(46, 94)">
                <circle cx="0" cy="0" r="5" fill="#f472b6" />
                <rect x="-4" y="6" width="8" height="12" rx="3" fill="#db2777" />
              </g>
              <g transform="translate(328, 92)">
                <circle cx="0" cy="0" r="5" fill="#a78bfa" />
                <rect x="-4" y="6" width="8" height="14" rx="3" fill="#7c3aed" />
              </g>
            </svg>
          </div>

          {/* Живая лента последних событий */}
          <div className="mt-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-1.5">
              Последние события мира
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {recentBubbles.map((op) => {
                const isPositive = op.cashDelta > 0;
                const isMissed = op.type === 'MISSED_SALE' || op.type === 'AUTO_SKIPPED';
                return (
                  <div
                    key={op.id}
                    className={`animate-bubble flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs border ${
                      isMissed
                        ? 'border-rose-500/30 bg-rose-950/30 text-rose-200'
                        : isPositive
                          ? 'border-emerald-500/20 bg-emerald-950/20 text-emerald-200'
                          : 'border-slate-800 bg-slate-950/60 text-slate-300'
                    }`}
                  >
                    <span className="truncate pr-2">
                      <span className="text-slate-500 mr-1.5">Д{op.day}:</span>
                      {op.comment}
                    </span>
                    {op.cashDelta !== 0 && (
                      <span
                        className={`shrink-0 font-mono font-semibold ${
                          isPositive ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {op.cashDelta > 0 ? `+${op.cashDelta}` : op.cashDelta} ₽
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Витрина товаров выбранной точки */}
        <div className="xl:col-span-7 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">
                Полки и витрина: {activeShop.name}
              </h2>
            </div>
            {STAGE_CONFIG[state.stage].wholesaleDiscount > 0 && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300 border border-amber-500/30">
                Опт от 20 шт.: скидка{' '}
                {Math.round(STAGE_CONFIG[state.stage].wholesaleDiscount * 100)}%
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {unlockedProducts.map((product) => {
              const inv = activeShop.inventory[product.id] ?? {
                productId: product.id,
                stock: 0,
                retailPrice: product.baseRetailPrice,
              };
              const multiplier = state.adaptation.multipliers[product.id] ?? 1.0;
              const isEmpty = inv.stock === 0;
              const isLow = inv.stock > 0 && inv.stock < 5;
              const { unitCost } = getUnitPurchaseCost(product, 10, state.stage);

              return (
                <div
                  key={product.id}
                  className={`rounded-xl border p-3 transition ${
                    isEmpty
                      ? 'border-rose-500/40 bg-rose-950/15'
                      : isLow
                        ? 'border-amber-500/40 bg-amber-950/10'
                        : 'border-slate-800 bg-slate-950/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-100">
                        {product.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                        <span>Розница: {inv.retailPrice} ₽</span>
                        <span>•</span>
                        <span>Закуп: {unitCost} ₽</span>
                      </div>
                    </div>

                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-mono font-bold ${
                        isEmpty
                          ? 'bg-rose-500/20 text-rose-300'
                          : isLow
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {inv.stock} шт.
                    </span>
                  </div>

                  {/* Индикатор заполненности полки + коэффициент спроса */}
                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">
                      Коэф. спроса:{' '}
                      <strong
                        className={
                          multiplier > 1.05
                            ? 'text-emerald-400'
                            : multiplier < 0.95
                              ? 'text-rose-400'
                              : 'text-slate-300'
                        }
                      >
                        ×{multiplier.toFixed(2)}
                      </strong>
                    </span>
                    {isEmpty && (
                      <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                        <AlertTriangle className="h-3 w-3" />
                        Полка пуста
                      </span>
                    )}
                  </div>

                  {/* Быстрые действия прямо с витрины */}
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      onClick={() => onQuickBuy(activeShop.id, product.id, 10)}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition cursor-pointer"
                    >
                      <Truck className="h-3.5 w-3.5 text-sky-400" />
                      +10 ({unitCost * 10} ₽)
                    </button>
                    <button
                      onClick={() => onQuickSell(activeShop.id, product.id, 1)}
                      disabled={inv.stock <= 0}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-40 disabled:pointer-events-none border border-emerald-500/30 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition cursor-pointer"
                    >
                      Продать 1
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Блок условий перехода на следующий этап развития */}
      {nextStageCfg && (
        <div className="mt-5 rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-indigo-400" />
                <h3 className="text-sm font-semibold text-white">
                  Следующий этап развития: {nextStageCfg.title} (стоимость
                  открытия {nextStageCfg.upgradeCost.toLocaleString('ru-RU')} ₽)
                </h3>
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-xs">
                <span
                  className={
                    state.businessCash >= nextStageCfg.minCashRequired
                      ? 'text-emerald-400'
                      : 'text-slate-300'
                  }
                >
                  • Касса: {state.businessCash.toLocaleString('ru-RU')} /{' '}
                  {nextStageCfg.minCashRequired.toLocaleString('ru-RU')} ₽
                </span>
                <span
                  className={
                    totalRevenue >= nextStageCfg.minRevenueRequired
                      ? 'text-emerald-400'
                      : 'text-slate-300'
                  }
                >
                  • Выручка: {totalRevenue.toLocaleString('ru-RU')} /{' '}
                  {nextStageCfg.minRevenueRequired.toLocaleString('ru-RU')} ₽
                </span>
                <span
                  className={
                    state.reputation >= nextStageCfg.minReputationRequired
                      ? 'text-emerald-400'
                      : 'text-slate-300'
                  }
                >
                  • Лояльность: {state.reputation.toFixed(0)}% /{' '}
                  {nextStageCfg.minReputationRequired}%
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-indigo-200/80">
                Откроется: {nextStageCfg.perks.join(' • ')}
              </div>
            </div>

            <button
              onClick={onUpgrade}
              disabled={!upgradeCheck.canUpgrade}
              className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed transition cursor-pointer"
            >
              <ArrowUpCircle className="h-4 w-4" />
              Расширить до «{nextStageCfg.title}»
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
