import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
const source = await readFile(new URL('../apps/client/public/icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
const images = [];
try {
  const page = await browser.newPage();
  for (const size of [32, 48, 256]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;width:100%;height:100%;background:transparent}svg{width:100%;height:100%;display:block}</style>${source}`);
    images.push({ size, data: await page.screenshot({ omitBackground: true }) });
  }
} finally { await browser.close(); }
const header = Buffer.alloc(6 + images.length * 16); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
let offset = header.length;
images.forEach(({ size, data }, index) => {
  const entry = 6 + index * 16;
  header[entry] = size === 256 ? 0 : size; header[entry + 1] = header[entry];
  header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6); header.writeUInt32LE(data.length, entry + 8); header.writeUInt32LE(offset, entry + 12); offset += data.length;
});
await writeFile(new URL('../apps/desktop/icon.ico', import.meta.url), Buffer.concat([header, ...images.map(i => i.data)]));
console.log('Created original multi-resolution Windows icon.');
