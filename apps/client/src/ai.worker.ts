import { chooseComputerAction } from '../../../packages/rules/opponent';
import type { GameState } from '../../../packages/rules/types';
self.onmessage = (event: MessageEvent<GameState>) => {
  try { self.postMessage({ revision: event.data.revision, action: chooseComputerAction(event.data) }); }
  catch { self.postMessage({ revision: event.data.revision, error: true }); }
};
