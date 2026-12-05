import { describe, expect, it } from 'vitest';
import { applyAction, assertState, createGame, newUnit, CENTER_COL } from './engine';
import { chooseComputerAction } from './opponent';
import type { GameState } from './types';

describe('规则约束下的训练 AI', () => {
  it('选择合法动作，并且不改动传入状态', () => {
    const state = createGame('local', 42), original = structuredClone(state);
    const action = chooseComputerAction(state);
    expect(action.type).toBe('deploy'); expect(applyAction(state, action).ok).toBe(true); expect(state).toEqual(original);
  });
  it('优先执行第三次有效抵达，不能用额外生命或资源作弊', () => {
    const state = createGame('local', 42);
    const detach = (def: string) => {
      const card = Object.values(state.cards).find(c => c.owner === 'blue' && c.definition === def)!;
      for (const zone of ['hand', 'deck'] as const) state.players.blue[zone] = state.players.blue[zone].filter(id => id !== card.id);
      return card;
    };
    for (const def of ['v2', 'v3']) { const card = detach(def); card.zone = 'removed'; state.players.blue.removed.push(card.id); }
    state.players.blue.score = 2;
    const card = detach('v1'); card.zone = 'board'; state.units[card.id] = newUnit(state, card.id, { r: 2, c: CENTER_COL }, 0); state.units[card.id].deployed = 0;
    assertState(state);
    const action = chooseComputerAction(state), outcome = applyAction(state, action);
    expect(action).toMatchObject({ type: 'move', unit: card.id, position: { r: 1, c: CENTER_COL } });
    expect(outcome.ok && outcome.state.winner).toBe('blue');
    expect(outcome.ok && outcome.state.players.blue.cp).toBe(state.players.blue.cp);
  });
  it('更换对手隐藏手牌不会改变决策', () => {
    const state = createGame('local', 42), changed = structuredClone(state);
    const hand = changed.players.red.hand[0], deck = changed.players.red.deck[0];
    changed.players.red.hand[0] = deck; changed.players.red.deck[0] = hand;
    changed.cards[hand].zone = 'deck'; changed.cards[deck].zone = 'hand'; assertState(changed);
    expect(chooseComputerAction(changed)).toEqual(chooseComputerAction(state));
  });
  it('完整自动对局始终执行合法动作并能结算', () => {
    let state: GameState = createGame('local', 42), actions = 0;
    while (state.phase !== 'over' && actions++ < 650) {
      const outcome = applyAction(state, chooseComputerAction(state));
      if (!outcome.ok) throw new Error(outcome.error);
      state = outcome.state; assertState(state);
    }
    expect(state.phase).toBe('over'); expect(state.turn).toBeLessThanOrEqual(40);
    expect(Object.keys(state.cards)).toHaveLength(60);
  }, 30000);
});
