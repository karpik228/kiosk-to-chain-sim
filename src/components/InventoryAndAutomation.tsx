import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bot,
  Minus,
  Plus,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import { getRuleStats, getRuleWatchlist } from '../engine/analytics';
import { getUnitPurchaseCost, isProductUnlocked } from '../engine/gameEngine';
import { STAGE_CONFIG } from '../engine/initialData';
import type { AutomationRule, GameState, Shop } from '../types/game';
import {
  btnGhost,
  btnPrimary,
  inputCls,
  NumberInput,
  Panel,
  rub,
  signedRub,
  styleOf,
} from './ui';

/* ------------------------------------------------------------------ */
/*  Поле цены: правки применяются по Enter или при уходе из поля       */
/* ------------------------------------------------------------------ */

function PriceInput({
  value,
  market,
  onCommit,
}: {
  value: number;
  market: number;
  onCommit: (price: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const n = Math.round(Number(draft));
    if (Number.isFinite(n) && n > 0) onCommit(n);
    else setDraft(String(value));
  };
  const step = (dir: 1 | -1) => onCommit(Math.max(1, Math.round(value * (1 + dir * 0.05))));
  const markup = Math.round((value / market - 1) * 100);
  const tooHigh = value / market > 1.25;

  return (
    <div>
      <div className="flex items-center gap-1">
        <button onClick={() => step(-1)} aria-label="Снизить цену на 5%" className={`${btnGhost} !px-1.5 !py-1.5`}>
          <Minus className="h-3 w-3" />
        </button>
        <input
          type="number"
          min={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label="Цена продажи"
          className={`${inputCls} w-20 !px-2 !py-1.5 text-center font-mono`}
        />
        <button onClick={() => step(1)} aria-label="Повысить цену на 5%" className={`${btnGhost} !px-1.5 !py-1.5`}>
          <Plus className="h-3 w-3" />
        </button>
      </div>
      <div className={`mt-1 text-[11px] ${tooHigh ? 'text-amber-300' : 'text-slate-500'}`}>
        {tooHigh && <AlertTriangle className="mr-1 inline h-3 w-3" />}
        рынок {market} ₽ ({markup >= 0 ? '+' : ''}
        {markup}%){tooHigh && ' · покупатели уходят'}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Вкладка «Товары и цены»                                            */
/* ------------------------------------------------------------------ */

interface InventoryTabProps {
  state: GameState;
  activeShop: Shop;
  onBuy: (shopId: string, productId: string, qty: number) => void;
  onSell: (shopId: string, productId: string, qty: number) => void;
  onUpdatePrice: (shopId: string, productId: string, price: number) => void;
  onTransfer: (fromShopId: string, toShopId: string, productId: string, qty: number) => void;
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

  const [transferToShopId, setTransferToShopId] = useState('');
  const [transferProductId, setTransferProductId] = useState('water');
  const [transferQty, setTransferQty] = useState(5);

  const unlocked = state.catalog.filter((p) => isProductUnlocked(p, state.stage));
  const categories = Array.from(new Set(unlocked.map((p) => p.category)));

  const products = unlocked.filter((product) => {
    const stock = activeShop.inventory[product.id]?.stock ?? 0;
    return (
      product.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      (categoryFilter === 'ALL' || product.category === categoryFilter) &&
      (!onlyLowStock || stock < 5)
    );
  });

  const otherShops = state.shops.filter((s) => s.id !== activeShop.id);
  const effectiveTransferToShopId = otherShops.some((s) => s.id === transferToShopId)
    ? transferToShopId
    : (otherShops[0]?.id ?? '');
  const effectiveTransferProductId = unlocked.some((p) => p.id === transferProductId)
    ? transferProductId
    : (unlocked[0]?.id ?? 'water');

  const rows = products.map((product) => {
    const inv = activeShop.inventory[product.id] ?? {
      productId: product.id,
      stock: 0,
      retailPrice: product.baseRetailPrice,
    };
    const qty = customQty[product.id] ?? 10;
    const { unitCost, discountApplied } = getUnitPurchaseCost(product, qty, state.stage);
    return { product, inv, qty, unitCost, discountApplied, total: unitCost * qty };
  });

  const stockBadge = (stock: number) =>
    stock === 0
      ? 'bg-rose-500/20 text-rose-300'
      : stock < 5
        ? 'bg-amber-500/20 text-amber-300'
        : 'bg-panel-2 text-slate-200';

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative max-w-md flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Найти товар"
              aria-label="Поиск товара"
              className={`${inputCls} w-full pl-9`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Категория"
              className={inputCls}
            >
              <option value="ALL">Все категории</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <label className={`${btnGhost} gap-2`}>
              <input
                type="checkbox"
                checked={onlyLowStock}
                onChange={(e) => setOnlyLowStock(e.target.checked)}
                className="accent-[#ffd23f]"
              />
              Мало на складе (&lt; 5 шт.)
            </label>
          </div>
        </div>
      </Panel>

      {rows.length === 0 && (
        <p className="rounded-xl border border-line bg-panel p-6 text-center text-sm text-slate-400">
          Ничего не найдено. Сбросьте фильтры, чтобы увидеть все товары точки.
        </p>
      )}

      {/* Таблица на широких экранах */}
      {rows.length > 0 && (
        <div className="hidden overflow-x-auto rounded-2xl border border-line bg-panel md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Товар</th>
                <th className="px-4 py-3 font-medium">Остаток</th>
                <th className="px-4 py-3 font-medium">Закупка</th>
                <th className="px-4 py-3 font-medium">Цена продажи</th>
                <th className="px-4 py-3 font-medium">Маржа</th>
                <th className="px-4 py-3 text-right font-medium">Партия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {rows.map(({ product, inv, qty, unitCost, discountApplied, total }) => {
                const margin = inv.retailPrice - unitCost;
                const st = styleOf(product.id);
                const short = total - state.businessCash;
                return (
                  <tr key={product.id} className="hover:bg-panel-2/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <span aria-hidden className="text-lg">
                          {st.emoji}
                        </span>
                        <div>
                          <div className="font-medium text-white">{product.name}</div>
                          <div className="text-xs text-slate-500">{product.category}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded px-2 py-0.5 text-xs font-bold ${stockBadge(inv.stock)}`}>
                        {inv.stock} шт.
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {unitCost} ₽
                      {discountApplied && <span className="ml-1 text-tag">опт</span>}
                    </td>
                    <td className="px-4 py-3">
                      <PriceInput
                        value={inv.retailPrice}
                        market={product.baseRetailPrice}
                        onCommit={(p) => onUpdatePrice(activeShop.id, product.id, p)}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={margin >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {signedRub(margin)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <NumberInput
                          min={1}
                          max={500}
                          value={qty}
                          onChange={(nextQty) =>
                            setCustomQty({
                              ...customQty,
                              [product.id]: nextQty,
                            })
                          }
                          aria-label={`Количество: ${product.name}`}
                          className={`${inputCls} w-16 !px-2 !py-1.5 text-center font-mono`}
                        />
                        <button
                          onClick={() => onBuy(activeShop.id, product.id, qty)}
                          className={btnGhost}
                          title={short > 0 ? `Не хватает ${rub(short)}` : undefined}
                        >
                          Купить · {rub(total)}
                        </button>
                        <button onClick={() => onSell(activeShop.id, product.id, qty)} className={btnGhost}>
                          Продать
                        </button>
                      </div>
                      {short > 0 && (
                        <div className="mt-1 text-right text-[11px] text-amber-300">не хватает {rub(short)}</div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Карточки на телефоне */}
      <div className="space-y-3 md:hidden">
        {rows.map(({ product, inv, qty, unitCost, discountApplied, total }) => {
          const margin = inv.retailPrice - unitCost;
          const st = styleOf(product.id);
          const short = total - state.businessCash;
          return (
            <article key={product.id} className="rounded-xl border border-line bg-panel p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span aria-hidden className="text-xl">
                    {st.emoji}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-white">{product.name}</h3>
                    <p className="text-[11px] text-slate-500">{product.category}</p>
                  </div>
                </div>
                <span className={`rounded px-2 py-0.5 text-xs font-bold ${stockBadge(inv.stock)}`}>
                  {inv.stock} шт.
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 text-[11px] text-slate-400">Цена продажи</div>
                  <PriceInput
                    value={inv.retailPrice}
                    market={product.baseRetailPrice}
                    onCommit={(p) => onUpdatePrice(activeShop.id, product.id, p)}
                  />
                </div>
                <div className="text-xs text-slate-300">
                  <div className="mb-1 text-[11px] text-slate-400">Закупка и маржа</div>
                  {unitCost} ₽{discountApplied && <span className="ml-1 text-tag">опт</span>}
                  <div className={margin >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    маржа {signedRub(margin)}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <NumberInput
                  min={1}
                  max={500}
                  value={qty}
                  onChange={(nextQty) =>
                    setCustomQty({
                      ...customQty,
                      [product.id]: nextQty,
                    })
                  }
                  aria-label={`Количество: ${product.name}`}
                  className={`${inputCls} w-16 !px-2 !py-1.5 text-center font-mono`}
                />
                <button onClick={() => onBuy(activeShop.id, product.id, qty)} className={`${btnGhost} flex-1`}>
                  Купить · {rub(total)}
                </button>
                <button onClick={() => onSell(activeShop.id, product.id, qty)} className={btnGhost}>
                  Продать
                </button>
              </div>
              {short > 0 && <p className="mt-1.5 text-[11px] text-amber-300">Не хватает {rub(short)}</p>}
            </article>
          );
        })}
      </div>

      {/* Перемещение товаров между филиалами */}
      {state.stage === 'CHAIN' && otherShops.length > 0 && (
        <Panel
          title={`Перемещение со склада «${activeShop.name}»`}
          icon={<ArrowLeftRight className="h-4 w-4 text-tag" />}
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={effectiveTransferToShopId}
              onChange={(e) => setTransferToShopId(e.target.value)}
              aria-label="Куда"
              className={inputCls}
            >
              {otherShops.map((s) => (
                <option key={s.id} value={s.id}>
                  В филиал: {s.name}
                </option>
              ))}
            </select>
            <select
              value={effectiveTransferProductId}
              onChange={(e) => setTransferProductId(e.target.value)}
              aria-label="Товар"
              className={inputCls}
            >
              {unlocked.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (в наличии {activeShop.inventory[p.id]?.stock ?? 0})
                </option>
              ))}
            </select>
            <NumberInput
              min={1}
              max={500}
              value={transferQty}
              onChange={setTransferQty}
              aria-label="Количество"
              className={`${inputCls} w-20 font-mono`}
            />
            <button
              onClick={() =>
                onTransfer(
                  activeShop.id,
                  effectiveTransferToShopId,
                  effectiveTransferProductId,
                  transferQty
                )
              }
              className={btnPrimary}
            >
              Переместить
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Деньги не меняются. В журнале появятся две записи: отправка и приём.
          </p>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Вкладка «Автоматизация»                                            */
/* ------------------------------------------------------------------ */

interface AutomationTabProps {
  state: GameState;
  onAddRule: (rule: Omit<AutomationRule, 'id'>) => void;
  onToggleRule: (ruleId: string) => void;
  onDeleteRule: (ruleId: string) => void;
}

export function AutomationTab({ state, onAddRule, onToggleRule, onDeleteRule }: AutomationTabProps) {
  const maxRules = STAGE_CONFIG[state.stage].maxRules;
  const [shopId, setShopId] = useState('ALL');
  const [productId, setProductId] = useState('ALL');
  const [minStockThreshold, setMinStockThreshold] = useState(5);
  const [orderQuantity, setOrderQuantity] = useState(20);
  const [minCashReserve, setMinCashReserve] = useState(2000);

  const unlocked = state.catalog.filter((p) => isProductUnlocked(p, state.stage));
  const autoEntries = state.ledger.filter((e) => e.source === 'AUTO_RULE').slice(0, 10);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (state.rules.length >= maxRules) return;
    onAddRule({
      enabled: true,
      shopId,
      productId,
      minStockThreshold: Math.max(1, Math.round(minStockThreshold) || 1),
      orderQuantity: Math.max(1, Math.round(orderQuantity) || 1),
      minCashReserve: Math.max(0, Math.round(minCashReserve) || 0),
    });
  };

  const field = (label: string, node: React.ReactNode) => (
    <label className="block">
      <span className="mb-1 block text-[11px] text-slate-400">{label}</span>
      {node}
    </label>
  );

  return (
    <div className="space-y-4">
      <form onSubmit={handleCreate}>
        <Panel
          title="Новое правило автозакупки"
          icon={<Bot className="h-4 w-4 text-tag" />}
          action={
            <span className="text-xs text-slate-400">
              Правил: {state.rules.length} из {maxRules} (лимит этапа)
            </span>
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {field(
              'Торговая точка',
              <select value={shopId} onChange={(e) => setShopId(e.target.value)} className={`${inputCls} w-full`}>
                <option value="ALL">Все магазины</option>
                {state.shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            {field(
              'Товар',
              <select value={productId} onChange={(e) => setProductId(e.target.value)} className={`${inputCls} w-full`}>
                <option value="ALL">Любой доступный товар</option>
                {unlocked.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            {field(
              'Если остаток меньше (шт.)',
              <NumberInput
                min={1}
                max={100}
                value={minStockThreshold}
                onChange={setMinStockThreshold}
                className={`${inputCls} w-full font-mono`}
              />
            )}
            {field(
              'Заказать партию (шт.)',
              <NumberInput
                min={1}
                max={200}
                value={orderQuantity}
                onChange={setOrderQuantity}
                className={`${inputCls} w-full font-mono`}
              />
            )}
            {field(
              'Резерв в кассе (₽)',
              <NumberInput
                min={0}
                step={500}
                value={minCashReserve}
                onChange={setMinCashReserve}
                className={`${inputCls} w-full font-mono`}
              />
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-xs text-slate-400">
              Правило проверяется в конце каждого игрового дня. Если после заказа в кассе окажется меньше резерва, заказ
              не выполняется, а в журнал пишется отклонённая автозакупка с причиной.
            </p>
            <button type="submit" disabled={state.rules.length >= maxRules} className={btnPrimary}>
              <Plus className="h-4 w-4" />
              Добавить правило
            </button>
          </div>
          {state.rules.length >= maxRules && (
            <p className="mt-2 text-xs text-amber-300">
              Лимит правил достигнут. Следующий этап развития увеличит его.
            </p>
          )}
        </Panel>
      </form>

      <div className="space-y-3">
        {state.rules.length === 0 ? (
          <p className="rounded-xl border border-line bg-panel p-6 text-center text-sm text-slate-400">
            Правил пока нет. Создайте первое выше, и магазин начнёт сам пополнять полки.
          </p>
        ) : (
          state.rules.map((rule) => {
            const shopLabel =
              rule.shopId === 'ALL' ? 'Все точки' : (state.shops.find((s) => s.id === rule.shopId)?.name ?? rule.shopId);
            const productLabel =
              rule.productId === 'ALL'
                ? 'Все товары'
                : (state.catalog.find((p) => p.id === rule.productId)?.name ?? rule.productId);
            const stats = getRuleStats(state.ledger, rule.id);
            const watch = getRuleWatchlist(state, rule);
            return (
              <article key={rule.id} className="rounded-xl border border-line bg-panel p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      {shopLabel} · {productLabel}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Если остаток &lt; <strong className="text-slate-200">{rule.minStockThreshold} шт.</strong> → заказать{' '}
                      <strong className="text-tag">{rule.orderQuantity} шт.</strong>, но оставить в кассе не меньше{' '}
                      <strong className="text-amber-300">{rub(rule.minCashReserve)}</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onToggleRule(rule.id)}
                      aria-pressed={rule.enabled}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        rule.enabled
                          ? 'border-tag/50 bg-tag-dim text-tag'
                          : 'border-line bg-panel-2 text-slate-400'
                      }`}
                    >
                      {rule.enabled ? 'Включено' : 'На паузе'}
                    </button>
                    <button
                      onClick={() => onDeleteRule(rule.id)}
                      aria-label="Удалить правило"
                      className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <div className="rounded-lg bg-panel-2 px-3 py-2">
                    <dt className="text-slate-400">Сработало</dt>
                    <dd className="font-semibold text-white">{stats.fired} раз</dd>
                  </div>
                  <div className="rounded-lg bg-panel-2 px-3 py-2">
                    <dt className="text-slate-400">Потрачено</dt>
                    <dd className="font-semibold text-white">{rub(stats.spent)}</dd>
                  </div>
                  <div className="rounded-lg bg-panel-2 px-3 py-2">
                    <dt className="text-slate-400">Отклонено (резерв)</dt>
                    <dd className={`font-semibold ${stats.skipped > 0 ? 'text-rose-300' : 'text-white'}`}>
                      {stats.skipped}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-panel-2 px-3 py-2">
                    <dt className="text-slate-400">Последний раз</dt>
                    <dd className="font-semibold text-white">
                      {stats.lastFiredDay === null ? 'ещё не срабатывало' : `день ${stats.lastFiredDay}`}
                    </dd>
                  </div>
                </dl>

                <p className="mt-3 text-xs text-slate-300">
                  {watch.length === 0 ? (
                    'Сейчас все остатки выше порога, в конце дня заказывать нечего.'
                  ) : (
                    <>
                      <Zap className="mr-1 inline h-3.5 w-3.5 text-tag" />
                      Сработает в конце дня:{' '}
                      {watch
                        .slice(0, 5)
                        .map((w) => `${w.productName}${state.shops.length > 1 ? ` (${w.shopName})` : ''}: ${w.stock} шт.`)
                        .join('; ')}
                      {watch.length > 5 && ` и ещё ${watch.length - 5}`}
                    </>
                  )}
                </p>
              </article>
            );
          })
        )}
      </div>

      <Panel title="Что сделала автоматизация" icon={<Zap className="h-4 w-4 text-tag" />}>
        {autoEntries.length === 0 ? (
          <p className="text-xs text-slate-400">
            Пока ни одного срабатывания. Прожите день, и здесь появятся заказы с изменением остатка и кассы.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {autoEntries.map((e) => {
              const skipped = e.type === 'AUTO_SKIPPED';
              return (
                <li
                  key={e.id}
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    skipped ? 'border-rose-400/30 bg-rose-950/20 text-rose-200' : 'border-line bg-panel-2 text-slate-300'
                  }`}
                >
                  <span className="mr-2 text-slate-500">День {e.day}</span>
                  <strong className="text-white">{e.productName}</strong> · {e.shopName}:{' '}
                  {skipped ? (
                    e.comment
                  ) : (
                    <>
                      остаток {(e.stockAfter ?? 0) - e.quantity} → {e.stockAfter} шт., касса{' '}
                      {rub(e.cashAfter - e.cashDelta)} → {rub(e.cashAfter)}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
