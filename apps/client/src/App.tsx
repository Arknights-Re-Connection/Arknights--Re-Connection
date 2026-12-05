import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { catalog, defaultDeck, definitions, validateDeck } from '../../../packages/content';
import { actionCost, applyAction, attackRange, blocked, canEnter, createGame, damageValue, definition,
  deploymentArea, elementName, ELEMENT_THRESHOLD, frozen, getView, inRange, isDeployment, legalMoves, loadGame, moveCost, other, sideName, unitsAt } from '../../../packages/rules/engine';
import type { Action, CardInstance, Direction, GameState, Position, Side, Unit } from '../../../packages/rules/types';
import { Board, BOARD_W, BOARD_H, displayPosition, screenToBoard } from './Board';
import type { BoardModel } from './Board';
import { readSave, readSession, saveGame } from './storage';
import type { OpponentMode } from './storage';

import { readPreferences, writePreferences, readDeck, writeDeck } from './preferences';
import type { Preferences } from './preferences';
import { gameAudio } from './audio';
import { desktopClient, exitGame, exportGameFile, listenNative, nativeMobile, platformName, toggleFullscreen } from './platform';
import { CardArt } from './OperatorArt';

type Intent = 'inspect' | 'deploy' | 'move' | 'attack' | 'heal' | 'command';
type Pending = { action: Action; title: string; description: string; direction?: boolean };
type Panel = 'rules' | 'settings' | 'save' | 'pile' | 'pause' | undefined;
const professions = ['先锋', '近卫', '重装', '特种', '狙击', '术士', '医疗', '辅助'];
const arrows = ['↑', '→', '↓', '←'];
const professionShort: Record<string, string> = { 先锋: 'V', 近卫: 'G', 重装: 'D', 特种: 'S', 狙击: 'N', 术士: 'C', 医疗: 'M', 辅助: 'A' };

function HandCardFace({ data, cost }: { data: (typeof definitions)[number]; cost: number }) {
  return <>
    <div className="card-top"><span>{data.profession ?? `${data.grade} 指令`}</span><b className={cost > data.cost ? 'increased' : ''}>◇{cost}</b></div>
    <CardArt data={data} /><div className="card-bottom"><strong>{data.name}</strong><span>{data.kind === 'operator' ? `${data.mode === 'melee' ? '近战' : '远程'} · ${data.profession === '医疗' ? '医疗' : data.damage === 'arts' ? '法术' : data.damage === 'true' ? '真实' : '物理'}` : data.target === 'global' ? '全局指令' : data.target === 'ally' ? '己方目标' : '敌方目标'}</span></div>
    {data.kind === 'operator' && <div className="card-combat"><b title={data.profession === '医疗' ? '治疗量' : '攻击力'}>{data.power}</b><span>{professionShort[data.profession!]}</span><b title="生命">{data.hp}</b></div>}<i className="test-stamp">TEST</i>
  </>;
}

function Mark({ small = false }: { small?: boolean }) {
  return <svg className={small ? 'brand-mark small' : 'brand-mark'} viewBox="0 0 60 60" fill="none" aria-hidden="true">
    <path d="M30 4 55 30 30 56 5 30Z" stroke="currentColor" strokeWidth="3" />
    <path d="M30 15 43 30 30 45 17 30Z" fill="currentColor" opacity=".18" />
    <path d="M30 4v11M30 45v11M5 30h11M44 30h11" stroke="currentColor" strokeWidth="2" />
    <circle cx="30" cy="30" r="4.5" fill="currentColor" />
  </svg>;
}
function Modal({ title, children, onClose, wide = false }: { title: string; children: React.ReactNode; onClose?: () => void; wide?: boolean }) {
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.(); }}>
    <section className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-heading"><div><span className="eyebrow">RE:CONNECTION</span><h2>{title}</h2></div>
        {onClose && <button className="icon-button" aria-label="关闭窗口" onClick={onClose}>×</button>}</div>
      {children}
    </section>
  </div>;
}
function Resource({ player, enemy = false }: { player: { cp: number; cap: number }; enemy?: boolean }) {
  return <div className={`resource ${enemy ? 'enemy' : ''}`}><span className="eyebrow">指挥点</span>
    <div className="resource-number"><span className="diamond">◇</span><strong>{player.cp.toString().padStart(2, '0')}</strong><span> / {player.cap}</span></div>
    <div className="resource-line"><i style={{ width: `${100 * player.cp / player.cap}%` }} /></div>
  </div>;
}

export function App() {
  const autoDemo = new URLSearchParams(window.location.search).has('demo');
  const [game, setGame] = useState<GameState | null>(() => autoDemo ? createGame('demo', 42) : null);
  const [page, setPage] = useState<'home' | 'battle' | 'deck'>(() => autoDemo ? 'battle' : 'home');
  const [viewer, setViewer] = useState<Side>('blue');
  const [handoff, setHandoff] = useState<Side>();
  const [selected, setSelected] = useState<string>();
  const [previewed, setPreviewed] = useState<string>();
  const [draggedCard, setDraggedCard] = useState<{ cardId: string; x: number; y: number; position?: Position }>();
  const [intent, setIntent] = useState<Intent>('inspect');
  const [focused, setFocused] = useState<Position>();
  const [hovered, setHovered] = useState<Position>();
  const [pending, setPending] = useState<Pending>();
  const [panel, setPanel] = useState<Panel>();
  const [pile, setPile] = useState<{ side: Side; zone: 'discard' | 'removed' }>();
  const [toast, setToast] = useState<string>();
  const [canResume, setCanResume] = useState(false);
  const [deck, setDeck] = useState<string[]>(readDeck);
  const [deckFilter, setDeckFilter] = useState('全部');
  const [discardSelection, setDiscardSelection] = useState<string[]>([]);
  const [dropPick, setDropPick] = useState<{ cardId: string; position: Position; direction?: Direction }>();
  const [preferences, setPreferences] = useState<Preferences>(readPreferences);
  const gridCoords = preferences.coordinates;
  const [opponentMode, setOpponentMode] = useState<OpponentMode>('local');
  const [viewport, setViewport] = useState({ zoom: 1, x: BOARD_W / 2, y: BOARD_H / 2 });
  const [tapCard, setTapCard] = useState(false);
  const latest = useRef({ game, page, opponentMode, panel, pending, intent, dropPick });
  latest.current = { game, page, opponentMode, panel, pending, intent, dropPick };
  const computerTurn = opponentMode === 'computer' && game?.active === 'red' && game.phase !== 'over';
  const aiActions = useRef({ turn: 0, count: 0 });
  const [hoveredUnit, setHoveredUnit] = useState<string>();
  const importInput = useRef<HTMLInputElement>(null);
  const mapRef = useRef<HTMLElement | null>(null);
  const handRef = useRef<HTMLDivElement | null>(null);
  const handLayout = useRef<Map<string, DOMRect> | undefined>(undefined);
  const pointerDrag = useRef<{ pointerId: number; cardId: string; startX: number; startY: number; dragging: boolean; element?: HTMLElement } | undefined>(undefined);

  const lastAction = useRef<Action | undefined>(undefined);
  useLayoutEffect(() => {
    const previous = handLayout.current;
    const root = handRef.current;
    handLayout.current = undefined;
    if (!previous || !root) return;
    for (const element of root.querySelectorAll<HTMLElement>('[data-card-id]')) {
      const before = previous.get(element.dataset.cardId ?? '');
      if (!before) continue;
      const after = element.getBoundingClientRect();
      const dx = before.left - after.left, dy = before.top - after.top;
      if (Math.abs(dx) + Math.abs(dy) > 1) {
        // 回位动画期间禁用指针事件，避免正在归位的卡牌遮挡并拦截紧随其后的落点方向选择。
        element.style.pointerEvents = 'none';
        const animation = element.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], {
          duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)',
        });
        animation.onfinish = () => { element.style.pointerEvents = ''; };
      }
    }
  }, [draggedCard?.cardId]);
  useEffect(() => { readSave().then(s => setCanResume(!!s)).catch(() => {}); }, []);
  useEffect(() => {
    if (!game) return;
    const timer = setTimeout(() => saveGame(game, opponentMode).then(() => setCanResume(true)).catch(e => setToast(e.message)), 220);
    return () => clearTimeout(timer);
  }, [game, opponentMode]);
  useEffect(() => { writeDeck(deck); }, [deck]);
  useEffect(() => { writePreferences(preferences); gameAudio.configure(preferences); }, [preferences]);
  useEffect(() => { gameAudio.pause(!!panel || !!handoff); }, [panel, handoff]);
  useEffect(() => {
    const unlock = () => { void gameAudio.unlock(); };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);
  useEffect(() => { if (toast) { const timer = setTimeout(() => setToast(undefined), 4500); return () => clearTimeout(timer); } }, [toast]);
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const current = latest.current;
      if (current.pending) setPending(undefined);
      else if (current.panel) setPanel(undefined);
      else if (current.dropPick || current.intent !== 'inspect') { setIntent('inspect'); setDropPick(undefined); setTapCard(false); }
      else if (current.page === 'battle') setPanel('pause');
      else if (current.page === 'deck') setPage('home');
    };
    window.addEventListener('keydown', cancel); return () => window.removeEventListener('keydown', cancel);
  }, []);
  useEffect(() => {
    const background = () => {
      const current = latest.current;
      if (current.game) void saveGame(current.game, current.opponentMode).catch(() => {});
      gameAudio.pause(true);
      if (current.page === 'battle' && current.game?.phase !== 'over') setPanel('pause');
    };
    const visibility = () => { if (document.hidden) background(); else gameAudio.pause(!!latest.current.panel); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', background);
    const cleanup = listenNative(() => {
      if (latest.current.pending) setPending(undefined);
      else if (latest.current.panel) setPanel(undefined);
      else if (latest.current.intent !== 'inspect') setIntent('inspect');
      else if (latest.current.page === 'deck') setPage('home');
      else setPanel('pause');
    }, active => { if (!active) background(); else gameAudio.pause(!!latest.current.panel); });
    return () => { cleanup(); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pagehide', background); };
  }, []);
  // 悬停棋子为「粘性」情报：只有悬停到新的棋子才切换，移开不清空，保证右侧情报栏稳定可读
  function handleHoverUnit(id?: string) {
    if (draggedCard || !id) return;
    setPreviewed(undefined);
    setHoveredUnit(id);
  }
  const view = useMemo(() => game ? getView(game, viewer) : undefined, [game, viewer]);
  const shown = selected ?? previewed;
  const selectedCard = shown ? view?.visibleCards[shown] : undefined;
  const data = selectedCard ? catalog[selectedCard.definition] : undefined;
  const unit = shown ? game?.units[shown] : undefined;
  const friendly = unit && unit.owner === viewer;
  const active = game?.active === viewer;
  // 右侧情报栏目标：悬停的单位优先（与旧悬浮磁贴一致），其次选中单位，都没有则显示悬停的手牌
  const selectedUnitObj = selected ? game?.units[selected] : undefined;
  const infoUnitObj = (hoveredUnit ? game?.units[hoveredUnit] : undefined) ?? selectedUnitObj;
  const infoUnitData = infoUnitObj && game ? definition(game, infoUnitObj.id) : undefined;
  const infoUnitFriendly = infoUnitObj?.owner === viewer;
  const infoCard = !infoUnitObj && previewed && !handoff ? view?.visibleCards[previewed] : undefined;
  const infoCardData = infoCard ? catalog[infoCard.definition] : undefined;
  const onAction = (action: Action) => {
    if (!game) return;
    const result = applyAction(game, action);
    if (!result.ok) { gameAudio.play('error'); setToast(result.error); return; }
    gameAudio.play(result.state.phase === 'over' ? 'victory' : action.type); setTapCard(false);
    lastAction.current = action;
    setGame(result.state); setPending(undefined); setDiscardSelection([]); setIntent('inspect');
    if (result.state.active !== game.active && result.state.phase !== 'over') {
      if (opponentMode === 'local') setHandoff(result.state.active); setSelected(undefined); setFocused(undefined); setPreviewed(undefined); setDropPick(undefined);
    }
    if (selected && result.state.cards[selected]?.zone !== 'board') { setSelected(undefined); setPreviewed(undefined); }
  };
  useEffect(() => {
    if (!game || !computerTurn || page !== 'battle' || panel || pending || handoff) return;
    if (aiActions.current.turn !== game.turn) aiActions.current = { turn: game.turn, count: 0 };
    const revision = game.revision;
    const worker = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => worker.postMessage(game), 430);
    const fallback = () => onAction(game.phase === 'discard' ? { type: 'discard', cards: game.players.red.hand.slice(0, game.players.red.hand.length - 8) } : { type: 'end' });
    worker.onmessage = event => {
      if (event.data.revision !== revision || latest.current.game?.revision !== revision) return;
      aiActions.current.count++;
      if (event.data.error || aiActions.current.count > 32) fallback();
      else onAction(event.data.action as Action);
    };
    worker.onerror = fallback;
    return () => { clearTimeout(timer); worker.terminate(); };
  }, [game, computerTurn, page, panel, pending, handoff]);
  function start(mode: 'local' | 'demo', opponent: OpponentMode = 'local') {
    const invalid = validateDeck(deck); if (invalid && mode === 'local') { setToast(invalid); return; }
    const querySeed = new URLSearchParams(location.search).get('seed');
    const seed = querySeed !== null && Number.isSafeInteger(Number(querySeed)) ? Number(querySeed) : Date.now();
    const next = createGame(mode, mode === 'demo' ? 42 : seed, mode === 'demo' ? undefined : { blue: deck, red: deck });
    setGame(next); setOpponentMode(opponent); setViewer('blue'); setPage('battle'); setSelected(undefined); setIntent('inspect'); setPanel(undefined); setHandoff(undefined);
    setViewport({ zoom: 1, x: BOARD_W / 2, y: BOARD_H / 2 }); lastAction.current = undefined; setPreviewed(undefined); setHoveredUnit(undefined); setDropPick(undefined); setDraggedCard(undefined); setTapCard(false); releaseDrag(); setPending(undefined);
    gameAudio.play('deploy');
  }
  async function resume() {
    try { const session = await readSession(); if (!session) return setToast('没有可继续的本地对局'); const saved = session.game;
      setGame(saved); setOpponentMode(session.mode); setPage('battle'); setViewer(session.mode === 'computer' ? 'blue' : saved.active); setHandoff(saved.phase === 'over' || session.mode === 'computer' ? undefined : saved.active);
      setSelected(undefined); setPanel(undefined); setPending(undefined); setIntent('inspect');
      lastAction.current = undefined; setPreviewed(undefined); setHoveredUnit(undefined); setDropPick(undefined); setDraggedCard(undefined); setTapCard(false); releaseDrag(); setViewport({ zoom: 1, x: BOARD_W / 2, y: BOARD_H / 2 });
    } catch (e) { setToast(e instanceof Error ? e.message : '存档读取失败'); }
  }
  function requestCommand(card: CardInstance, target?: string) {
    const d = catalog[card.definition];
    setPending({ action: { type: 'command', card: card.id, target }, title: `使用「${d.name}」`,
      description: `支付 ${card.cost} 指挥点。${d.description} 使用完成后，这张卡的后续费用增加 15。` });
  }
  function chooseUnit(target: Unit) {
    if (!game) return;
    if (intent === 'command' && selectedCard && data?.kind === 'command') { requestCommand(selectedCard, target.id); return; }
    if ((intent === 'attack' || intent === 'heal') && unit) {
      const amount = intent === 'attack' ? damageValue(game, unit, target, unitsAt(game, target, target.owner)[0]?.id !== target.id) :
        Math.min(definition(game, target.id).hp! - target.hp, data!.power! + (unit.skillActive ? data!.skill!.bonus : 0));
      setPending({ action: { type: intent, unit: unit.id, target: target.id }, title: intent === 'attack' ? '确认攻击' : '确认治疗',
        description: `${data!.name} → ${definition(game, target.id).name}。预计${intent === 'attack' ? '普通伤害' : '恢复生命'} ${amount}，费用 ${actionCost(game, unit, intent === 'heal')}。` });
      return;
    }
    setSelected(target.id); setHoveredUnit(target.id); setIntent('inspect'); gameAudio.play('select'); setFocused({ r: target.r, c: target.c });
  }
  function cellClick(p: Position) {
    if (!game || handoff) return;
    if (dropPick) {
      // 拖拽流程：点击 5 格中的箭头格即按该方向部署
      const dr = p.r - dropPick.position.r, dc = p.c - dropPick.position.c;
      const dir: number = dr === -1 && dc === 0 ? 0 : dr === 0 && dc === 1 ? 1 : dr === 1 && dc === 0 ? 2 : dr === 0 && dc === -1 ? 3 : -1;
      setDropPick(undefined);
      if (dir >= 0) onAction({ type: 'deploy', card: dropPick.cardId, position: dropPick.position, direction: dir as Direction });
      else setToast('点击箭头格选择部署朝向，或右键取消');
      return;
    }
    if (tapCard && intent === 'deploy' && selectedCard) {
      setPending({ action: { type: 'deploy', card: selectedCard.id, position: p, direction: viewer === 'blue' ? 0 : 2 }, title: '确认部署', description: '选择朝向后部署。部署当回合不能移动、攻击或治疗。', direction: true }); return;
    }
    if (tapCard && intent === 'command' && selectedCard && data?.target === 'global') { requestCommand(selectedCard); return; }
    if (intent === 'move' && unit) {
      setPending({ action: { type: 'move', unit: unit.id, position: p, direction: unit.direction }, title: '确认移动与朝向',
        description: `移动费用 ${moveCost(game, unit, p)}。若有效抵达敌方目标点，得分后该干员本局永久移除，不返还费用。`, direction: true }); return;
    }
    const options = unitsAt(game, p).filter(u =>
      intent === 'attack' ? u.owner !== viewer && !u.smoke : intent === 'heal' ? u.owner === viewer :
        intent === 'command' ? data?.target === 'ally' ? u.owner === viewer : u.owner !== viewer && !u.smoke : true);
    setFocused(p);
    if (options.length === 1) chooseUnit(options[0]);
    else if (options.length > 1) setToast('此格有多名干员，请在队列面板中选择');
    else if (intent !== 'inspect') setToast('此区块没有对应的目标');
    else setSelected(undefined);
  }
  function dropCardAt(id: string, x: number, y: number) {
    if (!game || !active || game.phase !== 'action') return;
    setTapCard(false);
    const card = view?.visibleCards[id];
    if (!card || card.owner !== viewer || card.zone !== 'hand') return;
    const canvas = mapRef.current?.querySelector('canvas'); if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const d = catalog[card.definition];
    setDropPick(undefined);
    if (d.kind === 'operator') {
      const p = screenToBoard(x, y, rect, viewer, viewport);
      if (!p) return;
      // 拖拽部署：跳过确认弹窗，直接进入 5 格方向选择
      if (game.players[viewer].deployed >= 2) { setToast('本回合已部署两次'); return; }
      if (card.cost > game.players[viewer].cp) { setToast('指挥点不足，无法部署'); return; }
      if (!isDeployment(viewer, p) || !canEnter(game, p, viewer)) { setToast('只能部署在己方部署区的空余格子'); return; }
      setSelected(id); setIntent('deploy'); setDropPick({ cardId: id, position: p });
    } else if (d.target === 'global') {
      // 全局指令（draw/cap）无需精确落点，落在画布内即可触发
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
      requestCommand(card);
    } else {
      const p = screenToBoard(x, y, rect, viewer, viewport);
      if (!p) return;
      const targets = unitsAt(game, p).filter(u => d.target === 'ally' ? u.owner === viewer : u.owner !== viewer && !u.smoke);
      if (targets.length === 0) { setToast('请将指令拖向合法的场上干员'); return; }
      setSelected(id); setIntent('command'); setFocused(p);
      if (targets.length === 1) requestCommand(card, targets[0].id);
      else setToast('此格有多名目标，请在队列面板中选择');
    }
  }
  function captureHandLayout() {
    const root = handRef.current;
    if (!root) return;
    handLayout.current = new Map(Array.from(root.querySelectorAll<HTMLElement>('[data-card-id]'),
      element => [element.dataset.cardId ?? '', element.getBoundingClientRect()]));
  }
  function mapPositionAt(x: number, y: number): Position | undefined {
    const canvas = mapRef.current?.querySelector('canvas');
    if (!canvas) return;
    return screenToBoard(x, y, canvas.getBoundingClientRect(), viewer, viewport);
  }
  function startCardDrag(card: CardInstance, e: React.PointerEvent<HTMLButtonElement>) {
    if (!active || !game || game.phase !== 'action' || e.button !== 0) return;
    setPreviewed(undefined); setHoveredUnit(undefined);
    pointerDrag.current = { pointerId: e.pointerId, cardId: card.id, startX: e.clientX, startY: e.clientY, dragging: false, element: e.currentTarget };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function releaseDrag() {
    const drag = pointerDrag.current;
    if (drag?.element && drag.element.hasPointerCapture(drag.pointerId)) {
      try { drag.element.releasePointerCapture(drag.pointerId); } catch { /* noop */ }
    }
    pointerDrag.current = undefined;
  }
  function moveCardDrag(card: CardInstance, e: React.PointerEvent<HTMLButtonElement>) {
    const drag = pointerDrag.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (!drag.dragging && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 7) return;
    if (!drag.dragging) {
      drag.dragging = true;
      captureHandLayout();
    }
    const position = mapPositionAt(e.clientX, e.clientY);
    setDraggedCard({ cardId: card.id, x: e.clientX, y: e.clientY, position: position && canDropCard(card, position) ? position : undefined });
  }
  function endCardDrag(e: React.PointerEvent<HTMLButtonElement>) {
    const drag = pointerDrag.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    pointerDrag.current = undefined;
    // 显式释放指针捕获：pointerup 处理期间 releasePointerCapture 在部分浏览器环境下会被忽略，
    // 这里同步 + 宏任务兜底各释放一次，避免下一次指针交互（落点方向选择）仍被手牌按钮捕获。
    const el = drag.element, pid = drag.pointerId;
    if (el?.hasPointerCapture(pid)) { try { el.releasePointerCapture(pid); } catch { /* noop */ } }
    setTimeout(() => { if (el?.hasPointerCapture(pid)) { try { el.releasePointerCapture(pid); } catch { /* noop */ } } }, 0);
    if (!drag.dragging) {
      if (e.pointerType === 'touch') {
        const card = view?.visibleCards[drag.cardId];
        if (card) { setSelected(card.id); setPreviewed(card.id); setHoveredUnit(undefined); setTapCard(true); setIntent(catalog[card.definition].kind === 'operator' ? 'deploy' : 'command'); gameAudio.play('select'); }
      }
      return;
    }
    e.preventDefault();
    captureHandLayout();
    setDraggedCard(undefined);
    dropCardAt(drag.cardId, e.clientX, e.clientY);
  }
  function cancelCardDrag(e: React.PointerEvent<HTMLButtonElement>) {
    if (pointerDrag.current?.pointerId !== e.pointerId) return;
    releaseDrag();
    setDraggedCard(undefined);
  }
  function canDropCard(card: CardInstance, position: Position) {
    if (!game || !view) return false;
    const definition = catalog[card.definition];
    if (definition.kind === 'operator') {
      return game.players[viewer].deployed < 2 && card.cost <= game.players[viewer].cp &&
        isDeployment(viewer, position) &&
        canEnter(game, position, viewer);
    }
    return definition.target === 'global' || unitsAt(game, position).some(target =>
      definition.target === 'ally' ? target.owner === viewer : target.owner !== viewer && !target.smoke);
  }
  const highlighted = useMemo(() => {
    if (!game || !active || game.phase !== 'action') return [];
    if (intent === 'deploy' && selectedCard) return game.players[viewer].deployed < 2 && game.players[viewer].cp >= selectedCard.cost
      ? deploymentArea(viewer).filter(p => canEnter(game, p, viewer)) : [];
    if (intent === 'move' && unit) return legalMoves(game, unit.id);
    if ((intent === 'attack' || intent === 'heal') && unit) return attackRange(game, unit).filter(p => unitsAt(game, p).some(t =>
      intent === 'heal' ? t.owner === viewer && t.hp < definition(game, t.id).hp! : t.owner !== viewer && !t.smoke));
    if (intent === 'command' && data?.target !== 'global') return Object.values(game.units).filter(u =>
      data?.target === 'ally' ? u.owner === viewer : u.owner !== viewer && !u.smoke).map(u => ({ r: u.r, c: u.c }));
    return [];
  }, [game, active, intent, selectedCard, unit, viewer, data]);
  const boardModel = useMemo<BoardModel | undefined>(() => game ? ({ viewer, active: game.active, turn: game.turn,
    units: Object.values(game.units).map(u => ({ ...u, data: definition(game, u.id) })), selected,
    revision: game.revision, action: lastAction.current, viewport, effects: preferences.effects, paused: !!panel || !!handoff,
    dropPick: dropPick?.position, dropDirection: dropPick?.direction,
    dropHover: draggedCard?.position,
    highlights: highlighted, focused: hovered ?? focused,  kind: intent === 'command' ? `command-${data?.target}` : intent,
    costs: intent === 'move' && unit ? Object.fromEntries(highlighted.map(p => [`${p.r}:${p.c}`, moveCost(game, unit, p)])) : {} }) : undefined,
    [game, viewer, selected, highlighted, hovered, focused, intent, unit, data, dropPick, draggedCard, viewport, preferences.effects, panel, handoff]);
  const pendingResult = useMemo(() => game && pending ? applyAction(game, pending.action) : undefined, [game, pending]);
  async function exportGame() {
    if (!game) return;
    const contents = JSON.stringify(game, null, 2), name = `再连接-回合${game.turn}-私有对局-${Date.now()}.json`;
    try { const result = await exportGameFile(name, contents); if (result) { setToast(result === 'saved' ? '私有对局存档已保存' : result === 'cancelled' ? '已取消导出，原对局仍在本机' : '已打开系统导出，原对局仍保存在本机'); return; } }
    catch { setToast('存档导出未完成，原对局仍保存在本机'); return; }
    const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); setToast('已导出私有对局，包含双方手牌，仅供本机保存或复现');
  }
  function changeDeck(id: string, amount: number) {
    if (amount < 0) { const copy = [...deck]; const index = copy.indexOf(id); if (index >= 0) copy.splice(index, 1); setDeck(copy); return; }
    const d = catalog[id], count = deck.filter(x => x === id).length;
    const max = d.kind === 'operator' ? 1 : { A: 1, B: 2, C: 3, D: 4 }[d.grade!];
    if (count >= max) return setToast('已达同名携带上限');
    if (deck.length >= 30) return setToast('牌组已满，请先移除一张');
    setDeck([...deck, id]);
  }
  const rulesContent = <div className="rules-copy">
    <h3>让三名干员抵达敌方目标点</h3><p>有效抵达的干员永久移出本局，不进入弃牌堆，也不返还费用。目标点仍有能阻挡的敌人时，先交战，不能直接得分。</p>
    <div className="rule-grid"><div><b>30 张</b><span>每方牌组</span></div><div><b>8 张</b><span>手牌上限</span></div><div><b>+8</b><span>己方回合收入</span></div><div><b>2 次</b><span>每回合部署</span></div></div>
    <h3>指挥点与循环</h3><p>初始 5/100。首次回合同样 +8。被击败后卡费 +15，撤退后卡费 +5，使用指令后其费用 +15：这些增加卡牌下次使用的费用，不回复余额。超限弃牌不涨价。</p>
    <h3>移动与战斗</h3><p>每名干员每己方回合移动一次。刚部署不能主动行动。先锋相邻移动免费，十字两格 3 点；近卫与特种 3，重装 1，其余 2。主动近战 1、远程 2，反击免费且绝不连锁。</p>
    <h3>同格与技能</h3><p>每格每方最多三人；敌方能阻挡队首决定准入容量。双方同格时自动交战，存活即对峙，下回合继续。技能在双方每回合开始充能。普通技能攻击费用倍增；弹药技能每次 +1 并耗弹。</p>
    <h3>状态与元素</h3><p>寒冷一层 +1、二层 +3，三层冻结；每个全局回合结束寒冷 −1。冻结仍阻挡。元素基础每次 1 点，合计九次按最多类型爆发；之后两回合不累计。烟雾阻止敌方指向，主动移动或攻击后解除。</p>
    <h3>原型边界</h3><p>当前卡牌与原创矢量插画为测试内容。提供训练 AI、本机轮流对局和预设演练；联机和反制卡响应窗口尚未开放。灼燃保留“再次爆发变 3 点”，免疫期间基础元素仍为 1。双方各二十回合后依次比得分、指挥点上限。</p>
  </div>;

  return   <div className={`app ${viewer} page-${page} ${preferences.effects ? '' : 'reduced-effects'}`} onContextMenu={e => { e.preventDefault(); setPending(undefined); setIntent('inspect'); setSelected(undefined); setDropPick(undefined); setDraggedCard(undefined); releaseDrag(); }}>
    <header className="topbar"><button className="brand" onClick={() => { setPage('home'); setPanel(undefined); }}><Mark small /><span>RE:CONNECTION<small>明日方舟 — 再连接</small></span></button>
      <span className="build-badge"><i /> {platformName} <b>0.3</b></span>
      <nav><button onClick={() => setPanel('rules')}>规则手册</button><button onClick={() => setPanel('settings')}>设置</button>
        {game && <button onClick={() => setPanel('save')}>对局存档</button>}
        {!nativeMobile && <button aria-label="切换全屏" onClick={() => toggleFullscreen().catch(() => setToast('当前窗口不支持全屏，请使用横屏模式'))}>⛶</button>}
        {page === 'battle' && <button className="pause-button" aria-label="暂停游戏" onClick={() => setPanel('pause')}>Ⅱ</button>}</nav></header>

    {page === 'home' && <main className="home">
      <div className="hero-copy">
        <span className="eyebrow">ARKNIGHTS / RE:CONNECTION</span>
        <h1>再连接<span>战术牌桌</span></h1>
        <p className="hero-description">将每一次部署，变成突破防线的可能。<br />在七乘九的战场上，用卡牌构筑你的战术。</p>
        <button className="training-action primary" onClick={() => start('local', 'computer')}><span><small>SOLO TRAINING</small>单人训练</span><b>→</b></button>
        <div className="hero-actions">
          <button className="primary" onClick={() => start('local')}>
            <span className="btn-text">开始本机对局</span>
            <span className="btn-icon">↗</span>
          </button>
          <button className="secondary" onClick={() => start('demo')}>
            <span className="btn-text">进入战术演练</span>
            <span className="btn-icon">→</span>
          </button>
        </div>
        <div className="hero-links">
          <button className="link-button" onClick={() => setPage('deck')}>
            配置测试牌组 · {deck.length}/30
            <span className="link-arrow">→</span>
          </button>
          {canResume && <button className="link-button" onClick={resume}>继续已保存对局 →</button>}
          {game && <button className="link-button" onClick={() => setPage('battle')}>返回当前对局 →</button>}
        </div>
        <div className="prototype-note">
          <span className="note-badge">OPERATIONS · 02</span>
          <p>单人训练 / 本机双人 · 7×9 战场 · 30 张构筑<br />先进入战术演练，熟悉部署与突破防线。</p>
        </div>
      </div>
      <div className="hero-visual">
        <div className="war-dossier">
          <span className="dossier-header">RHODES ISLAND / OPERATIONS DIVISION</span>
          <h2>行动部署图</h2>
          <div className="hero-grid">{Array.from({ length: 63 }, (_, i) => <i key={i} className={[10, 17, 24, 31, 38, 45, 52].includes(i) ? 'route' : ''} />)}</div>
          <small className="grid-label">机密 · 作战规划 / 07 × 09</small>
        </div>
        <div className="cover-cards">
          {['v1', 'g1', 'd1'].map(id => (
            <div className="cover-card" key={id}>
              <span className="card-profession">{catalog[id].profession}<b className="card-cost">{catalog[id].cost}</b></span>
              <CardArt data={catalog[id]} large />
              <h3 className="card-name">{catalog[id].name}</h3>
              <div className="card-stats">
                <b className="card-power">{catalog[id].power}</b>
                <Mark small />
                <b className="card-hp">{catalog[id].hp}</b>
              </div>
            </div>
          ))}
        </div>
        <div className="hero-label bottom">
          <b className="label-number">3</b>
          <span className="label-text">突破防线<br />重新建立连接</span>
        </div>
      </div>
      <div className="home-bottom">
        <span className="step-indicator"><span className="step-number">01</span> / 先行部署</span>
        <span className="step-indicator"><span className="step-number">02</span> / 突破防线</span>
        <span className="step-indicator"><span className="step-number">03</span> / 抵达目标</span>
      </div>
    </main>}

    {page === 'deck' && <main className="deck-builder"><div className="page-heading"><div><span className="eyebrow">DECK PREPARATION</span><h1>测试牌组配置</h1><p>双方使用同一套所选测试牌组，各自独立洗牌。卡牌均为规则验证内容。</p></div>
      <div className="deck-summary"><strong>{deck.length}<small>/30</small></strong><span>{deck.filter(id => catalog[id].kind === 'operator').length} 干员 · {deck.filter(id => catalog[id].kind === 'command').length} 指令</span>
        <button className="primary" disabled={!!validateDeck(deck)} onClick={() => setPage('home')}>使用此牌组</button></div></div>
      <div className="filters">{['全部', ...professions, '指令'].map(f => <button className={deckFilter === f ? 'active' : ''} key={f} onClick={() => setDeckFilter(f)}>{f}</button>)}
        <button className="reset" onClick={() => setDeck(defaultDeck)}>恢复推荐构筑</button></div>
      {validateDeck(deck) && <p className="notice">{validateDeck(deck)}</p>}
      <div className="catalog-grid">{definitions.filter(d => deckFilter === '全部' || d.profession === deckFilter || deckFilter === '指令' && d.kind === 'command').map(d =>
        <article className="catalog-card" key={d.id}><div className="catalog-title"><span>{d.profession ?? `${d.grade} 级指令`}</span><b>◇ {d.cost}</b></div><CardArt data={d} large />
          <h3>{d.name}<small>测试</small></h3><p>{d.description}</p><div className="deck-adjust"><button onClick={() => changeDeck(d.id, -1)} aria-label={`移除${d.name}`}>−</button>
            <span>{deck.filter(id => id === d.id).length}</span><button onClick={() => changeDeck(d.id, 1)} aria-label={`加入${d.name}`}>+</button></div></article>)}</div>
    </main>}

    {page === 'battle' && game && view && boardModel && <main className="battle" inert={!!handoff || !!panel}>
      <aside className="side-panel">
        <div className="battle-heading"><div><span className="eyebrow">TACTICAL OPERATION / {game.mode === 'demo' ? '预设演练' : '本机双人'}</span>
          <h1>再连接作战 <span>{opponentMode === 'computer' ? '单人训练 / 蓝方指挥官' : '测试地图 01'}</span></h1></div><div className="round-info"><span>全局回合</span><b>{String(game.turn).padStart(2, '0')}<small>/40</small></b><i /> <span>{sideName(viewer)}视角</span></div></div>
        <section className="opponent-rail" aria-label="对手牌区">
          <Resource player={view.players[other(viewer)]} enemy />
          <div className="enemy-hand"><span className="eyebrow">手牌 / {view.players[other(viewer)].handCount}</span><div>{Array.from({ length: view.players[other(viewer)].handCount }, (_, i) => <div className="card-back" key={i}><Mark small /></div>)}</div></div>
          <div className="side-piles">
            <button className="pile deck" title="抽牌堆内容隐藏" onClick={() => setToast('抽牌堆仅公开剩余张数')}><Mark small /><b>{view.players[other(viewer)].deckCount}</b><span>抽牌堆</span></button>
            <button className="pile discard" onClick={() => { setPile({ side: other(viewer), zone: 'discard' }); setPanel('pile'); }}><span className="pile-glyph">▤</span><b>{view.players[other(viewer)].discard.length}</b><span>弃牌堆</span></button>
          </div>
        </section>
        <div className="board-key"><span><i className="friendly-dot" /> 部署区</span><span><i className="enemy-dot" /> 目标点</span></div>
        <div className="side-piles">
          <button className="pile discard" onClick={() => { setPile({ side: viewer, zone: 'discard' }); setPanel('pile'); }}><span className="pile-glyph">▤</span><b>{view.players[viewer].discard.length}</b><span>弃牌堆</span></button>
          <button className="pile deck" onClick={() => setToast('抽牌堆顺序隐藏；自己的回合开始自动抽 2 张')}><Mark small /><b>{view.players[viewer].deckCount}</b><span>抽牌堆</span></button>
        </div>
        <div className="log-strip"><span>作战记录</span><p>{game.logs.at(-1)?.text}</p><button onClick={() => setPanel('save')}>日志与存档 ↗</button></div>
      </aside>
      <section className="map-section" ref={mapRef} data-intent={intent}>
        <div className="map-topline"><span>战场网格 · 7 × 9</span><span>{hovered && gridCoords ? `R${displayPosition(hovered, viewer).r}C${displayPosition(hovered, viewer).c}` : '选择卡牌或干员'}</span></div>
        <Board model={boardModel} onViewport={setViewport} onCell={cellClick} onHover={setHovered} onHoverUnit={handleHoverUnit}
          onRight={() => { setDropPick(undefined); setDraggedCard(undefined); }}
          onDirectionHover={direction => setDropPick(current => current && current.direction !== direction ? { ...current, direction } : current)}
          onDirection={direction => {
            if (!dropPick) return;
            const { cardId, position } = dropPick;
            setDropPick(undefined);
            onAction({ type: 'deploy', card: cardId, position, direction });
          }} />
        <div className="map-tools"><button aria-label="放大地图" disabled={viewport.zoom >= 3} onClick={() => setViewport(v => ({ ...v, zoom: Math.min(3, v.zoom + .5) }))}>＋</button><button aria-label="还原地图" onClick={() => setViewport({ zoom: 1, x: BOARD_W / 2, y: BOARD_H / 2 })}>{Math.round(viewport.zoom * 100)}%</button></div>
        {dropPick && <div className="aiming-hud" aria-live="polite"><i>{arrows[((dropPick.direction ?? (game.active === 'blue' ? 0 : 2)) + (viewer === 'red' ? 2 : 0)) % 4]}</i><span>部署朝向</span><small>拖动定向 · 点击箭头</small></div>}
        <div className="map-bottomline"><span>{dropPick ? '拖出中心标记确定朝向 · 点击周围箭头也可确认' : intent === 'deploy' ? '选择部署区与朝向' : intent === 'move' ? '选择落点与朝向' : intent === 'attack' ? '选择进攻目标' : intent === 'heal' ? '选择治疗目标' : intent === 'command' ? '选择指令目标' : '拖动卡牌部署 · 悬停查看 · 右键取消 · Esc 返回'}</span>
          {intent !== 'inspect' && <button onClick={() => { setIntent('inspect'); setSelected(undefined); setDropPick(undefined); }}>取消选择 ×</button>}</div>
        {focused && unitsAt(game, focused).length > 1 && <div className="cell-queue"><span className="eyebrow">当前区块队列</span>{unitsAt(game, focused).map((u, i) => <button key={u.id} onClick={() => chooseUnit(u)}><i className={u.owner === viewer ? 'friendly-dot' : 'enemy-dot'} /><span>{definition(game, u.id).name}</span><small>{u.hp} HP</small><b>#{i + 1}</b></button>)}</div>}
      </section>
      <section className={`friendly-rail ${draggedCard ? 'card-in-hand' : ''}`} aria-label="手牌区">
        <div className="hand-meta">
          <Resource player={view.players[viewer]} />
          <div className="action-quota"><span>部署</span><b>{game.players[game.active].deployed}<small>/2</small></b></div>
          <button className="removed-link" onClick={() => { setPile({ side: viewer, zone: 'removed' }); setPanel('pile'); }}>永久移除 <b>{game.players[viewer].removed.length}</b> →</button>
        </div>
        <div className="hand-area"><div className="hand-label"><span>手牌 <b>{view.players[viewer].handCount}/8</b></span><span>{active ? '拖动卡牌部署' : '等待回合交接'}</span></div>
          <div className={`hand-cards ${draggedCard ? 'card-dragging' : ''}`} ref={handRef}>{handoff ? Array.from({ length: view.players[viewer].handCount }, (_, i) => <div className="card-back" key={i}><Mark small /></div>) : view.players[viewer].hand?.map((card, index, cards) => {
            const d = catalog[card.definition];
            const inHand = draggedCard?.cardId === card.id;
            return <button className={`hand-card ${d.kind === 'command' ? 'command' : ''} ${inHand ? 'drag-card-proxy' : ''} ${tapCard && selected === card.id ? 'tap-selected' : ''}`} key={card.id}
              style={{ '--fan': `${(index - (cards.length - 1) / 2) * 2.4}deg`, '--fan-lift': `${Math.abs(index - (cards.length - 1) / 2) * 2}px`,
                ...(inHand ? { left: draggedCard.x, top: draggedCard.y } : {}) } as React.CSSProperties}
              data-testid={`card-${card.definition}`} data-card-id={card.id} aria-label={`${d.name}，${card.cost}费`}
              onMouseEnter={() => { setHoveredUnit(undefined); setPreviewed(card.id); }} onMouseLeave={() => setPreviewed(p => (p === card.id ? undefined : p))}
              onPointerDown={e => startCardDrag(card, e)} onPointerMove={e => moveCardDrag(card, e)}
              onPointerUp={endCardDrag} onPointerCancel={cancelCardDrag}>
              <HandCardFace data={d} cost={card.cost} />
              {inHand && <span className="drag-hint">已拿起 · 拖至战场</span>}
            </button>;
          })}</div></div>
        <div className="hand-status">
          <div className={`turn-beacon ${active ? 'lit' : 'enemy'}`}><i className={`triangle ${active ? 'down' : 'up'}`} /><span>{active ? '行动中' : '等待'}</span></div>
          <div className="hand-score">
            {[viewer, other(viewer)].map(side => <div className={`score-row ${side !== viewer ? 'enemy' : ''}`} key={side} title="抵达进度"><div>{[0, 1, 2].map(i => <i key={i} className={i < game.players[side].score ? 'scored' : ''} />)}</div><b>{game.players[side].score}/3</b></div>)}
          </div>
          <button className="end-turn" disabled={!active || game.phase !== 'action'} onClick={() => onAction({ type: 'end' })}>{computerTurn ? '对手行动中' : '结束回合'} <span>{computerTurn ? '···' : '→'}</span></button>
        </div>
      </section>
      <aside className="info-panel" data-kind={infoUnitData ? 'unit' : infoCardData ? 'card' : 'empty'}>
        <div className="section-label">情报 <span>DETAIL</span></div><div className="info-scroll">
        {game && infoUnitData && infoUnitObj ? <>
          <div className="tooltip-title"><span>{infoUnitData.profession} <i>测试卡</i></span><h2>{infoUnitData.name}</h2><p>{infoUnitData.description}</p></div>
          <div className="tooltip-stats"><div><span>生命</span><b>{infoUnitObj.hp}<small>/{infoUnitData.hp}</small></b></div><div><span>{infoUnitData.profession === '医疗' ? '治疗' : infoUnitData.damage === 'arts' ? '法伤' : infoUnitData.damage === 'true' ? '真伤' : '物伤'}</span><b>{infoUnitData.power}</b></div>
            <div><span>物抗 / 法抗</span><b>{infoUnitData.armor}<small> / {infoUnitData.resist}</small></b></div><div><span>阻挡</span><b>{infoUnitData.block}</b></div></div>
          <div className="status-tags">{infoUnitObj.deployed === game.turn && <span>部署休整</span>}{infoUnitObj.moved && <span>本回合已移动</span>}{blocked(game, infoUnitObj) && <span>被阻挡</span>}
            {frozen(game, infoUnitObj) && <span>冻结</span>}{infoUnitObj.cold > 0 && <span>寒冷 {infoUnitObj.cold} 层</span>}{infoUnitObj.smoke && <span>烟雾</span>}{infoUnitObj.nerve && <span>神经待发</span>}{infoUnitObj.immuneUntil >= game.turn && <span>元素免疫</span>}</div>
          <div className="skill-box"><div><b>{infoUnitData.skill!.name}</b><span>{infoUnitObj.skillActive ? infoUnitData.skill!.type === 'ammo' ? `弹药 ${infoUnitObj.ammo}` : '技能生效中' : `${infoUnitObj.charge}/${infoUnitData.skill!.turns + infoUnitObj.extraCharge}`}</span></div>
            <div className="charge-line"><i style={{ width: `${infoUnitObj.skillActive ? 100 : 100 * infoUnitObj.charge / (infoUnitData.skill!.turns + infoUnitObj.extraCharge)}%` }} /></div></div>
          <div className="element-detail"><span>元素累计 {Object.values(infoUnitObj.elements).reduce((a, b) => a + b, 0)}/{ELEMENT_THRESHOLD}</span><div>{(['burn', 'nerve', 'decay'] as const).map(e => <small key={e}>{elementName[e]} {infoUnitObj.elements[e]}</small>)}</div></div>
        </> : game && infoCardData && infoCard ? <>
          <div className="tooltip-title"><span>{infoCardData.profession ?? `${infoCardData.grade} 级指令`} <i>测试卡</i></span><h2>{infoCardData.name}</h2></div>
          <CardArt data={infoCardData} large />
          <div className="cost-detail"><span>当前费用</span><b>{infoCard.cost} ◇</b></div>
          <p className="tooltip-desc">{infoCardData.description}</p>
          {infoCardData.kind === 'operator' && <p className="hint">拖动到部署区即可部署。</p>}
        </> : <div className="info-empty"><Mark /><p>悬停手牌或战场棋子<br />查看对应情报</p><span>HOVER TO INSPECT</span></div>}
      </div>
          {infoUnitObj && infoUnitData && infoUnitFriendly && active && <div className="operator-actions">
            <button className={intent === 'move' && selected === infoUnitObj.id ? 'active' : ''} onClick={() => { setSelected(infoUnitObj.id); setIntent('move'); }}>移动 <span>{infoUnitObj.moved ? '已使用' : '选择范围'}</span></button>
            <button className={(intent === 'attack' || intent === 'heal') && selected === infoUnitObj.id ? 'active' : ''} onClick={() => { setSelected(infoUnitObj.id); setIntent(infoUnitData.profession === '医疗' ? 'heal' : 'attack'); }}>{infoUnitData.profession === '医疗' ? '治疗' : '攻击'}<span>{actionCost(game, infoUnitObj, infoUnitData.profession === '医疗')} ◇</span></button>
            <button onClick={() => onAction({ type: infoUnitObj.skillActive ? 'closeSkill' : 'skill', unit: infoUnitObj.id })}>{infoUnitObj.skillActive ? '关闭技能' : '开启技能'}</button>
            <button className="retreat" onClick={() => setPending({ action: { type: 'retreat', unit: infoUnitObj.id }, title: '撤退干员', description: `「${infoUnitData.name}」洗入弃牌堆，后续部署费 +5，不回复指挥点；撤退不限次数。` })}>撤退</button>
          </div>}
      </aside>
    </main>}

    {game && page === 'battle' && !handoff && game.phase !== 'over' && <div className="turn-announcement" key={`${game.turn}-${opponentMode}`} aria-hidden="true"><span>{game.active === viewer ? '你的回合' : opponentMode === 'computer' ? '训练对手回合' : '敌方回合'}</span><small>TURN {String(game.turn).padStart(2, '0')}</small></div>}
    {computerTurn && page === 'battle' && <div className="thinking-indicator" role="status"><i /><span>训练对手正在行动</span></div>}
    {page === 'battle' && <div className="rotate-device"><Mark /><h2>横屏展开战场</h2><p>将手机横过来，获得完整棋盘和操作区域。</p><button className="secondary" onClick={() => setPage('home')}>返回主菜单</button></div>}

    {pending && game && <Modal title={pending.title} onClose={() => setPending(undefined)}><p className="confirm-description">{pending.description}</p>
      {pending.direction && 'direction' in pending.action && <div className="direction-picker"><span>落地朝向</span>{arrows.map((arrow, index) => {
        const direction = ((index + (viewer === 'red' ? 2 : 0)) % 4) as Direction;
        return <button key={arrow} className={pending.action && 'direction' in pending.action && pending.action.direction === direction ? 'active' : ''}
          onClick={() => setPending({ ...pending, action: { ...pending.action, direction } as Action })}>{arrow}</button>;
      })}</div>}
      <div className="preview-events">{pendingResult && !pendingResult.ok ? <p className="error">{pendingResult.error}</p> : pendingResult?.ok && pendingResult.state.logs.filter(e => e.id > game.sequence).map(e => <p key={e.id}>{e.text}</p>)}</div>
      <div className="modal-actions"><button className="secondary" onClick={() => setPending(undefined)}>取消</button><button className="primary" disabled={!pendingResult?.ok} onClick={() => onAction(pending.action)}>确认执行</button></div>
    </Modal>}

    {handoff && <div className="handoff-screen"><Mark /><span className="eyebrow">PASS THE COMMAND</span><h1>请交给{sideName(handoff)}指挥官</h1><p>双方手牌已遮蔽。下一位玩家确认后，<br />地图旋转至其视角，显示自己的手牌。</p>
      <button className="primary" onClick={() => { setViewer(handoff); setHandoff(undefined); setIntent('inspect'); setSelected(undefined); setPending(undefined); setPanel(undefined); setDropPick(undefined); }}>我是{sideName(handoff)}，开始回合 →</button></div>}

    {game?.phase === 'discard' && !handoff && !computerTurn && page === 'battle' && <Modal title={`手牌超限 · 请选择 ${game.players[game.active].hand.length - 8} 张弃牌`}>
      <p className="confirm-description">被弃置的牌洗入弃牌堆，不增加费用。选择完成前不能继续行动。</p>
      <div className="discard-options">{game.players[game.active].hand.map(id => <button className={discardSelection.includes(id) ? 'active' : ''} key={id} onClick={() => setDiscardSelection(list => list.includes(id) ? list.filter(x => x !== id) : [...list, id])}>
        <span>{catalog[game.cards[id].definition].name}</span><b>◇{game.cards[id].cost}</b></button>)}</div>
      <button className="primary full" disabled={discardSelection.length !== game.players[game.active].hand.length - 8} onClick={() => onAction({ type: 'discard', cards: discardSelection })}>确认弃置 {discardSelection.length} 张</button>
    </Modal>}

    {game?.phase === 'over' && page === 'battle' && <Modal title={game.winner === 'draw' ? '作战结束 · 平局' : `作战结束 · ${sideName(game.winner as Side)}胜利`}>
      <div className="result-scores"><b>{game.players.blue.score}<span>蓝方抵达</span></b><Mark /><b>{game.players.red.score}<span>红方抵达</span></b></div><p>{game.result}</p><p className="hint">全局 {game.turn} 回合 · 蓝方上限 {game.players.blue.cap} / 红方上限 {game.players.red.cap}</p>
      <div className="modal-actions"><button className="secondary" onClick={() => setPage('home')}>返回主菜单</button><button className="primary" onClick={() => start('local', opponentMode)}>开始新对局</button></div>
    </Modal>}

    {panel === 'rules' && <Modal title="作战规则速查" wide onClose={() => setPanel(undefined)}>{rulesContent}</Modal>}
    {panel === 'settings' && <Modal title="游戏设置" onClose={() => setPanel(undefined)}>
      <label className="setting-row"><span>音效</span><input type="checkbox" checked={preferences.sound} onChange={e => setPreferences(p => ({ ...p, sound: e.target.checked }))} /></label>
      <label className="setting-row"><span>背景音乐</span><input type="checkbox" checked={preferences.music} onChange={e => setPreferences(p => ({ ...p, music: e.target.checked }))} /></label>
      <label className="setting-row"><span>音量 {Math.round(preferences.volume * 100)}%</span><input type="range" min="0" max="100" value={Math.round(preferences.volume * 100)} onChange={e => setPreferences(p => ({ ...p, volume: Number(e.target.value) / 100 }))} /></label>
      <label className="setting-row"><span>战斗动画</span><input type="checkbox" checked={preferences.effects} onChange={e => setPreferences(p => ({ ...p, effects: e.target.checked }))} /></label>
      <label className="setting-row"><span>显示区块坐标</span><input type="checkbox" checked={gridCoords} onChange={e => setPreferences(p => ({ ...p, coordinates: e.target.checked }))} /></label>
      <p className="hint">设置自动保存在本机。横屏操作时，点选卡牌后点击目标格即可使用；也可以直接拖拽。放大棋盘后可拖动地图查看其他位置。</p>
      <button className="secondary full" onClick={() => { setPage('deck'); setPanel(undefined); }}>配置测试牌组</button></Modal>}
    {panel === 'pause' && <Modal title="作战暂停" onClose={() => setPanel(undefined)}>
      <p className="hint">{opponentMode === 'computer' ? '训练对手已暂停。' : ''}当前进度会自动保存在本机。</p>
      <div className="pause-actions"><button className="primary full" onClick={() => { if (game) setPage('battle'); setPanel(undefined); }}>继续作战</button>
        <button className="secondary full" onClick={() => setPanel('settings')}>游戏设置</button>
        <button className="secondary full" onClick={async () => { try { if (game) await saveGame(game, opponentMode); setCanResume(!!game); setPanel(undefined); setPage('home'); } catch { setToast('保存失败，请先导出对局或重试'); } }}>保存并返回主菜单</button>
        {(nativeMobile || desktopClient) && <button className="text-button" onClick={async () => { try { if (game) await saveGame(game, opponentMode); await exitGame(); } catch { setToast('保存失败，请先保存或导出对局'); } }}>退出游戏</button>}</div>
    </Modal>}
    {panel === 'save' && <Modal title="对局存档与作战记录" wide onClose={() => setPanel(undefined)}>
      <div className="save-actions"><button className="primary" disabled={!game} onClick={() => game && saveGame(game, opponentMode).then(() => { setToast('已保存当前对局'); setCanResume(true); }).catch(e => setToast(e.message))}>保存当前对局</button>
        <button className="secondary" onClick={resume} disabled={!canResume}>载入本地存档</button><button className="secondary" onClick={exportGame} disabled={!game}>导出对局 JSON</button><button className="secondary" onClick={() => importInput.current?.click()}>导入对局</button></div>
      <p className="hint">每次行动后与切到后台时自动保存；也可手动保存。导出的私有对局包含双方手牌，仅用于本机存档或开发复现。</p>
      <div className="full-log">{game?.logs.slice().reverse().map(entry => <div key={entry.id}><span>T{entry.turn.toString().padStart(2, '0')}</span><p>{entry.text}</p></div>)}</div>
    </Modal>}
    {panel === 'pile' && pile && game && <Modal title={`${sideName(pile.side)}${pile.zone === 'discard' ? '弃牌堆' : '永久移除区'}`} onClose={() => setPanel(undefined)}>
      <p className="hint">{pile.zone === 'discard' ? '卡费保留；只有抽牌堆为空且需要抽牌时才洗回。展示顺序不代表未来抽牌顺序。' : '已抵达干员本局无法再使用，不参与牌库循环。'}</p>
      <div className="pile-list">{game.players[pile.side][pile.zone].map(id => <div key={id}><span>{catalog[game.cards[id].definition].name}</span><b>当前费用 ◇{game.cards[id].cost}</b></div>)}</div>
      {!game.players[pile.side][pile.zone].length && <div className="empty-state">此区域暂无卡牌</div>}
    </Modal>}
    <input ref={importInput} type="file" accept=".json,application/json" hidden onChange={async e => {
      const file = e.target.files?.[0]; if (!file) return;
      if (file.size > 2 * 1024 * 1024) { setToast('文件过大，导入上限为 2 MB'); e.target.value = ''; return; }
      try { const next = loadGame(await file.text()); setGame(next); setOpponentMode('local'); setViewport({ zoom: 1, x: BOARD_W / 2, y: BOARD_H / 2 }); setTapCard(false); setDropPick(undefined); setPage('battle'); setHandoff(next.phase === 'over' ? undefined : next.active); setPanel(undefined); setSelected(undefined); setPending(undefined); setToast('对局导入成功'); }
      catch (error) { setToast(error instanceof Error ? error.message : '导入失败，原对局已保留'); }
      e.target.value = '';
    }} />
    {toast && <div className="toast" role="status"><span>◇</span>{toast}</div>}
  </div>;
}
