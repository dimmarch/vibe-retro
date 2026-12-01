import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAvatar } from '@dicebear/core';
import { bigSmile, bottts, funEmoji, thumbs } from '@dicebear/collection';
import sharp from 'sharp';

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'presets');
const SIZE = 256;
const PER_STYLE = 5;

const styles = [
  ['fun-emoji', funEmoji],
  ['bottts', bottts],
  ['thumbs', thumbs],
  ['big-smile', bigSmile],
] as const;

fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) if (f.endsWith('.png')) fs.unlinkSync(path.join(outDir, f));

for (const [name, style] of styles) {
  for (let i = 1; i <= PER_STYLE; i++) {
    const svg = createAvatar(style as never, { seed: `campfire-${name}-${i}`, size: SIZE }).toString();
    const png = await sharp(Buffer.from(svg)).resize(SIZE, SIZE).png().toBuffer();
    fs.writeFileSync(path.join(outDir, `${name}-${i}.png`), png);
  }
}
console.log(`wrote ${styles.length * PER_STYLE} presets to ${outDir}`);
