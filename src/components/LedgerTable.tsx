import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { ledgerToCsv, summarizeEntries } from '../engine/analytics';
import type { GameState, LedgerEntry, OperationSource, OperationType } from '../types/game';
import { btnGhost, inputCls, Panel, rub, signedRub, styleOf } from './ui';

const TYPE_LABELS: Record<OperationType, { label: string; badge: string }> = {
  SALE: { label: 'Продажа', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  PURCHASE: { label: 'Закупка', badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  TRANSFER: { label: 'Перемещение', badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  OPEX: { label: 'Аренда', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  UPGRADE: { label: 'Расширение', badge: 'bg-yellow-400/15 text-yellow-200 border-yellow-400/30' },
  OWNER_DRAW: { label: 'Забрано себе', badge: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  OWNER_INVEST: { label: 'Возврат в кассу', badge: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30' },
  MISSED_SALE: { label: 'Упущенный спрос', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  AUTO_SKIPPED: { label: 'Автозаказ отклонён', badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
};

const SOURCE_LABELS: Record<OperationSource, string> = {
  MANUAL: 'Ручная',
  AUTO_RULE: 'Автоправило',
  SIMULATION: 'Поток дня',
};

/** Остаток товара до операции восстанавливается из записи: «после» минус изменение. */
function stockBefore(op: LedgerEntry): number | null {
  if (typeof op.stockAfter !== 'number') return null;
  switch (op.type) {
    case 'SALE':
      return op.stockAfter + op.quantity;
    case 'PURCHASE':
      return op.stockAfter - op.quantity;
    case 'TRANSFER':
      return op.comment.startsWith('Отправка') ? op.stockAfter + op.quantity : op.stockAfter - op.quantity;
    default:
      return op.stockAfter;
  }
}

function StockChange({ op }: { op: LedgerEntry }) {
  const before = stockBefore(op);
  if (before === null || typeof op.stockAfter !== 'number') return <span className="text-slate-600">—</span>;
  return (
    <span className="whitespace-nowrap">
      {before} → <strong className="text-white">{op.stockAfter}</strong> шт.
    </span>
  );
}

function CashChange({ op }: { op: LedgerEntry }) {
  return op.cashDelta > 0 ? (
    <span className="font-semibold text-emerald-400">{signedRub(op.cashDelta)}</span>
  ) : op.cashDelta < 0 ? (
    <span className="font-semibold text-amber-300">{signedRub(op.cashDelta)}</span>
  ) : (
    <span className="text-slate-500">0 ₽</span>
  );
}

export function LedgerTable({ state }: { state: GameState }) {
  const [search, setSearch] = useState('');
  const [shopFilter, setShopFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [oldFirst, setOldFirst] = useState(false);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const from = fromDay === '' ? -Infinity : Number(fromDay);
    const to = toDay === '' ? Infinity : Number(toDay);
    const rows = state.ledger.filter((e) => {
      if (shopFilter !== 'ALL' && e.shopId !== shopFilter) return false;
      if (typeFilter !== 'ALL' && e.type !== typeFilter) return false;
      if (sourceFilter !== 'ALL' && e.source !== sourceFilter) return false;
      if (e.day < from || e.day > to) return false;
      if (q) {
        return (
          e.comment.toLowerCase().includes(q) ||
          (e.productName?.toLowerCase().includes(q) ?? false) ||
          e.shopName.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return oldFirst ? [...rows].reverse() : rows;
  }, [state.ledger, search, shopFilter, typeFilter, sourceFilter, fromDay, toDay, oldFirst]);

  const totals = useMemo(() => summarizeEntries(filtered), [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const reset = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPage(1);
  };

  const exportCsv = () => {
    const blob = new Blob([ledgerToCsv(filtered)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-day-${state.day}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasFilters =
    search !== '' || shopFilter !== 'ALL' || typeFilter !== 'ALL' || sourceFilter !== 'ALL' || fromDay !== '' || toDay !== '';

  return (
    <div className="space-y-4">
      <Panel>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="search"
              value={search}
              onChange={(e) => reset(setSearch)(e.target.value)}
              placeholder="Товар, комментарий или точка"
              aria-label="Поиск по журналу"
              className={`${inputCls} w-full pl-9`}
            />
          </div>
          <select value={shopFilter} onChange={(e) => reset(setShopFilter)(e.target.value)} aria-label="Точка" className={inputCls}>
            <option value="ALL">Все точки ({state.shops.length})</option>
            {state.shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select value={typeFilter} onChange={(e) => reset(setTypeFilter)(e.target.value)} aria-label="Тип операции" className={inputCls}>
            <option value="ALL">Все типы</option>
            {Object.entries(TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <select value={sourceFilter} onChange={(e) => reset(setSourceFilter)(e.target.value)} aria-label="Источник" className={inputCls}>
            <option value="ALL">Все источники</option>
            {Object.entries(SOURCE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              value={fromDay}
              onChange={(e) => reset(setFromDay)(e.target.value)}
              placeholder="с дня"
              aria-label="С дня"
              className={`${inputCls} w-full font-mono`}
            />
            <input
              type="number"
              min={1}
              value={toDay}
              onChange={(e) => reset(setToDay)(e.target.value)}
              placeholder="по день"
              aria-label="По день"
              className={`${inputCls} w-full font-mono`}
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setOldFirst((v) => !v)} className={btnGhost}>
              {oldFirst ? 'Сначала старые' : 'Сначала новые'}
            </button>
            {hasFilters && (
              <button
                onClick={() => {
                  setSearch('');
                  setShopFilter('ALL');
                  setTypeFilter('ALL');
                  setSourceFilter('ALL');
                  setFromDay('');
                  setToDay('');
                  setPage(1);
                }}
                className={btnGhost}
              >
                Сбросить фильтры
              </button>
            )}
          </div>
          <button onClick={exportCsv} className={btnGhost} disabled={filtered.length === 0}>
            <Download className="h-3.5 w-3.5" />
            Скачать CSV ({filtered.length})
          </button>
        </div>
      </Panel>

      {/* Итоги по выбранным записям: ими удобно сверять отчёт со сверкой */}
      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
        {[
          ['Записей', String(filtered.length), 'text-white'],
          ['Выручка', rub(totals.revenue), 'text-emerald-300'],
          ['Закупки', rub(totals.purchases), 'text-sky-300'],
          ['Аренда', rub(totals.opex), 'text-amber-300'],
          ['Расширение', rub(totals.upgrades), 'text-yellow-200'],
          ['Результат', signedRub(totals.net), totals.net >= 0 ? 'text-emerald-300' : 'text-rose-300'],
        ].map(([k, v, c]) => (
          <div key={k} className="rounded-lg border border-line bg-panel px-3 py-2">
            <div className="text-slate-400">{k}</div>
            <div className={`font-display text-sm font-bold ${c}`}>{v}</div>
          </div>
        ))}
      </div>

      {filtered.length === 0 && (
        <p className="rounded-xl border border-line bg-panel p-6 text-center text-sm text-slate-400">
          Под эти фильтры записей нет. Измените условия поиска или прожите несколько дней.
        </p>
      )}

      {/* Таблица на широких экранах */}
      {filtered.length > 0 && (
        <div className="hidden overflow-x-auto rounded-2xl border border-line bg-panel lg:block">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line text-slate-400">
              <tr>
                <th className="px-3 py-3 font-medium">День</th>
                <th className="px-3 py-3 font-medium">Операция</th>
                <th className="px-3 py-3 font-medium">Точка</th>
                <th className="px-3 py-3 font-medium">Детали</th>
                <th className="px-3 py-3 text-right font-medium">Остаток товара</th>
                <th className="px-3 py-3 text-right font-medium">Изменение кассы</th>
                <th className="px-3 py-3 text-right font-medium">Касса после</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {pageItems.map((op) => (
                <tr key={op.id} className="hover:bg-panel-2/60">
                  <td className="px-3 py-2.5 text-slate-400">{op.day}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded border px-2 py-0.5 font-medium ${TYPE_LABELS[op.type].badge}`}>
                        {TYPE_LABELS[op.type].label}
                      </span>
                      <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[10px] text-slate-400">
                        {SOURCE_LABELS[op.source]}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">{op.shopName}</td>
                  <td className="px-3 py-2.5 text-slate-300">
                    {op.productName && (
                      <span className="mr-1.5 font-semibold text-white">
                        {styleOf(op.productId ?? '').emoji} {op.productName} × {op.quantity}:
                      </span>
                    )}
                    <span className="text-slate-400">{op.comment}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    <StockChange op={op} />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <CashChange op={op} />
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{rub(op.cashAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Карточки на узких экранах */}
      <div className="space-y-2 lg:hidden">
        {pageItems.map((op) => (
          <article key={op.id} className="rounded-xl border border-line bg-panel p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded border px-2 py-0.5 font-medium ${TYPE_LABELS[op.type].badge}`}>
                  {TYPE_LABELS[op.type].label}
                </span>
                <span className="text-slate-500">
                  день {op.day} · {SOURCE_LABELS[op.source]}
                </span>
              </div>
              <CashChange op={op} />
            </div>
            <p className="mt-2 text-slate-300">
              {op.productName && (
                <strong className="mr-1 text-white">
                  {styleOf(op.productId ?? '').emoji} {op.productName} × {op.quantity}.
                </strong>
              )}
              {op.comment}
            </p>
            <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-slate-400">
              <span>{op.shopName}</span>
              <span>
                остаток: <StockChange op={op} />
              </span>
              <span>касса после: {rub(op.cashAfter)}</span>
            </div>
          </article>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div>
          Показано {pageItems.length} из {filtered.length} (всего в журнале {state.ledger.length})
        </div>
        <div className="flex items-center gap-2">
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            aria-label="Строк на странице"
            className={`${inputCls} !py-1.5 text-xs`}
          >
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                по {n}
              </option>
            ))}
          </select>
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1} className={btnGhost}>
            <ChevronLeft className="h-3.5 w-3.5" />
            Назад
          </button>
          <span>
            {safePage} / {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={safePage >= totalPages}
            className={btnGhost}
          >
            Вперёд
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
