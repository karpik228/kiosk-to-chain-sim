import type { BusinessStage, GameState } from '../types/game';
import { createInitialState, STAGE_ORDER } from './initialData';

/** Старый ключ: несжатый JSON. Читаем для совместимости, пишем только в v2. */
export const LEGACY_STORAGE_KEY = 'kiosk_to_chain_save_v1';
/** Актуальный ключ: JSON, сжатый gzip и закодированный в base64. */
export const STORAGE_KEY = 'kiosk_to_chain_save_v2';

export function isValidGameState(data: unknown): data is GameState {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<GameState>;
  const adaptation = candidate.adaptation;
  return (
    typeof candidate.day === 'number' &&
    Number.isFinite(candidate.day) &&
    typeof candidate.stage === 'string' &&
    STAGE_ORDER.includes(candidate.stage as BusinessStage) &&
    typeof candidate.initialCash === 'number' &&
    Number.isFinite(candidate.initialCash) &&
    typeof candidate.businessCash === 'number' &&
    Number.isFinite(candidate.businessCash) &&
    typeof candidate.ownerWithdrawn === 'number' &&
    Number.isFinite(candidate.ownerWithdrawn) &&
    typeof candidate.reputation === 'number' &&
    Number.isFinite(candidate.reputation) &&
    Array.isArray(candidate.shops) &&
    candidate.shops.length > 0 &&
    Array.isArray(candidate.catalog) &&
    Array.isArray(candidate.ledger) &&
    Array.isArray(candidate.rules) &&
    Boolean(adaptation) &&
    typeof adaptation === 'object' &&
    Boolean(adaptation?.multipliers) &&
    typeof adaptation?.multipliers === 'object' &&
    !Array.isArray(adaptation?.multipliers) &&
    Array.isArray(adaptation?.history)
  );
}

// ---------- Сжатие ----------
// Журнал операций быстро растёт (тысячи записей), а у localStorage лимит около 5 МБ.
// gzip сокращает JSON примерно в 10 раз, поэтому прогресс переживает длинные потоки операций.

const GZIP_PREFIX = 'gz1:';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function pipeThrough(
  data: Uint8Array,
  transform: CompressionStream | DecompressionStream
): Promise<Uint8Array> {
  const writer = transform.writable.getWriter();
  const writePromise = writer
    .write(data as BufferSource)
    .then(() => writer.close());
  const reader = transform.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalLength += value.byteLength;
  }

  await writePromise;

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Превращает состояние в строку для хранилища. Без поддержки CompressionStream пишет обычный JSON. */
export async function encodeSave(state: GameState): Promise<string> {
  const json = JSON.stringify(state);
  if (typeof CompressionStream === 'undefined') return json;
  const packed = await pipeThrough(
    new TextEncoder().encode(json),
    new CompressionStream('gzip')
  );
  return GZIP_PREFIX + bytesToBase64(packed);
}

export async function decodeSave(raw: string): Promise<GameState | null> {
  try {
    let json = raw;
    if (raw.startsWith(GZIP_PREFIX)) {
      if (typeof DecompressionStream === 'undefined') return null;
      const bytes = await pipeThrough(
        base64ToBytes(raw.slice(GZIP_PREFIX.length)),
        new DecompressionStream('gzip')
      );
      json = new TextDecoder().decode(bytes);
    }
    const parsed: unknown = JSON.parse(json);
    return isValidGameState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// ---------- localStorage ----------

export async function loadGameState(): Promise<GameState> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const state = await decodeSave(raw);
      if (state) return state;
    }
    const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const state = await decodeSave(legacy);
      if (state) return state;
    }
  } catch {
    // Хранилище недоступно или повреждено — начинаем чистую игру
  }
  return createInitialState();
}

/** Возвращает false, если браузер отказался сохранять (например, переполнена квота). */
export async function saveGameState(state: GameState): Promise<boolean> {
  try {
    window.localStorage.setItem(STORAGE_KEY, await encodeSave(state));
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export async function clearSavedGameState(): Promise<GameState> {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Игнорируем ошибки доступа к хранилищу
  }
  const fresh = createInitialState();
  await saveGameState(fresh);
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
