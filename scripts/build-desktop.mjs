import { packager } from '@electron/packager';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const electron = JSON.parse(await readFile(path.join(root, 'node_modules/electron/package.json'), 'utf8'));
const stage = path.join(root, 'artifacts', 'desktop-stage');
const output = path.join(root, 'release', 'windows');
// All replaceable build output must stay inside this project's generated folders.
for (const destination of [stage, output]) if (!destination.startsWith(root + path.sep)) throw new Error('Build destination outside project');
await mkdir(path.join(stage, 'apps/desktop'), { recursive: true });
await cp(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true });
for (const name of ['main.cjs', 'preload.cjs', 'icon.ico']) await cp(path.join(root, 'apps/desktop', name), path.join(stage, 'apps/desktop', name));
await writeFile(path.join(stage, 'package.json'), JSON.stringify({ name: 'reconnection-game', version: manifest.version, main: 'apps/desktop/main.cjs', description: '再连接 · 战术卡牌', author: 'Arknights Re-Connection' }, null, 2));
const paths = await packager({
  dir: stage, out: output, name: 'ReConnection', executableName: 'ReConnection', platform: 'win32', arch: 'x64',
  appVersion: manifest.version, electronVersion: electron.version, asar: true, prune: false, overwrite: true,
  icon: path.join(root, 'apps/desktop/icon.ico'),
  win32metadata: { CompanyName: 'Arknights Re-Connection', FileDescription: '再连接 · 战术卡牌', ProductName: '再连接', InternalName: 'ReConnection' },
});
const archive = path.join(root, 'release', `ReConnection-Windows-${manifest.version}-x64.zip`);
const result = spawnSync('tar.exe', ['-a', '-c', '-f', archive, '-C', output, path.basename(paths[0])], { stdio: 'inherit', windowsHide: true });
if (result.status !== 0) throw new Error('Could not archive Windows game');
const hash = createHash('sha256'); for await (const chunk of createReadStream(archive)) hash.update(chunk);
await writeFile(archive + '.sha256', hash.digest('hex') + '  ' + path.basename(archive) + '\n');
console.log(`Windows game: ${paths[0]}`); console.log(`Portable archive: ${archive}`);
