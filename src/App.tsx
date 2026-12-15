import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Calendar,
  Download,
  Heart,
  Package,
  ReceiptText,
  RotateCcw,
  Scale,
  Upload,
  Wallet,
} from 'lucide-react';
import {
  buyStock,
  openNewBranch,
  reconcileLedger,
  resetDemandAdaptation,
  sellStock,
  simulateDays,
  transferStock,
  updateRetailPrice,
  upgradeBusiness,
  withdrawToOwner,
} from './engine/gameEngine';
import {
  clearSavedGameState,
  exportSaveToJson,
  importSaveFromJson,
  loadGameState,
  saveGameState,
} from './engine/storage';
import type { AutomationRule, GameState } from './types/game';
import { AdaptationTab, AuditTab } from './components/AdaptationAndAudit';
import {
  AutomationTab,
  InventoryTab,
} from './components/InventoryAndAutomation';
import { LedgerTable } from './components/LedgerTable';
import { ShopScene } from './components/ShopScene';

type TabKey = 'inventory' | 'automation' | 'adaptation' | 'ledger' | 'audit';

export default function App() {
  const [state, setState] = useState<GameState>(() => loadGameState());
  const [selectedShopId, setSelectedShopId] = useState<string>('shop_1');
  const [activeTab, setActiveTab] = useState<TabKey>('inventory');
  const [withdrawAmount, setWithdrawAmount] = useState<number>(1000);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Автосохранение в localStorage после каждого изменения
  useEffect(() => {
    saveGameState(state);
  }, [state]);

  const activeShop =
    state.shops.find((s) => s.id === selectedShopId) ?? state.shops[0];

  const audit = reconcileLedger(state);

  const notify = (type: 'ok' | 'error', text: string) => {
    setFeedback({ type, text });
  };

  const handleBuy = (shopId: string, productId: string, qty: number) => {
    const res = buyStock(state, shopId, productId, qty, 'MANUAL');
    if (!res.ok) {
      notify('error', res.error ?? 'Ошибка закупки');
      return;
    }
    setState(res.state);
    notify('ok', `Поставка принята (+${qty} шт.)`);
  };

  const handleSell = (shopId: string, productId: string, qty: number) => {
    const res = sellStock(state, shopId, productId, qty, 'MANUAL');
    if (!res.ok) {
      notify('error', res.error ?? 'Ошибка продажи');
      return;
    }
    setState(res.state);
    notify('ok', `Продажа проведена (−${qty} шт.)`);
  };

  const handleUpdatePrice = (
    shopId: string,
    productId: string,
    price: number
  ) => {
    setState((prev) => updateRetailPrice(prev, shopId, productId, price));
  };

  const handleWithdraw = () => {
    const res = withdrawToOwner(state, withdrawAmount);
    if (!res.ok) {
      notify('error', res.error ?? 'Не удалось вывести средства');
      return;
    }
    setState(res.state);
    notify(
      'ok',
      `Забрано себе: ${withdrawAmount.toLocaleString('ru-RU')} ₽ (учтено отдельно от кассы)`
    );
  };

  const handleUpgrade = () => {
    const res = upgradeBusiness(state);
    if (!res.ok) {
      notify('error', res.error ?? 'Условия перехода не выполнены');
      return;
    }
    setState(res.state);
    notify('ok', 'Бизнес перешёл на новый этап развития!');
  };

  const handleOpenBranch = () => {
    const res = openNewBranch(state);
    if (!res.ok) {
      notify('error', res.error ?? 'Не удалось открыть филиал');
      return;
    }
    setState(res.state);
    const newest = res.state.shops[res.state.shops.length - 1];
    setSelectedShopId(newest.id);
    notify('ok', `Открыт новый филиал: ${newest.name}`);
  };

  const handleTransfer = (
    fromShopId: string,
    toShopId: string,
    productId: string,
    qty: number
  ) => {
    const res = transferStock(state, fromShopId, toShopId, productId, qty);
    if (!res.ok) {
      notify('error', res.error ?? 'Ошибка перемещения');
      return;
    }
    setState(res.state);
    notify('ok', `Партия (${qty} шт.) перемещена между филиалами`);
  };

  const handleSimulate = (days: number) => {
    const beforeLen = state.ledger.length;
    const next = simulateDays(state, days);
    const createdOps = next.ledger.length - beforeLen;
    setState(next);
    notify(
      'ok',
      `Прошло дней: ${days}. Зафиксировано новых операций: ${createdOps}`
    );
  };

  const handleAddRule = (rule: Omit<AutomationRule, 'id'>) => {
    const newRule: AutomationRule = {
      ...rule,
      id: `rule_${Date.now()}`,
    };
    setState((prev) => ({
      ...prev,
      rules: [...prev.rules, newRule],
    }));
    notify('ok', 'Правило автозакупки добавлено');
  };

  const handleToggleRule = (ruleId: string) => {
    setState((prev) => ({
      ...prev,
      rules: prev.rules.map((r) =>
        r.id === ruleId ? { ...r, enabled: !r.enabled } : r
      ),
    }));
  };

  const handleDeleteRule = (ruleId: string) => {
    setState((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== ruleId),
    }));
    notify('ok', 'Правило удалено');
  };

  const handleResetAdaptation = () => {
    setState((prev) => resetDemandAdaptation(prev));
    notify(
      'ok',
      'Параметры адаптации сброшены к ×1.00 (история операций сохранена)'
    );
  };

  const handleExportSave = () => {
    const json = exportSaveToJson(state);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retail-sim-day-${state.day}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSave = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = importSaveFromJson(String(reader.result ?? ''));
      if (result.error || !result.state) {
        notify('error', result.error ?? 'Ошибка импорта файла');
        return;
      }
      setState(result.state);
      setSelectedShopId(result.state.shops[0].id);
      notify('ok', `Прогресс загружен (День ${result.state.day})`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleFullReset = () => {
    const fresh = clearSavedGameState();
    setState(fresh);
    setSelectedShopId(fresh.shops[0].id);
    notify('ok', 'Игра начата заново');
  };

  const tabs: { id: TabKey; label: string; icon: React.ReactNode; badge?: string }[] = [
    {
      id: 'inventory',
      label: 'Товары и цены',
      icon: <Package className="h-4 w-4" />,
    },
    {
      id: 'automation',
      label: 'Автоматизация',
      icon: <Bot className="h-4 w-4" />,
      badge: String(state.rules.filter((r) => r.enabled).length),
    },
    {
      id: 'adaptation',
      label: 'Адаптация спроса',
      icon: <Activity className="h-4 w-4" />,
      badge: String(state.adaptation.history.length),
    },
    {
      id: 'ledger',
      label: 'Журнал операций',
      icon: <ReceiptText className="h-4 w-4" />,
      badge: String(state.ledger.length),
    },
    {
      id: 'audit',
      label: 'Сверка итогов',
      icon: <Scale className="h-4 w-4" />,
      badge: audit.isBalanced ? 'OK' : '!',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-12">
      {/* Верхняя панель финансовых показателей */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 py-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-white">
                  От ларька до торговой сети
                </h1>
                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-emerald-400" />
                    День {state.day}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Heart className="h-3.5 w-3.5 text-rose-400" />
                    Лояльность: {state.reputation.toFixed(0)}%
                  </span>
                </div>
              </div>

              {/* Управление сейвом на мобильном и десктопе */}
              <div className="flex items-center gap-1.5 lg:hidden">
                <button
                  onClick={handleExportSave}
                  title="Экспорт сохранения"
                  className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white"
                >
                  <Download className="h-4 w-4" />
                </button>
                <button
                  onClick={handleFullReset}
                  title="Новая игра"
                  className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-rose-300"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Карточки счетов + вывод прибыли себе */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-emerald-300/80">
                  Касса магазина
                </div>
                <div className="font-mono text-sm sm:text-base font-bold text-emerald-400">
                  {state.businessCash.toLocaleString('ru-RU')} ₽
                </div>
              </div>

              <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 px-3.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-indigo-300/80">
                  Забрано игроком себе
                </div>
                <div className="font-mono text-sm sm:text-base font-bold text-indigo-300">
                  {state.ownerWithdrawn.toLocaleString('ru-RU')} ₽
                </div>
              </div>

              {/* Вывод средств владельцу */}
              <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1.5">
                <Wallet className="h-4 w-4 text-indigo-400 shrink-0" />
                <input
                  type="number"
                  min={100}
                  step={500}
                  value={withdrawAmount}
                  onChange={(e) =>
                    setWithdrawAmount(Math.max(1, Number(e.target.value)))
                  }
                  className="w-20 bg-transparent font-mono text-xs text-white focus:outline-none"
                />
                <button
                  onClick={handleWithdraw}
                  className="rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 px-2.5 py-1 text-xs font-medium text-indigo-200 transition cursor-pointer"
                >
                  Забрать себе
                </button>
              </div>

              {/* Кнопки сохранения/загрузки/сброса (десктоп) */}
              <div className="hidden lg:flex items-center gap-1.5">
                <button
                  onClick={handleExportSave}
                  title="Скачать JSON-сохранение"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Сейв
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  title="Загрузить JSON-сохранение"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Загрузить
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleImportSave}
                  className="hidden"
                />
                <button
                  onClick={handleFullReset}
                  title="Сбросить прогресс и начать заново"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-slate-300 hover:text-rose-300 hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Сброс
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pt-5 space-y-5">
        {/* Уведомление о результате последнего действия */}
        {feedback && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs sm:text-sm ${
              feedback.type === 'ok'
                ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              onClick={() => setFeedback(null)}
              className="ml-4 text-xs opacity-70 hover:opacity-100 cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        )}

        {/* Сцена магазина, полки и прогрессия */}
        <ShopScene
          state={state}
          activeShop={activeShop}
          onSelectShop={setSelectedShopId}
          onQuickBuy={handleBuy}
          onQuickSell={handleSell}
          onUpgrade={handleUpgrade}
          onOpenBranch={handleOpenBranch}
          onSimulate={handleSimulate}
        />

        {/* Навигация по разделам учёта */}
        <nav className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-slate-100 text-slate-950 font-semibold'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                }`}
              >
                {tab.icon}
                {tab.label}
                {tab.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-mono ${
                      active
                        ? 'bg-slate-950 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Активная вкладка */}
        {activeTab === 'inventory' && (
          <InventoryTab
            state={state}
            activeShop={activeShop}
            onBuy={handleBuy}
            onSell={handleSell}
            onUpdatePrice={handleUpdatePrice}
            onTransfer={handleTransfer}
          />
        )}

        {activeTab === 'automation' && (
          <AutomationTab
            state={state}
            onAddRule={handleAddRule}
            onToggleRule={handleToggleRule}
            onDeleteRule={handleDeleteRule}
          />
        )}

        {activeTab === 'adaptation' && (
          <AdaptationTab
            state={state}
            onResetAdaptation={handleResetAdaptation}
          />
        )}

        {activeTab === 'ledger' && <LedgerTable state={state} />}

        {activeTab === 'audit' && <AuditTab state={state} />}
      </main>
    </div>
  );
}
