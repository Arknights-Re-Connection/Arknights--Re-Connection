import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const base = process.env.PROTOTYPE_URL || 'http://127.0.0.1:5173';
await mkdir('artifacts/mobile', { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
const page = await context.newPage(), errors = [], checks = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
async function check(name, work) { await work(); checks.push(name); console.log('PASS ' + name); }
async function point(r, c, zoom = 1) {
  const bounds = await page.locator('canvas').boundingBox(); assert.ok(bounds);
  return { x: bounds.x + (410 + (50 + (c - .5) * 80 - 410) * zoom) * bounds.width / 820,
    y: bounds.y + (410 + (50 + (r - .5) * 80 - 410) * zoom) * bounds.height / 820 };
}
async function tapCell(r, c, zoom = 1) { const p = await point(r, c, zoom); await page.touchscreen.tap(p.x, p.y); }
async function state() {
  await page.getByRole('button', { name: '对局存档', exact: true }).tap();
  const waiting = page.waitForEvent('download'); await page.getByRole('button', { name: '导出对局 JSON', exact: true }).tap();
  const download = await waiting, value = JSON.parse(await readFile(await download.path(), 'utf8'));
  await page.getByRole('button', { name: '关闭窗口', exact: true }).tap(); return value;
}
try {
  await page.goto(base);
  await check('手机横屏主菜单和可见训练入口', async () => {
    await page.getByRole('button', { name: /单人训练/ }).waitFor();
    const bounds = await page.getByRole('button', { name: /单人训练/ }).boundingBox(); assert.ok(bounds.y + bounds.height <= 390);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: 'artifacts/mobile/home-landscape.png' });
    await page.getByRole('button', { name: /进入战术演练/ }).tap(); await page.locator('canvas').waitFor();
  });
  await check('手机战场、手牌与结束回合同屏显示', async () => {
    for (const selector of ['canvas', '.friendly-rail', '.operation-right > .end-turn']) {
      const bounds = await page.locator(selector).boundingBox(); assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.y + bounds.height <= 391, selector + JSON.stringify(bounds));
    }
    await page.screenshot({ path: 'artifacts/mobile/battle-landscape.png' });
  });
  await check('真正触摸点选部署，部署当回合不能移动', async () => {
    await page.getByTestId('card-v3').tap(); await tapCell(8, 5);
    assert.equal(await page.getByRole('button', { name: '确认执行', exact: true }).isEnabled(), true);
    await page.getByRole('button', { name: '确认执行', exact: true }).tap();
    await page.locator('.operator-actions').getByRole('button', { name: /^移动/ }).tap(); await tapCell(7, 5);
    assert.equal(await page.getByRole('button', { name: '确认执行', exact: true }).isEnabled(), false);
    assert.match(await page.getByRole('dialog').innerText(), /部署当回合/);
    await page.getByRole('button', { name: '取消', exact: true }).tap();
    await page.locator('.map-bottomline button').tap();
  });
  await check('触摸拖拽部署使用同一规则校验', async () => {
    const card = await page.getByTestId('card-d3').boundingBox(), target = await point(8, 4);
    const start = { x: card.x + card.width / 2, y: card.y + card.height / 2 };
    const session = await context.newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...start, id: 1 }] });
    for (let step = 1; step <= 12; step++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + (target.x - start.x) * step / 12, y: start.y + (target.y - start.y) * step / 12, id: 1 }] });
      await page.waitForTimeout(25);
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.getByRole('dialog', { name: '确认部署' }).waitFor();
    await page.getByRole('button', { name: '确认执行', exact: true }).tap();
    const saved = await state(); assert.equal(saved.players.blue.cp, 16); assert.equal(saved.players.blue.deployed, 2);
    const unit = Object.values(saved.units).find(u => saved.cards[u.id].definition === 'd3' && u.owner === 'blue');
    assert.deepEqual([unit.r, unit.c], [8, 4]);
  });
  await check('放大后的点击坐标正确，操作区无需滚动寻找', async () => {
    await page.getByRole('button', { name: '放大地图', exact: true }).tap();
    await page.getByRole('button', { name: '还原地图', exact: true }).filter({ hasText: '150%' }).waitFor();
    await tapCell(6, 4, 1.5);
    assert.equal(await page.locator('.detail-title h2').innerText(), '刃线');
    const attack = await page.locator('.operator-actions').getByRole('button', { name: /^攻击/ }).boundingBox(); assert.ok(attack.y + attack.height <= 390);
    await page.screenshot({ path: 'artifacts/mobile/zoom-and-actions.png' });
    await page.getByRole('button', { name: '还原地图', exact: true }).tap();
  });
  await check('暂停和设置可用，设置跨刷新保留', async () => {
    await page.getByRole('button', { name: '暂停游戏', exact: true }).tap();
    await page.getByRole('dialog', { name: '作战暂停' }).waitFor();
    await page.getByRole('button', { name: '游戏设置', exact: true }).tap();
    await page.getByLabel('音效', { exact: true }).uncheck(); await page.getByLabel('战斗动画', { exact: true }).uncheck();
    await page.getByRole('button', { name: '关闭窗口', exact: true }).tap();
    await page.reload(); await page.getByRole('button', { name: '设置', exact: true }).tap();
    assert.equal(await page.getByLabel('音效', { exact: true }).isChecked(), false); assert.equal(await page.getByLabel('战斗动画', { exact: true }).isChecked(), false);
    await page.getByRole('button', { name: '关闭窗口', exact: true }).tap();
  });
  await check('训练 AI 在独立线程行动、暂停停止行动、回合结束交还玩家', async () => {
    await page.goto(base + '/?seed=42'); await page.getByRole('button', { name: /单人训练/ }).tap();
    await page.getByRole('button', { name: /^结束回合/ }).tap();
    await page.getByRole('button', { name: '暂停游戏', exact: true }).tap();
    const turn = await page.locator('.round-info').innerText();
    await page.waitForTimeout(1000); assert.equal(await page.locator('.round-info').innerText(), turn);
    await page.getByRole('button', { name: '继续作战', exact: true }).tap();
    await page.waitForFunction(() => document.querySelector('.round-info > b')?.textContent?.startsWith('03'), { timeout: 20000 });
    assert.equal(await page.locator('.handoff-screen').count(), 0);
    const saved = await state(); assert.equal(saved.active, 'blue'); assert.equal(saved.players.blue.cp, 21);
    assert.ok(Object.values(saved.units).some(u => u.owner === 'red'));
    await page.screenshot({ path: 'artifacts/mobile/training.png' });
    await page.reload(); await page.getByRole('button', { name: /继续已保存对局/ }).tap();
    assert.equal(await page.locator('.handoff-screen').count(), 0); assert.match(await page.locator('.battle-heading h1').innerText(), /单人训练/);
  });
  await check('竖屏明确引导横屏，不把战场变成网页长列表', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('heading', { name: '横屏展开战场' }).waitFor(); await page.screenshot({ path: 'artifacts/mobile/portrait-guide.png' });
    await page.locator('.rotate-device').getByRole('button', { name: '返回主菜单' }).tap();
    assert.equal(await page.locator('.rotate-device').count(), 0);
  });
  assert.deepEqual(errors, []);
  await writeFile('artifacts/mobile/results.json', JSON.stringify({ date: new Date().toISOString(), checks, errors }, null, 2));
  console.log(`Mobile acceptance: ${checks.length} groups passed.`);
} catch (error) { await page.screenshot({ path: 'artifacts/mobile/failure.png' }); console.error(error); process.exitCode = 1; }
finally { await browser.close(); }
