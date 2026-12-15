import type { GameState } from '../types/game';
import { createInitialState } from './initialData';

export const STORAGE_KEY = 'kiosk_to_chain_save_v1';

function isValidGameState(data: unknown): data is GameState {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<GameState>;
  return (
    typeof candidate.day === 'number' &&
    typeof candidate.stage === 'string' &&
    typeof candidate.initialCash === 'number' &&
    typeof candidate.businessCash === 'number' &&
    typeof candidate.ownerWithdrawn === 'number' &&
    typeof candidate.reputation === 'number' &&
    Array.isArray(candidate.shops) &&
    candidate.shops.length > 0 &&
    Array.isArray(candidate.catalog) &&
    Array.isArray(candidate.ledger) &&
    Array.isArray(candidate.rules) &&
    Boolean(candidate.adaptation) &&
    typeof candidate.adaptation?.multipliers === 'object'
  );
}

export function loadGameState(): GameState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed: unknown = JSON.parse(raw);
    if (isValidGameState(parsed)) {
      return parsed;
    }
  } catch {
    // При повреждении данных в хранилище возвращаем чистую игру
  }
  return createInitialState();
}

export function saveGameState(state: GameState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Игнорируем переполнение квоты localStorage
  }
}

export function clearSavedGameState(): GameState {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Игнорируем ошибки доступа к хранилищу
  }
  const fresh = createInitialState();
  saveGameState(fresh);
  return fresh;
}

export function exportSaveToJson(state: GameState): string {
  return JSON.stringify(state, null, 2);
}

export function importSaveFromJson(rawJson: string): {
  state?: GameState;
  error?: string;
} {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isValidGameState(parsed)) {
      return { error: 'Файл не соответствует формату сохранения игры' };
    }
    return { state: parsed };
  } catch {
    return { error: 'Некорректный JSON-файл сохранения' };
  }
}
