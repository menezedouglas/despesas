import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const directory = fileURLToPath(new URL('../assets/', import.meta.url));
await mkdir(directory, { recursive: true });
const svg = await readFile(join(directory, 'icon.svg'), 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><style>html,body{margin:0;width:100%;height:100%;background:transparent}svg{display:block;width:100vw;height:100vh}</style></head><body>${svg}</body></html>`);
  await page.setViewportSize({ width: 512, height: 512 });
  await page.screenshot({ path: join(directory, 'icon.png'), omitBackground: true });
  const sizes = [16, 32, 48, 64, 128, 256];
  const images = [];
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size });
    images.push(await page.screenshot({ omitBackground: true }));
  }
  // Windows Vista and later support PNG-compressed images in ICO containers.
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  for (let index = 0; index < images.length; index++) {
    const start = 6 + index * 16;
    header[start] = sizes[index] === 256 ? 0 : sizes[index];
    header[start + 1] = header[start];
    header.writeUInt16LE(1, start + 4);
    header.writeUInt16LE(32, start + 6);
    header.writeUInt32LE(images[index].length, start + 8);
    header.writeUInt32LE(offset, start + 12);
    offset += images[index].length;
  }
  await writeFile(join(directory, 'icon.ico'), Buffer.concat([header, ...images]));
  console.log(`Generated assets/icon.png (512×512) and assets/icon.ico (${sizes.join(', ')}px).`);
} finally {
  await browser.close();
}
