import { applyAction, attackRange, definition, deploymentArea, legalMoves, other, targetFor, unitsAt } from './engine';
import type { Action, GameState, Side } from './types';

/** Deterministic training opponent. Only own hand and public board values enter the policy. */
export function chooseComputerAction(state: GameState): Action {
  const side = state.active, player = state.players[side];
  if (state.phase === 'over') return { type: 'end' };
  if (state.phase === 'discard') {
    const cards = [...player.hand].sort((a, b) => {
      const value = (id: string) => definition(state, id).kind === 'operator' ? 20 - state.cards[id].cost * .1 : 4 - state.cards[id].cost * .1;
      return value(a) - value(b);
    });
    return { type: 'discard', cards: cards.slice(0, player.hand.length - 8) };
  }
  const own = Object.values(state.units).filter(u => u.owner === side);
  const enemy = Object.values(state.units).filter(u => u.owner !== side);
  const candidates: Action[] = [];
  const direction = side === 'blue' ? 0 : 2;
  if (player.deployed < 2) for (const id of player.hand) {
    if (definition(state, id).kind === 'operator' && state.cards[id].cost <= player.cp) {
      for (const position of deploymentArea(side)) candidates.push({ type: 'deploy', card: id, position, direction });
    }
  }
  for (const unit of own) {
    const d = definition(state, unit.id), range = attackRange(state, unit);
    for (const target of d.profession === '医疗' ? own : enemy) {
      if (range.some(p => p.r === target.r && p.c === target.c)) candidates.push({ type: d.profession === '医疗' ? 'heal' : 'attack', unit: unit.id, target: target.id });
    }
    if (!unit.skillActive && unit.deployed !== state.turn && enemy.some(e => range.some(p => p.r === e.r && p.c === e.c))) candidates.push({ type: 'skill', unit: unit.id });
    for (const position of legalMoves(state, unit.id)) {
      candidates.push({ type: 'move', unit: unit.id, position, direction });
      if (enemy.length) {
        const nearest = [...enemy].sort((a, b) => Math.abs(a.r - position.r) + Math.abs(a.c - position.c) - Math.abs(b.r - position.r) - Math.abs(b.c - position.c))[0];
        const dr = nearest.r - position.r, dc = nearest.c - position.c;
        const facing = Math.abs(dr) >= Math.abs(dc) ? dr < 0 ? 0 : 2 : dc > 0 ? 1 : 3;
        if (facing !== direction) candidates.push({ type: 'move', unit: unit.id, position, direction: facing });
      }
    }
  }
  for (const id of player.hand) {
    const d = definition(state, id); if (d.kind !== 'command' || state.cards[id].cost > player.cp) continue;
    if (d.target === 'global') candidates.push({ type: 'command', card: id });
    else for (const target of d.target === 'ally' ? own : enemy) candidates.push({ type: 'command', card: id, target: target.id });
  }
  let best: Action = { type: 'end' }, bestValue = .05;
  for (const action of candidates) {
    const result = applyAction(state, action); if (!result.ok) continue;
    const next = result.state;
    let value = publicMaterial(next, side) - publicMaterial(state, side) - (player.cp - next.players[side].cp) * .14;
    if (action.type === 'deploy') {
      const d = definition(state, action.card);
      value += 4 + d.power! * .08 + (d.profession === '先锋' ? 1.2 : 0) - unitsAt(state, action.position, side).length * 1.8;
      value += (side === 'blue' ? 9 - action.position.r : action.position.r - 1) * .6;
      value -= Math.abs(action.position.c - targetFor(side).c) * .22;
      if (d.profession === '医疗' && !own.some(u => u.hp < definition(state, u.id).hp!)) value -= 2.5;
    }
    if (action.type === 'move') {
      const before = state.units[action.unit], after = next.units[action.unit], goal = targetFor(side);
      const distance = (r: number, c: number) => Math.abs(r - goal.r) + Math.abs(c - goal.c);
      if (after) value += (distance(before.r, before.c) - distance(after.r, after.c)) * 2.5;
      // A useful turn toward an adjacent opponent is permitted; random turning is not rewarded.
      if (after && before.r === after.r && before.c === after.c && before.direction !== after.direction && enemy.some(e => attackRange(next, after).some(p => p.r === e.r && p.c === e.c))) value += 1;
    }
    if (action.type === 'skill') value += player.cp >= 3 ? 1.8 : -3;
    if (action.type === 'command') {
      const d = definition(state, action.card);
      if (d.effect === 'draw') value += (next.players[side].hand.length - player.hand.length) * 1.4;
      if (d.effect === 'cap') value += (next.players[side].cap - player.cap) * .04;
      if (action.target && d.effect === 'smoke') {
        const target = state.units[action.target];
        value += !target.smoke && enemy.some(e => Math.abs(e.r - target.r) + Math.abs(e.c - target.c) <= 3) ? 2 : -3;
      }
      if (action.target && d.effect === 'cold') value += 1.7;
    }
    if (value > bestValue + .0001) { bestValue = value; best = action; }
  }
  return best;
}
function publicMaterial(state: GameState, side: Side) {
  let value = (state.players[side].score - state.players[other(side)].score) * 1000;
  for (const u of Object.values(state.units)) value += (u.owner === side ? 1 : -1) * (12 + u.hp * .32);
  if (state.phase === 'over') value += state.winner === side ? 10000 : state.winner === 'draw' ? 0 : -10000;
  return value;
}
