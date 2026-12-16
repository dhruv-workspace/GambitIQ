import type { GameAnalysis } from '../types/chess';

const DB_NAME = 'gambitiq-cache';
const DB_VERSION = 1;
const STORE_NAME = 'analyses';

function makeKey(gameId: string, depth: number): string {
  return `${gameId}::d${depth}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('gameId', 'gameId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function getCachedAnalysis(gameId: string, depth: number): Promise<GameAnalysis | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(makeKey(gameId, depth));
      req.onsuccess = () => {
        const record = req.result as { key: string; analysis: GameAnalysis } | undefined;
        resolve(record?.analysis ?? null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveCachedAnalysis(analysis: GameAnalysis): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        key: makeKey(analysis.gameId, analysis.depth),
        gameId: analysis.gameId,
        depth: analysis.depth,
        savedAt: Date.now(),
        analysis,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export async function listCachedGameIds(): Promise<Set<string>> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const ids = new Set<string>();
        for (const k of req.result) {
          if (typeof k === 'string') {
            const idx = k.lastIndexOf('::d');
            ids.add(idx >= 0 ? k.slice(0, idx) : k);
          }
        }
        resolve(ids);
      };
      req.onerror = () => resolve(new Set());
    });
  } catch {
    return new Set();
  }
}
