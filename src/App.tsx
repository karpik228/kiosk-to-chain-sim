import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  Download,
  Heart,
  Package,
  ReceiptText,
  RotateCcw,
  Scale,
  Store,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  buyStock,
  investFromOwner,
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
  cashAndStockDelta,
  cashRunwayDays,
  isBankrupt,
  summarizeEntries,
} from './engine/analytics';
import type { PeriodSummary } from './engine/analytics';
import {
  clearSavedGameState,
  exportSaveToJson,
  importSaveFromJson,
  loadGameState,
  saveGameState,
} from './engine/storage';
import type {
  AdaptationChangeLog,
  AutomationRule,
  GameState,
} from './types/game';
import { AdaptationTab, AuditTab } from './components/AdaptationAndAudit';
import { AutomationTab, InventoryTab } from './components/InventoryAndAutomation';
import { LedgerTable } from './components/LedgerTable';
import { buildSceneBatch, ShopScene } from './components/ShopScene';
import type { SceneBatch } from './components/ShopScene';
import {
  btnGhost,
  btnPrimary,
  inputCls,
  Meter,
  NumberInput,
  rub,
  signedRub,
  useFlash,
} from './components/ui';
import type { ToastData } from './components/ui';

type TabKey = 'inventory' | 'automation' | 'adaptation' | 'ledger' | 'audit';
type SaveStatus = 'saving' | 'saved' | 'error';

interface PeriodReport {
  fromDay: number;
  toDay: number;
  cashBefore: number;
  cashAfter: number;
  summary: PeriodSummary;
  adaptation: { name: string; from: number; to: number }[];
}

export default function App() {
  const [initial, setInitial] = useState<GameState | null>(null);

  useEffect(() => {
    let alive = true;
    loadGameState().then((s) => alive && setInitial(s));
    return () => {
      alive = false;
    };
  }, []);

  if (!initial) {
    return (
      <div className="grid min-h-screen place-items-center text-sm text-slate-400">
        Открываем магазин…
      </div>
    );
  }
  return <Game initial={initial} />;
}

function Kpi({
  label,
  value,
  sub,
  flashValue,
  accent,
  children,
}: {
  label: string;
  value: string;
  sub?: string;
  flashValue: number;
  accent: string;
  children?: ReactNode;
}) {
  const flash = useFlash(flashValue);
  return (
    <div className={`min-w-0 rounded-xl border border-line bg-panel px-3 py-2 ${flash}`}>
      <div className="truncate text-[11px] text-slate-400">{label}</div>
      <div className={`truncate font-display text-sm font-bold sm:text-base ${accent}`}>{value}</div>
      {sub && <div className="truncate text-[10px] text-slate-500">{sub}</div>}
      {children}
    </div>
  );
}

function Game({ initial }: { initial: GameState }) {
  const [state, setState] = useState<GameState>(initial);
  const [selectedShopId, setSelectedShopId] = useState<string>(initial.shops[0].id);
  const [activeTab, setActiveTab] = useState<TabKey>('inventory');
  const [batch, setBatch] = useState<SceneBatch | null>(null);
  const [report, setReport] = useState<PeriodReport | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [walletOpen, setWalletOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [walletAmount, setWalletAmount] = useState(1000);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastId = useRef(0);
  const latest = useRef(state);
  latest.current = state;
  const saveInFlight = useRef(false);
  const saveQueued = useRef(false);

  // Отложенное фоновое сохранение в окно простоя браузера, чтобы не тормозить серию пропусков дней
  useEffect(() => {
    setSaveStatus('saving');
    let cancelled = false;
    let idleHandle: number | null = null;

    const flushSave = async () => {
      if (cancelled) return;
      if (saveInFlight.current) {
        saveQueued.current = true;
        return;
      }
      saveInFlight.current = true;
      do {
        saveQueued.current = false;
        const ok = await saveGameState(latest.current);
        if (!cancelled) {
          setSaveStatus(ok ? 'saved' : 'error');
        }
      } while (saveQueued.current && !cancelled);
      saveInFlight.current = false;
    };

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      if ('requestIdleCallback' in window) {
        idleHandle = window.requestIdleCallback(() => {
          void flushSave();
        }, { timeout: 2500 });
      } else {
        void flushSave();
      }
    }, 1500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idleHandle !== null && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleHandle);
      }
    };
  }, [state]);

  // При сворачивании вкладки сохраняем сразу
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') void saveGameState(latest.current);
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.tone === 'error' ? 9000 : 5500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setWalletOpen(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeShop = state.shops.find((s) => s.id === selectedShopId) ?? state.shops[0];
  const audit = useMemo(() => reconcileLedger(state), [state]);
  const runway = cashRunwayDays(state);
  const bankrupt = isBankrupt(state);

  const push = (tone: ToastData['tone'], title: string, lines?: string[]) => {
    toastId.current += 1;
    setToast({ id: toastId.current, tone, title, lines });
  };

  /** Применяет новое состояние и запускает анимацию по новым записям журнала. */
  const commit = (before: GameState, next: GameState) => {
    const created = next.ledger.length - before.ledger.length;
    const fresh = created > 0 ? next.ledger.slice(0, created).reverse() : [];
    setState(next);
    setBatch(buildSceneBatch(fresh, before.day, next.day));
    return fresh;
  };

  const productName = (id: string) => state.catalog.find((p) => p.id === id)?.name ?? id;

  const handleBuy = (shopId: string, productId: string, qty: number) => {
    const res = buyStock(state, shopId, productId, qty, 'MANUAL');
    if (!res.ok) {
      push('error', 'Закупка не проведена', [res.error ?? 'Ошибка закупки']);
      return;
    }
    commit(state, res.state);
    const d = cashAndStockDelta(state, res.state, shopId, productId);
    push('ok', 'Поставка принята', [
      `${productName(productId)}: ${d.stockBefore} → ${d.stockAfter} шт.`,
      `Касса: ${rub(d.cashBefore)} → ${rub(d.cashAfter)}`,
    ]);
  };

  const handleSell = (shopId: string, productId: string, qty: number) => {
    const res = sellStock(state, shopId, productId, qty, 'MANUAL');
    if (!res.ok) {
      push('error', 'Продажа не проведена', [res.error ?? 'Ошибка продажи']);
      return;
    }
    commit(state, res.state);
    const d = cashAndStockDelta(state, res.state, shopId, productId);
    push('ok', 'Продажа проведена', [
      `${productName(productId)}: ${d.stockBefore} → ${d.stockAfter} шт.`,
      `Касса: ${rub(d.cashBefore)} → ${rub(d.cashAfter)}`,
    ]);
  };

  const handleUpdatePrice = (shopId: string, productId: string, price: number) => {
    setState((prev) => updateRetailPrice(prev, shopId, productId, price));
  };

  const handleWithdraw = () => {
    const res = withdrawToOwner(state, walletAmount);
    if (!res.ok) {
      push('error', 'Деньги не выведены', [res.error ?? 'Не удалось вывести средства']);
      return;
    }
    commit(state, res.state);
    push('ok', `Забрано себе: ${rub(walletAmount)}`, [
      `Касса магазина: ${rub(state.businessCash)} → ${rub(res.state.businessCash)}`,
      `Лично у вас: ${rub(state.ownerWithdrawn)} → ${rub(res.state.ownerWithdrawn)}`,
    ]);
  };

  const handleInvest = () => {
    const res = investFromOwner(state, walletAmount);
    if (!res.ok) {
      push('error', 'Деньги не вложены', [res.error ?? 'Не удалось вернуть деньги']);
      return;
    }
    commit(state, res.state);
    push('ok', `Возвращено в кассу: ${rub(walletAmount)}`, [
      `Касса магазина: ${rub(state.businessCash)} → ${rub(res.state.businessCash)}`,
      `Лично у вас: ${rub(state.ownerWithdrawn)} → ${rub(res.state.ownerWithdrawn)}`,
    ]);
  };

  const handleUpgrade = () => {
    const res = upgradeBusiness(state);
    if (!res.ok) {
      push('error', 'Условия перехода не выполнены', [res.error ?? '']);
      return;
    }
    commit(state, res.state);
    setSelectedShopId(res.state.shops[0].id);
    push('ok', 'Бизнес вышел на новый этап', [
      `Касса: ${rub(state.businessCash)} → ${rub(res.state.businessCash)}`,
      'Открылись новые товары и возможности — смотрите блок «Развитие бизнеса»',
    ]);
  };

  const handleOpenBranch = () => {
    const res = openNewBranch(state);
    if (!res.ok) {
      push('error', 'Филиал не открыт', [res.error ?? '']);
      return;
    }
    commit(state, res.state);
    const newest = res.state.shops[res.state.shops.length - 1];
    setSelectedShopId(newest.id);
    push('ok', `Открыт филиал: ${newest.name}`, [
      `Касса: ${rub(state.businessCash)} → ${rub(res.state.businessCash)}`,
      'На полки уже привезена стартовая партия, она входит в стоимость открытия',
    ]);
  };

  const handleTransfer = (from: string, to: string, productId: string, qty: number) => {
    const res = transferStock(state, from, to, productId, qty);
    if (!res.ok) {
      push('error', 'Перемещение не выполнено', [res.error ?? '']);
      return;
    }
    commit(state, res.state);
    const a = cashAndStockDelta(state, res.state, from, productId);
    const b = cashAndStockDelta(state, res.state, to, productId);
    push('ok', `Перемещено ${qty} шт.`, [
      `Отправитель: ${a.stockBefore} → ${a.stockAfter} шт.`,
      `Получатель: ${b.stockBefore} → ${b.stockAfter} шт.`,
      'Деньги не затронуты',
    ]);
  };

  const handleSimulate = (days: number) => {
    const next = simulateDays(state, days);
    const fresh = commit(state, next);
    const summary = summarizeEntries(fresh);

    const changes = new Map<string, { name: string; from: number; to: number }>();
    const fresher: AdaptationChangeLog[] = next.adaptation.history.filter((h) => h.day > state.day);
    for (let i = fresher.length - 1; i >= 0; i--) {
      const h = fresher[i];
      const prev = changes.get(h.productId);
      changes.set(h.productId, {
        name: h.productName,
        from: prev ? prev.from : h.oldMultiplier,
        to: h.newMultiplier,
      });
    }

    setReport({
      fromDay: state.day,
      toDay: next.day,
      cashBefore: state.businessCash,
      cashAfter: next.businessCash,
      summary,
      adaptation: Array.from(changes.values()).filter((c) => c.from !== c.to),
    });
    push('ok', days === 1 ? `День ${state.day} прожит` : `Прожито дней: ${days}`, [
      `Новых операций: ${fresh.length}`,
      `Касса: ${rub(state.businessCash)} → ${rub(next.businessCash)}`,
    ]);
  };

  const handleAddRule = (rule: Omit<AutomationRule, 'id'>) => {
    setState((prev) => ({ ...prev, rules: [...prev.rules, { ...rule, id: `rule_${Date.now()}` }] }));
    push('ok', 'Правило добавлено', ['Оно проверяется в конце каждого игрового дня']);
  };

  const handleToggleRule = (ruleId: string) => {
    setState((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r)),
    }));
  };

  const handleDeleteRule = (ruleId: string) => {
    setState((prev) => ({ ...prev, rules: prev.rules.filter((r) => r.id !== ruleId) }));
    push('ok', 'Правило удалено', ['Журнал уже сработавших операций сохранён']);
  };

  const handleResetAdaptation = () => {
    setState((prev) => resetDemandAdaptation(prev));
    push('ok', 'Адаптация сброшена', ['Коэффициенты спроса вернулись к ×1.00, проведённые операции не изменились']);
  };

  const handleExportSave = () => {
    const blob = new Blob([exportSaveToJson(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retail-sim-day-${state.day}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMenuOpen(false);
  };

  const handleImportSave = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = importSaveFromJson(String(reader.result ?? ''));
      if (result.error || !result.state) {
        push('error', 'Сохранение не загружено', [result.error ?? 'Ошибка импорта файла']);
        return;
      }
      setState(result.state);
      setSelectedShopId(result.state.shops[0].id);
      setBatch(null);
      setReport(null);
      push('ok', `Прогресс загружен: день ${result.state.day}`);
    };
    reader.readAsText(file);
    e.target.value = '';
    setMenuOpen(false);
  };

  const handleFullReset = async () => {
    if (!window.confirm('Начать заново? Весь прогресс и журнал операций будут удалены.')) return;
    const fresh = await clearSavedGameState();
    setState(fresh);
    setSelectedShopId(fresh.shops[0].id);
    setBatch(null);
    setReport(null);
    setMenuOpen(false);
    push('ok', 'Игра начата заново');
  };

  const tabs: { id: TabKey; label: string; short: string; icon: ReactNode; badge?: string }[] = [
    { id: 'inventory', label: 'Товары и цены', short: 'Товары', icon: <Package className="h-4 w-4" /> },
    {
      id: 'automation',
      label: 'Автоматизация',
      short: 'Авто',
      icon: <Bot className="h-4 w-4" />,
      badge: String(state.rules.filter((r) => r.enabled).length),
    },
    {
      id: 'adaptation',
      label: 'Адаптация спроса',
      short: 'Спрос',
      icon: <Activity className="h-4 w-4" />,
      badge: String(state.adaptation.history.length),
    },
    {
      id: 'ledger',
      label: 'Журнал операций',
      short: 'Журнал',
      icon: <ReceiptText className="h-4 w-4" />,
      badge: state.ledger.length > 999 ? '999+' : String(state.ledger.length),
    },
    {
      id: 'audit',
      label: 'Сверка итогов',
      short: 'Итоги',
      icon: <Scale className="h-4 w-4" />,
      badge: audit.isBalanced ? 'OK' : '!',
    },
  ];

  const saveLabel =
    saveStatus === 'saved'
      ? 'Сохранено'
      : saveStatus === 'saving'
        ? 'Сохраняю…'
        : 'Не сохранено: скачайте сейв';

  return (
    <div className="min-h-screen pb-28 md:pb-12">
      {/* Верхняя панель: деньги и показатели всегда на виду */}
      <header className="z-30 border-b border-line bg-ink/95 backdrop-blur md:sticky md:top-0">
        <div className="mx-auto max-w-7xl px-3 py-3 sm:px-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-tag text-ink">
                <Store className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h1 className="truncate font-display text-sm font-bold text-white sm:text-base">
                  От ларька до сети
                </h1>
                <p className="text-[11px] text-slate-400">День {state.day}</p>
              </div>
            </div>

            <div className="relative flex items-center gap-2">
              <span
                role="status"
                className={`hidden text-[11px] sm:inline ${
                  saveStatus === 'error' ? 'font-semibold text-rose-300' : 'text-slate-500'
                }`}
              >
                {saveLabel}
              </span>
              <button
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                className={btnGhost}
              >
                Игра
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-full z-40 mt-2 w-60 rounded-xl border border-line bg-panel p-2 shadow-2xl">
                  <p
                    className={`px-2 pb-2 text-[11px] sm:hidden ${
                      saveStatus === 'error' ? 'text-rose-300' : 'text-slate-500'
                    }`}
                  >
                    {saveLabel}
                  </p>
                  <button onClick={handleExportSave} className={`${btnGhost} w-full justify-start`}>
                    <Download className="h-3.5 w-3.5" /> Скачать сохранение (JSON)
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className={`${btnGhost} mt-1.5 w-full justify-start`}
                  >
                    <Upload className="h-3.5 w-3.5" /> Загрузить сохранение
                  </button>
                  <button
                    onClick={handleFullReset}
                    className={`${btnGhost} mt-1.5 w-full justify-start text-rose-300`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Начать заново
                  </button>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleImportSave}
                className="hidden"
              />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Kpi
              label="Касса магазина"
              value={rub(state.businessCash)}
              sub={
                Number.isFinite(runway)
                  ? `хватит на ${Math.floor(runway)} дн. аренды`
                  : undefined
              }
              flashValue={state.businessCash}
              accent="text-emerald-300"
            />
            <Kpi
              label="Выручка за всё время"
              value={rub(audit.revenue)}
              sub={`расходы ${rub(audit.totalExpenses)}`}
              flashValue={audit.revenue}
              accent="text-white"
            />
            <Kpi
              label="Чистый результат"
              value={signedRub(audit.netProfit)}
              sub="выручка − расходы"
              flashValue={audit.netProfit}
              accent={audit.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}
            />
            <div className="relative min-w-0">
              <button
                onClick={() => setWalletOpen((v) => !v)}
                aria-expanded={walletOpen}
                className="w-full cursor-pointer text-left"
              >
                <Kpi
                  label="Забрано себе (отдельно)"
                  value={rub(state.ownerWithdrawn)}
                  sub="нажмите, чтобы забрать или вернуть"
                  flashValue={state.ownerWithdrawn}
                  accent="text-violet-300"
                />
              </button>
              {walletOpen && (
                <div className="absolute left-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-panel p-3 shadow-2xl">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Wallet className="h-3.5 w-3.5 text-violet-300" /> Личные деньги владельца
                    </h3>
                    <button
                      onClick={() => setWalletOpen(false)}
                      aria-label="Закрыть"
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <NumberInput
                    min={1}
                    step={500}
                    value={walletAmount}
                    onChange={setWalletAmount}
                    aria-label="Сумма"
                    className={`${inputCls} w-full font-mono`}
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[500, 1000, 5000].map((v) => (
                      <button key={v} onClick={() => setWalletAmount(v)} className={btnGhost}>
                        {rub(v)}
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button onClick={handleWithdraw} className={btnPrimary}>
                      Забрать себе
                    </button>
                    <button onClick={handleInvest} className={btnGhost}>
                      Вернуть в кассу
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] leading-snug text-slate-400">
                    Забранные деньги не участвуют в закупках и аренде. Если касса опустеет, их можно вернуть в бизнес.
                  </p>
                </div>
              )}
            </div>
            <Kpi
              label="Лояльность покупателей"
              value={`${Math.round(state.reputation)}%`}
              flashValue={Math.round(state.reputation)}
              accent="text-white"
            >
              <div className="mt-1 flex items-center gap-1.5">
                <Heart className="h-3 w-3 shrink-0 text-rose-400" />
                <Meter value={state.reputation} max={100} tone="good" label="Лояльность" />
              </div>
            </Kpi>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-3 pt-4 sm:px-4">
        {bankrupt ? (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-400/50 bg-rose-950/30 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-300" />
              <div className="text-sm text-rose-100">
                <strong>Бизнес в тупике.</strong> В кассе {rub(state.businessCash)} — меньше дневной аренды, а товара нигде нет, так что продавать нечего.
                {state.ownerWithdrawn > 0
                  ? ' Верните ранее забранные деньги в кассу и закупите товар.'
                  : ' Начните игру заново или загрузите сохранение.'}
              </div>
            </div>
            {state.ownerWithdrawn > 0 && (
              <button
                onClick={() => {
                  const res = investFromOwner(state, state.ownerWithdrawn);
                  if (res.ok) {
                    commit(state, res.state);
                    push('ok', `Возвращено в кассу: ${rub(state.ownerWithdrawn)}`);
                  }
                }}
                className={btnPrimary}
              >
                Вернуть {rub(state.ownerWithdrawn)} в кассу
              </button>
            )}
          </div>
        ) : (
          Number.isFinite(runway) &&
          runway < 3 && (
            <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-400/40 bg-amber-950/20 p-3 text-sm text-amber-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Денег в кассе хватит меньше чем на 3 дня аренды ({rub(state.businessCash)}). Если не хватит на аренду, она спишется частично, а лояльность упадёт.
              </span>
            </div>
          )
        )}

        <ShopScene
          state={state}
          activeShop={activeShop}
          totalRevenue={audit.revenue}
          batch={batch}
          onSelectShop={setSelectedShopId}
          onQuickBuy={handleBuy}
          onQuickSell={handleSell}
          onUpgrade={handleUpgrade}
          onOpenBranch={handleOpenBranch}
          onSimulate={handleSimulate}
        />

        {report && (
          <section className="rounded-2xl border border-tag/40 bg-panel p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-white">
                  Итоги периода: {report.toDay - report.fromDay === 1 ? `день ${report.fromDay}` : `дни ${report.fromDay}–${report.toDay - 1}`}
                </h2>
                <p className="text-xs text-slate-400">
                  Касса {rub(report.cashBefore)} → {rub(report.cashAfter)}. Все цифры посчитаны по записям журнала за этот период.
                </p>
              </div>
              <button onClick={() => setReport(null)} aria-label="Закрыть итоги" className="text-slate-400 hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 lg:grid-cols-7">
              {[
                ['Выручка', rub(report.summary.revenue), 'text-emerald-300'],
                ['Расходы', rub(report.summary.expenses), 'text-amber-300'],
                [
                  'Результат',
                  signedRub(report.summary.net),
                  report.summary.net >= 0 ? 'text-emerald-300' : 'text-rose-300',
                ],
                ['Продано, шт.', String(report.summary.unitsSold), 'text-white'],
                ['Упущено продаж', String(report.summary.missedSales), report.summary.missedSales > 0 ? 'text-rose-300' : 'text-white'],
                ['Автозакупок', `${report.summary.autoOrders} (${rub(report.summary.autoSpent)})`, 'text-violet-300'],
                ['Автозаказов отклонено', String(report.summary.autoSkipped), report.summary.autoSkipped > 0 ? 'text-rose-300' : 'text-white'],
              ].map(([k, v, c]) => (
                <div key={k} className="rounded-lg bg-panel-2 px-3 py-2">
                  <dt className="text-slate-400">{k}</dt>
                  <dd className={`font-display text-sm font-bold ${c}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-slate-300">
              {report.adaptation.length === 0 ? (
                'Коэффициенты спроса за период не менялись.'
              ) : (
                <>
                  Спрос изменился:{' '}
                  {report.adaptation.map((c, i) => (
                    <span key={c.name}>
                      {i > 0 && '; '}
                      {c.name} ×{c.from.toFixed(2)} → <strong className={c.to > c.from ? 'text-emerald-300' : 'text-rose-300'}>×{c.to.toFixed(2)}</strong>
                    </span>
                  ))}
                  . Подробности на вкладке «Адаптация спроса».
                </>
              )}
            </p>
          </section>
        )}

        {/* Навигация по разделам учёта */}
        <nav aria-label="Разделы учёта" className="hidden flex-wrap gap-2 border-b border-line pb-3 md:flex">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-tag font-bold text-ink'
                    : 'border border-line bg-panel text-slate-300 hover:border-slate-500'
                }`}
              >
                {tab.icon}
                {tab.label}
                {tab.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      active ? 'bg-ink text-tag' : 'bg-panel-2 text-slate-300'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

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
          <AdaptationTab state={state} onResetAdaptation={handleResetAdaptation} />
        )}
        {activeTab === 'ledger' && <LedgerTable state={state} />}
        {activeTab === 'audit' && <AuditTab state={state} />}
      </main>

      {/* Нижняя навигация для узких экранов */}
      <nav
        aria-label="Разделы учёта"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-ink/95 backdrop-blur md:hidden"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center gap-0.5 px-1 py-2 text-[10px] cursor-pointer ${
                active ? 'text-tag' : 'text-slate-400'
              }`}
            >
              {tab.icon}
              {tab.short}
            </button>
          );
        })}
      </nav>

      {/* Уведомление о результате последнего действия */}
      {toast && (
        <div
          key={toast.id}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          className={`toast-in fixed bottom-20 left-3 right-3 z-50 mx-auto max-w-md rounded-xl border p-3 shadow-2xl md:bottom-6 ${
            toast.tone === 'error'
              ? 'border-rose-400/60 bg-rose-950/95 text-rose-100'
              : toast.tone === 'warn'
                ? 'border-amber-400/60 bg-amber-950/95 text-amber-100'
                : 'border-emerald-400/40 bg-panel-2 text-slate-100'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {toast.tone === 'ok' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-semibold">{toast.title}</div>
              {toast.lines?.map((line, idx) => (
                <div key={`${toast.id}_${idx}`} className="text-xs opacity-90">
                  {line}
                </div>
              ))}
            </div>
            <button
              onClick={() => setToast(null)}
              aria-label="Закрыть уведомление"
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
