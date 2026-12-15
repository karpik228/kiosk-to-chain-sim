export default function App() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-xl">
        <span className="inline-block rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
          Этап 1 завершён
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-white">
          От ларька до торговой сети
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Каркас проекта и модель данных настроены. Следующий шаг — подключение
          экономического движка, симуляции покупателей и бухгалтерской сверки.
        </p>
      </div>
    </div>
  );
}
