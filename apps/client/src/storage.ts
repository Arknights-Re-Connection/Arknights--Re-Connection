import { loadGame } from '../../../packages/rules/engine';
import type { GameState } from '../../../packages/rules/types';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('reconnection-prototype', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('saves');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('本地存档不可用，可使用导出对局保存'));
  });
}
export type OpponentMode = 'local' | 'computer';
export async function saveGame(state: GameState, mode: OpponentMode = 'local') {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('saves', 'readwrite');
      transaction.objectStore('saves').put(JSON.stringify(state), 'latest');
      transaction.objectStore('saves').put(mode, 'latest-mode');
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(new Error('存档写入失败'));
    });
  } finally { db.close(); }
}
export async function readSave(): Promise<GameState | undefined> {
  return (await readSession())?.game;
}
export async function readSession(): Promise<{ game: GameState; mode: OpponentMode } | undefined> {
  const db = await database();
  try {
    const raw = await new Promise<{ state?: string; mode?: OpponentMode }>((resolve, reject) => {
      const transaction = db.transaction('saves');
      const state = transaction.objectStore('saves').get('latest');
      const mode = transaction.objectStore('saves').get('latest-mode');
      transaction.oncomplete = () => resolve({ state: state.result, mode: mode.result });
      transaction.onerror = () => reject(new Error('存档读取失败'));
    });
    return raw.state ? { game: loadGame(raw.state), mode: raw.mode === 'computer' ? 'computer' : 'local' } : undefined;
  } finally { db.close(); }
}
