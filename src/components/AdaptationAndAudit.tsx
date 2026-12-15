import {
  Activity,
  CheckCircle2,
  RotateCcw,
  Scale,
  AlertCircle,
} from 'lucide-react';
import { isProductUnlocked, reconcileLedger } from '../engine/gameEngine';
import type { GameState } from '../types/game';

interface AdaptationTabProps {
  state: GameState;
  onResetAdaptation: () => void;
}

export function AdaptationTab({
  state,
  onResetAdaptation,
}: AdaptationTabProps) {
  const unlockedProducts = state.catalog.filter((p) =>
    isProductUnlocked(p, state.stage)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-white">
              Адаптация спроса по накопленным данным
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Коэффициенты (от 0.40 до 1.80) пересчитываются в конце каждого дня и
            влияют <strong>только на будущий поток покупателей</strong>, не
            меняя прошлые операции.
          </p>
        </div>

        <button
          onClick={onResetAdaptation}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
          Сбросить адаптацию (к 1.00)
        </button>
      </div>

      {/* Текущие коэффициенты спроса */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {unlockedProducts.map((product) => {
          const mult = state.adaptation.multipliers[product.id] ?? 1.0;
          const diffPct = Math.round((mult - 1) * 100);
          return (
            <div
              key={product.id}
              className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5"
            >
              <div className="text-xs font-medium text-slate-200">
                {product.name}
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-mono text-xl font-bold text-white">
                  ×{mult.toFixed(2)}
                </span>
                <span
                  className={`text-xs font-mono font-semibold ${
                    diffPct > 0
                      ? 'text-emerald-400'
                      : diffPct < 0
                        ? 'text-rose-400'
                        : 'text-slate-400'
                  }`}
                >
                  {diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`} к базе
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    mult >= 1 ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.max(10, ((mult - 0.4) / 1.4) * 100))}%`,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Журнал причин изменения весов */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
          История изменений коэффициентов (какие данные повлияли на систему)
        </h4>
        {state.adaptation.history.length === 0 ? (
          <p className="text-xs text-slate-500">
            Веса пока находятся на базовом уровне (×1.00). Проживите несколько
            дней, измените цены или допустите дефицит товара, чтобы увидеть работу
            адаптации.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {state.adaptation.history.map((item, idx) => (
              <div
                key={`${item.day}_${item.productId}_${idx}`}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-mono text-slate-500 mr-2">
                    День {item.day}
                  </span>
                  <strong className="text-slate-200">{item.productName}:</strong>{' '}
                  <span className="text-slate-400">{item.reason}</span>
                </div>
                <div className="font-mono shrink-0">
                  <span className="text-slate-400">
                    ×{item.oldMultiplier.toFixed(2)}
                  </span>{' '}
                  →{' '}
                  <span
                    className={
                      item.newMultiplier > item.oldMultiplier
                        ? 'text-emerald-400 font-semibold'
                        : 'text-rose-400 font-semibold'
                    }
                  >
                    ×{item.newMultiplier.toFixed(2)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function AuditTab({ state }: { state: GameState }) {
  const audit = reconcileLedger(state);

  return (
    <div className="space-y-4">
      {/* Статус сверки */}
      <div
        className={`flex items-center justify-between rounded-xl border p-4 ${
          audit.isBalanced
            ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
            : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
        }`}
      >
        <div className="flex items-center gap-3">
          {audit.isBalanced ? (
            <CheckCircle2 className="h-6 w-6 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="h-6 w-6 text-rose-400 shrink-0" />
          )}
          <div>
            <div className="text-sm font-semibold">
              {audit.isBalanced
                ? 'Бухгалтерская сверка пройдена: итоги полностью сходятся с журналом операций'
                : 'Обнаружено расхождение между кассой и журналом'}
            </div>
            <div className="text-xs opacity-80">
              Проверено записей: {state.ledger.length} • Расхождение кассы:{' '}
              {audit.cashDiscrepancy} ₽ • Расхождение личного счёта:{' '}
              {audit.ownerDiscrepancy} ₽
            </div>
          </div>
        </div>
        <Scale className="h-6 w-6 opacity-60 hidden sm:block" />
      </div>

      {/* Детализация статей и формула */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5 text-sm">
          <h3 className="font-semibold text-white mb-2">
            Отчёт о движении средств за весь период
          </h3>
          <div className="flex justify-between text-slate-300">
            <span>Стартовый капитал бизнеса:</span>
            <span className="font-mono">
              {audit.initialCash.toLocaleString('ru-RU')} ₽
            </span>
          </div>
          <div className="flex justify-between text-emerald-400">
            <span>+ Выручка от продаж (SALE):</span>
            <span className="font-mono">
              +{audit.revenue.toLocaleString('ru-RU')} ₽
            </span>
          </div>
          <div className="flex justify-between text-amber-300">
            <span>− Закупка товаров (PURCHASE):</span>
            <span className="font-mono">
              −{audit.purchases.toLocaleString('ru-RU')} ₽
            </span>
          </div>
          <div className="flex justify-between text-amber-300">
            <span>− Аренда точек (OPEX):</span>
            <span className="font-mono">
              −{audit.opex.toLocaleString('ru-RU')} ₽
            </span>
          </div>
          <div className="flex justify-between text-amber-300">
            <span>− Расширение и филиалы (UPGRADE):</span>
            <span className="font-mono">
              −{audit.upgrades.toLocaleString('ru-RU')} ₽
            </span>
          </div>
          <div className="border-t border-slate-800 pt-2 flex justify-between font-semibold">
            <span className="text-slate-200">
              Чистый операционный результат (Выручка − Расходы):
            </span>
            <span
              className={`font-mono ${
                audit.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {audit.netProfit >= 0 ? '+' : ''}
              {audit.netProfit.toLocaleString('ru-RU')} ₽
            </span>
          </div>
          <div className="flex justify-between text-indigo-300">
            <span>− Забрано владельцем себе (OWNER_DRAW):</span>
            <span className="font-mono">
              −{audit.ownerDraws.toLocaleString('ru-RU')} ₽
            </span>
          </div>
          <div className="border-t border-slate-800 pt-2 flex justify-between text-base font-bold text-white">
            <span>Расчётный остаток в кассе бизнеса:</span>
            <span className="font-mono">
              {audit.expectedBusinessCash.toLocaleString('ru-RU')} ₽
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 text-xs text-slate-300">
          <h3 className="text-sm font-semibold text-white">
            Как устроен учёт и разделение денег
          </h3>
          <p>
            <strong>1. Разделение счетов:</strong> деньги магазина (
            <span className="font-mono text-emerald-400">
              {audit.actualBusinessCash.toLocaleString('ru-RU')} ₽
            </span>
            ) используются для закупок, аренды и открытия филиалов. Деньги,
            которые игрок забрал себе (
            <span className="font-mono text-indigo-300">
              {state.ownerWithdrawn.toLocaleString('ru-RU')} ₽
            </span>
            ), выводятся из оборота и учитываются отдельно.
          </p>
          <p>
            <strong>2. Состав расходов периода:</strong> в расходы входят все
            оплаченные партии товаров, ежедневная аренда открытых точек и
            инвестиции в расширение бизнеса.
          </p>
          <p>
            <strong>3. Нефинансовые события:</strong> отказы из-за пустых полок
            (упущенный спрос: <strong>{audit.missedSalesCount}</strong>) и
            пропущенные автозакупки из-за страхового резерва (
            <strong>{audit.autoSkippedCount}</strong>) фиксируются с суммой{' '}
            <span className="font-mono">0 ₽</span>, но влияют на лояльность и
            адаптацию.
          </p>
        </div>
      </div>
    </div>
  );
}
