import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
await mkdir('artifacts/desktop', { recursive: true });
const root = process.cwd(), errors = [];
const app = await electron.launch({
  ...(process.env.RECONNECTION_EXE ? { executablePath: process.env.RECONNECTION_EXE } : {}),
  args: process.env.RECONNECTION_EXE ? [] : [path.join(root, 'apps/desktop/main.cjs')],
  env: { ...process.env, RECONNECTION_SMOKE: '1', RECONNECTION_USER_DATA: path.join(root, 'artifacts/desktop/user-data') },
});
try {
  const page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await page.getByTestId('card-v3').waitFor(); await page.locator('canvas').waitFor();
  assert.match(page.url(), /^reconnection:\/\/game\//);
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  const source = await page.getByTestId('card-v3').boundingBox();
  const rect = await page.locator('canvas').boundingBox();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2); await page.mouse.down();
  await page.mouse.move(rect.x + 410 / 660 * rect.width, rect.y + 650 / 820 * rect.height, { steps: 10 }); await page.mouse.up();
  await page.locator('.board-canvas.aiming').waitFor();
  await page.mouse.click(rect.x + 410 / 660 * rect.width, rect.y + 570 / 820 * rect.height);
  assert.match(await page.locator('.log-strip').innerText(), /部署/);
  await page.screenshot({ path: 'artifacts/desktop/game-window.png' });
  const exported = path.join(root, 'artifacts/desktop/exported-game.json');
  await app.evaluate(({ dialog }, destination) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: destination }); }, exported);
  await page.getByRole('button', { name: '对局存档', exact: true }).click();
  await page.getByRole('button', { name: '导出对局 JSON', exact: true }).click();
  await page.getByRole('status').filter({ hasText: '私有对局存档已保存' }).waitFor();
  const saved = JSON.parse(await readFile(exported, 'utf8')); assert.equal(saved.players.blue.cp, 21);
  await page.getByRole('button', { name: '关闭窗口', exact: true }).click();
  await page.getByRole('button', { name: '暂停游戏', exact: true }).click();
  await page.getByRole('dialog', { name: '作战暂停' }).waitFor();
  await page.getByRole('button', { name: '保存并返回主菜单', exact: true }).click();
  await page.getByRole('button', { name: /单人训练/ }).click();
  await page.getByRole('button', { name: /^结束回合/ }).click();
  await page.waitForFunction(() => document.querySelector('.round-info > b')?.textContent?.startsWith('03'), { timeout: 20000 });
  assert.equal(await page.locator('.handoff-screen').count(), 0);
  assert.ok(Number(await page.locator('.opponent-rail .resource-number strong').innerText()) < 13, 'AI must actually play cards, not just end its turn');
  assert.deepEqual(errors, []);
  await writeFile('artifacts/desktop/results.json', JSON.stringify({ date: new Date().toISOString(), origin: page.url(), packaged: !!process.env.RECONNECTION_EXE, checks: ['Offline custom protocol', 'Sandboxed renderer', 'Local texture and worker assets', 'Drag deploy and facing', 'Native file export (dialog path selected by harness)', 'Pause and save', 'AI turn'], errors }, null, 2));
  console.log('PASS Windows native game window, sandbox, offline resources, deployment, pause/save and AI worker.');
} finally { await app.close(); }
