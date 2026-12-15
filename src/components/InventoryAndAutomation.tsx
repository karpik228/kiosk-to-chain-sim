import { useState } from 'react';
import {
  ArrowLeftRight,
  Bot,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  getUnitPurchaseCost,
  isProductUnlocked,
} from '../engine/gameEngine';
import { STAGE_CONFIG } from '../engine/initialData';
import type { AutomationRule, GameState, Shop } from '../types/game';

interface InventoryTabProps {
  state: GameState;
  activeShop: Shop;
  onBuy: (shopId: string, productId: string, qty: number) => void;
  onSell: (shopId: string, productId: string, qty: number) => void;
  onUpdatePrice: (shopId: string, productId: string, price: number) => void;
  onTransfer: (
    fromShopId: string,
    toShopId: string,
    productId: string,
    qty: number
  ) => void;
}

export function InventoryTab({
  state,
  activeShop,
  onBuy,
  onSell,
  onUpdatePrice,
  onTransfer,
}: InventoryTabProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [customQty, setCustomQty] = useState<Record<string, number>>({});

  // Состояние формы перемещения между филиалами (этап CHAIN)
  const [transferToShopId, setTransferToShopId] = useState('');
  const [transferProductId, setTransferProductId] = useState('water');
  const [transferQty, setTransferQty] = useState(5);

  const unlockedProducts = state.catalog.filter((p) =>
    isProductUnlocked(p, state.stage)
  );
  const categories = Array.from(new Set(unlockedProducts.map((p) => p.category)));

  const filteredProducts = unlockedProducts.filter((product) => {
    const inv = activeShop.inventory[product.id];
    const stock = inv?.stock ?? 0;
    const matchesSearch = product.name
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    const matchesCat =
      categoryFilter === 'ALL' || product.category === categoryFilter;
    const matchesLow = !onlyLowStock || stock < 5;
    return matchesSearch && matchesCat && matchesLow;
  });

  const otherShops = state.shops.filter((s) => s.id !== activeShop.id);

  return (
    <div className="space-y-4">
      {/* Фильтры и поиск */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск товара по названию..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
          >
            <option value="ALL">Все категории</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyLowStock}
              onChange={(e) => setOnlyLowStock(e.target.checked)}
              className="rounded border-slate-600 text-emerald-500 focus:ring-0"
            />
            Мало на складе (&lt; 5 шт.)
          </label>
        </div>
      </div>

      {/* Таблица товаров и цен */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-4 py-3">Товар</th>
              <th className="px-4 py-3">Остаток</th>
              <th className="px-4 py-3">Закупка</th>
              <th className="px-4 py-3">Цена продажи</th>
              <th className="px-4 py-3">Маржа</th>
              <th className="px-4 py-3 text-right">Закуп / Продажа партии</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filteredProducts.map((product) => {
              const inv = activeShop.inventory[product.id] ?? {
                productId: product.id,
                stock: 0,
                retailPrice: product.baseRetailPrice,
              };
              const qty = customQty[product.id] ?? 10;
              const { unitCost, discountApplied } = getUnitPurchaseCost(
                product,
                qty,
                state.stage
              );
              const margin = inv.retailPrice - unitCost;

              return (
                <tr key={product.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-100">{product.name}</div>
                    <div className="text-xs text-slate-500">
                      {product.category} • рынок ~{product.baseRetailPrice} ₽
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-bold ${
                        inv.stock === 0
                          ? 'bg-rose-500/20 text-rose-300'
                          : inv.stock < 5
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {inv.stock} шт.
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-300">
                    {unitCost} ₽
                    {discountApplied && (
                      <span className="ml-1 text-amber-400">(опт)</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        value={inv.retailPrice}
                        onChange={(e) =>
                          onUpdatePrice(
                            activeShop.id,
                            product.id,
                            Number(e.target.value)
                          )
                        }
                        className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
                      />
                      <span className="text-xs text-slate-500">₽</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    <span
                      className={
                        margin >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      {margin >= 0 ? `+${margin}` : margin} ₽
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={qty}
                        onChange={(e) =>
                          setCustomQty({
                            ...customQty,
                            [product.id]: Math.max(1, Number(e.target.value)),
                          })
                        }
                        className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-center text-white"
                      />
                      <button
                        onClick={() => onBuy(activeShop.id, product.id, qty)}
                        className="rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/30 px-2.5 py-1 text-xs font-medium text-sky-300 transition cursor-pointer"
                      >
                        Купить ({unitCost * qty} ₽)
                      </button>
                      <button
                        onClick={() => onSell(activeShop.id, product.id, qty)}
                        className="rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 px-2.5 py-1 text-xs font-medium text-emerald-300 transition cursor-pointer"
                      >
                        Продать
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Перемещение товаров между филиалами (доступно в торговой сети) */}
      {state.stage === 'CHAIN' && otherShops.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-300 mb-3">
            <ArrowLeftRight className="h-4 w-4" />
            Внутрисетевое перемещение со склада «{activeShop.name}»
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={transferToShopId || otherShops[0].id}
              onChange={(e) => setTransferToShopId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              {otherShops.map((s) => (
                <option key={s.id} value={s.id}>
                  В филиал: {s.name}
                </option>
              ))}
            </select>

            <select
              value={transferProductId}
              onChange={(e) => setTransferProductId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              {unlockedProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (остаток: {activeShop.inventory[p.id]?.stock ?? 0} шт.)
                </option>
              ))}
            </select>

            <input
              type="number"
              min={1}
              value={transferQty}
              onChange={(e) => setTransferQty(Math.max(1, Number(e.target.value)))}
              className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />

            <button
              onClick={() =>
                onTransfer(
                  activeShop.id,
                  transferToShopId || otherShops[0].id,
                  transferProductId,
                  transferQty
                )
              }
              className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition cursor-pointer"
            >
              Переместить партию
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface AutomationTabProps {
  state: GameState;
  onAddRule: (rule: Omit<AutomationRule, 'id'>) => void;
  onToggleRule: (ruleId: string) => void;
  onDeleteRule: (ruleId: string) => void;
}

export function AutomationTab({
  state,
  onAddRule,
  onToggleRule,
  onDeleteRule,
}: AutomationTabProps) {
  const maxRules = STAGE_CONFIG[state.stage].maxRules;
  const [shopId, setShopId] = useState<string>('ALL');
  const [productId, setProductId] = useState<string>('ALL');
  const [minStockThreshold, setMinStockThreshold] = useState<number>(5);
  const [orderQuantity, setOrderQuantity] = useState<number>(20);
  const [minCashReserve, setMinCashReserve] = useState<number>(2000);

  const unlockedProducts = state.catalog.filter((p) =>
    isProductUnlocked(p, state.stage)
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (state.rules.length >= maxRules) return;
    onAddRule({
      enabled: true,
      shopId,
      productId,
      minStockThreshold: Math.max(1, minStockThreshold),
      orderQuantity: Math.max(1, orderQuantity),
      minCashReserve: Math.max(0, minCashReserve),
    });
  };

  return (
    <div className="space-y-4">
      {/* Форма создания правила */}
      <form
        onSubmit={handleCreate}
        className="rounded-xl border border-slate-800 bg-slate-900/70 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              Новое правило автоматической закупки
            </h3>
          </div>
          <span className="text-xs text-slate-400">
            Использовано правил: {state.rules.length} из {maxRules} (лимит этапа)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Торговая точка
            </label>
            <select
              value={shopId}
              onChange={(e) => setShopId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              <option value="ALL">Все магазины</option>
              {state.shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Товар
            </label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              <option value="ALL">Любой доступный товар</option>
              {unlockedProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Если остаток меньше (шт.)
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={minStockThreshold}
              onChange={(e) => setMinStockThreshold(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Заказать партию (шт.)
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={orderQuantity}
              onChange={(e) => setOrderQuantity(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Страховой резерв кассы (₽)
            </label>
            <input
              type="number"
              min={0}
              step={500}
              value={minCashReserve}
              onChange={(e) => setMinCashReserve(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-400">
            Правило проверяется в конце каждого игрового дня. Если денег не хватает
            с учётом резерва, в журнал пишется событие пропуска.
          </p>
          <button
            type="submit"
            disabled={state.rules.length >= maxRules}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Добавить правило
          </button>
        </div>
      </form>

      {/* Список активных правил */}
      <div className="space-y-2.5">
        {state.rules.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center text-sm text-slate-400">
            Правил автоматизации пока нет. Создайте первое правило выше.
          </div>
        ) : (
          state.rules.map((rule) => {
            const shopLabel =
              rule.shopId === 'ALL'
                ? 'Все точки'
                : state.shops.find((s) => s.id === rule.shopId)?.name ?? rule.shopId;
            const productLabel =
              rule.productId === 'ALL'
                ? 'Все товары'
                : state.catalog.find((p) => p.id === rule.productId)?.name ??
                  rule.productId;

            return (
              <div
                key={rule.id}
                className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <div className="flex items-start gap-3">
                  <Package className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-medium text-slate-100">
                      [{shopLabel}] • {productLabel}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      Если остаток &lt;{' '}
                      <strong className="text-slate-200">
                        {rule.minStockThreshold} шт.
                      </strong>{' '}
                      → заказать{' '}
                      <strong className="text-emerald-400">
                        {rule.orderQuantity} шт.
                      </strong>{' '}
                      (резерв в кассе:{' '}
                      <strong className="text-amber-300">
                        {rule.minCashReserve.toLocaleString('ru-RU')} ₽
                      </strong>
                      )
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  <button
                    onClick={() => onToggleRule(rule.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      rule.enabled
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {rule.enabled ? 'Включено' : 'На паузе'}
                  </button>
                  <button
                    onClick={() => onDeleteRule(rule.id)}
                    aria-label="Удалить правило"
                    className="rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 p-1.5 border border-rose-500/20 transition cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
