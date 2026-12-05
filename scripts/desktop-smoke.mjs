import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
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
  await page.getByTestId('card-v3').click();
  const rect = await page.locator('canvas').boundingBox();
  await page.mouse.click(rect.x + 410 / 820 * rect.width, rect.y + 650 / 820 * rect.height);
  await page.getByRole('button', { name: '确认执行', exact: true }).click();
  assert.match(await page.locator('.log-strip').innerText(), /部署/);
  await page.screenshot({ path: 'artifacts/desktop/game-window.png' });
  await page.getByRole('button', { name: '暂停游戏', exact: true }).click();
  await page.getByRole('dialog', { name: '作战暂停' }).waitFor();
  await page.getByRole('button', { name: '保存并返回主菜单', exact: true }).click();
  await page.getByRole('button', { name: /单人训练/ }).click();
  await page.getByRole('button', { name: /^结束回合/ }).click();
  await page.waitForFunction(() => document.querySelector('.round-info > b')?.textContent?.startsWith('03'), { timeout: 20000 });
  assert.equal(await page.locator('.handoff-screen').count(), 0);
  assert.ok(Number(await page.locator('.opponent-rail .resource-number strong').innerText()) < 13, 'AI must actually play cards, not just end its turn');
  assert.deepEqual(errors, []);
  await writeFile('artifacts/desktop/results.json', JSON.stringify({ date: new Date().toISOString(), origin: page.url(), checks: ['Offline custom protocol', 'Sandboxed renderer', 'Local texture and worker assets', 'Deploy action', 'Pause and save', 'AI turn'], errors }, null, 2));
  console.log('PASS Windows native game window, sandbox, offline resources, deployment, pause/save and AI worker.');
} finally { await app.close(); }
