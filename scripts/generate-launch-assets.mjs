// Run from the project root after changing app/icon.svg.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const svg = await readFile('app/icon.svg', 'utf8');
const screens = JSON.parse(await readFile('shared/ui/launch/phone-screens.json', 'utf8'));
const square = svg.replace(' rx="23"', '');
const maskable = square.replace('<path', '<g transform="translate(6 6) scale(.88)"><path')
  .replace('</svg>', '</g></svg>');
const render = (size, source = svg) =>
  sharp(Buffer.from(source), { density: 576 }).resize(size).png().toBuffer();

await mkdir('public/launch', { recursive: true });
await writeFile('public/icon.png', await render(192));
await writeFile('public/logo.png', await render(512));
await writeFile('public/apple-icon.png', await render(180, square));
await writeFile('public/launch/maskable.png', await render(512, maskable));

// ICO directory with one PNG per resolution.
const sizes = [16, 32, 48];
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
const frames = [];
let offset = header.length;
for (const [i, size] of sizes.entries()) {
  const frame = await render(size);
  const entry = 6 + i * 16;
  header[entry] = header[entry + 1] = size;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(frame.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  frames.push(frame);
  offset += frame.length;
}
await writeFile('public/favicon.ico', Buffer.concat([header, ...frames]));

// iOS requires exact pixel dimensions. Match the first frame of the CSS animation.
for (const [w, h, scale] of screens) {
  const width = w * scale;
  const height = h * scale;
  const input = await render(88 * scale);
  for (const [theme, background] of [['light', '#ffffff'], ['dark', '#191919']]) {
    await sharp({ create: { width, height, channels: 3, background } })
      .composite([{ input, gravity: 'center' }])
      .png({ palette: true, dither: 0 })
      .toFile(`public/launch/${width}x${height}-${theme}.png`);
  }
}
