import { useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { GameState, OperationSource, OperationType } from '../types/game';

const TYPE_LABELS: Record<OperationType, { label: string; badge: string }> = {
  SALE: {
    label: 'Продажа',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  PURCHASE: {
    label: 'Закупка / Перемещение',
    badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  },
  OPEX: {
    label: 'Аренда (OPEX)',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  UPGRADE: {
    label: 'Расширение',
    badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  },
  OWNER_DRAW: {
    label: 'Вывод игроку',
    badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  },
  MISSED_SALE: {
    label: 'Упущенный спрос',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  },
  AUTO_SKIPPED: {
    label: 'Автопропуск (резерв)',
    badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  },
};

const SOURCE_LABELS: Record<OperationSource, string> = {
  MANUAL: 'Ручная',
  AUTO_RULE: 'Автоправило',
  SIMULATION: 'Поток дня',
};

const PAGE_SIZE = 25;

export function LedgerTable({ state }: { state: GameState }) {
  const [search, setSearch] = useState('');
  const [shopFilter, setShopFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const filtered = state.ledger.filter((entry) => {
    if (shopFilter !== 'ALL' && entry.shopId !== shopFilter) return false;
    if (typeFilter !== 'ALL' && entry.type !== typeFilter) return false;
    if (sourceFilter !== 'ALL' && entry.source !== sourceFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const inComment = entry.comment.toLowerCase().includes(q);
      const inProduct = entry.productName?.toLowerCase().includes(q) ?? false;
      const inShop = entry.shopName.toLowerCase().includes(q);
      if (!inComment && !inProduct && !inShop) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  return (
    <div className="space-y-4">
      {/* Панель поиска и мульти-фильтрации */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Поиск по товару, комментарию или точке..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <select
          value={shopFilter}
          onChange={(e) => {
            setShopFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
        >
          <option value="ALL">Все точки ({state.shops.length})</option>
          {state.shops.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
        >
          <option value="ALL">Все типы операций</option>
          {Object.entries(TYPE_LABELS).map(([key, cfg]) => (
            <option key={key} value={key}>
              {cfg.label}
            </option>
          ))}
        </select>

        <select
          value={sourceFilter}
          onChange={(e) => {
            setSourceFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
        >
          <option value="ALL">Все источники</option>
          {Object.entries(SOURCE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {/* Таблица операций */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950/60 uppercase text-slate-400">
            <tr>
              <th className="px-3 py-3">День</th>
              <th className="px-3 py-3">Тип / Источник</th>
              <th className="px-3 py-3">Магазин</th>
              <th className="px-3 py-3">Детали операции</th>
              <th className="px-3 py-3 text-right">Остаток товара</th>
              <th className="px-3 py-3 text-right">Сумма (касса)</th>
              <th className="px-3 py-3 text-right">Касса после</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {pageItems.map((op) => {
              const typeMeta = TYPE_LABELS[op.type];
              return (
                <tr key={op.id} className="hover:bg-slate-800/30">
                  <td className="px-3 py-2.5 font-mono text-slate-400">
                    День {op.day}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-2 py-0.5 font-medium ${typeMeta.badge}`}
                      >
                        {typeMeta.label}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                        {SOURCE_LABELS[op.source]}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">{op.shopName}</td>
                  <td className="px-3 py-2.5 text-slate-200">
                    {op.productName && (
                      <span className="font-semibold text-white mr-1.5">
                        {op.productName} ({op.quantity} шт.):
                      </span>
                    )}
                    <span className="text-slate-400">{op.comment}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                    {typeof op.stockAfter === 'number'
                      ? `${op.stockAfter} шт.`
                      : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold">
                    {op.cashDelta > 0 ? (
                      <span className="text-emerald-400">
                        +{op.cashDelta.toLocaleString('ru-RU')} ₽
                      </span>
                    ) : op.cashDelta < 0 ? (
                      <span className="text-amber-300">
                        {op.cashDelta.toLocaleString('ru-RU')} ₽
                      </span>
                    ) : (
                      <span className="text-slate-500">0 ₽</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                    {op.cashAfter.toLocaleString('ru-RU')} ₽
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Пагинация */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div>
          Показано {pageItems.length} из {filtered.length} записей (всего в
          журнале: {state.ledger.length})
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={safePage <= 1}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Назад
          </button>
          <span className="font-mono">
            Стр. {safePage} / {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={safePage >= totalPages}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-200 disabled:opacity-40 cursor-pointer"
          >
            Вперёд
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
