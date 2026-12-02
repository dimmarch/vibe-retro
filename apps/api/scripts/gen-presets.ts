import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { FACES, SIZE, toRgba } from './faces';

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'presets');
const OUT_SIZE = 256;

fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) if (f.endsWith('.png')) fs.unlinkSync(path.join(outDir, f));

for (const face of FACES) {
  const png = await sharp(toRgba(face), { raw: { width: SIZE, height: SIZE, channels: 4 } })
    .resize(OUT_SIZE, OUT_SIZE, { kernel: 'nearest' })
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(outDir, `${face.id}.png`), png);
}
console.log(`wrote ${FACES.length} presets to ${outDir}`);
