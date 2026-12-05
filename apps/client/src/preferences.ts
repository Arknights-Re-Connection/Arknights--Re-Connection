import { defaultDeck, validateDeck } from '../../../packages/content';
export interface Preferences { sound: boolean; music: boolean; volume: number; effects: boolean; coordinates: boolean }
const defaults: Preferences = { sound: true, music: false, volume: .45, effects: true, coordinates: true };
export function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem('reconnection.preferences.v1') ?? '{}');
    return {
      sound: typeof value.sound === 'boolean' ? value.sound : defaults.sound,
      music: typeof value.music === 'boolean' ? value.music : defaults.music,
      effects: typeof value.effects === 'boolean' ? value.effects : defaults.effects,
      coordinates: typeof value.coordinates === 'boolean' ? value.coordinates : defaults.coordinates,
      volume: typeof value.volume === 'number' && Number.isFinite(value.volume) ? Math.max(0, Math.min(1, value.volume)) : defaults.volume,
    };
  } catch { return defaults; }
}
export function writePreferences(value: Preferences) { try { localStorage.setItem('reconnection.preferences.v1', JSON.stringify(value)); } catch { /* A playable session does not depend on storage availability. */ } }
export function readDeck() {
  try { const deck = JSON.parse(localStorage.getItem('reconnection.deck.v1') ?? 'null'); if (Array.isArray(deck) && !validateDeck(deck)) return deck as string[]; } catch { /* Use the verified default. */ }
  return [...defaultDeck];
}
export function writeDeck(deck: string[]) { if (!validateDeck(deck)) try { localStorage.setItem('reconnection.deck.v1', JSON.stringify(deck)); } catch { /* Nonessential persistence. */ } }
