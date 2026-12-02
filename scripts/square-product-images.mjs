#!/usr/bin/env node
/**
 * One-time, NON-DESTRUCTIVE square-image pass for existing product pictures.
 *
 * It never edits or deletes an original. For every input it writes two new
 * files next to the output folder:
 *
 *   <name>-square.webp       1024x1024, quality 85
 *   <name>-square-512.webp    512x512,  quality 85
 *
 * Usage:
 *   npm i -D sharp
 *   node scripts/square-product-images.mjs ./path/to/images
 *   node scripts/square-product-images.mjs ./images --out ./images-square
 *
 * Then upload the new files (R2 or the `product-images` bucket) and point the
 * rows at them, keeping the old objects:
 *
 *   update products
 *      set images = array_prepend('<public-url>/<name>-square.webp', images),
 *          thumbnail = '<public-url>/<name>-square-512.webp'
 *    where thumbnail like '%/<name>.%';
 *
 * The crop is the same automatic guess the UI uses: trim uniform borders,
 * centre the subject, pad to a square with the picture's sampled background.
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

let sharp;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  console.error('sharp is required for this script. Install it with:  npm i -D sharp');
  process.exit(1);
}

const args = process.argv.slice(2);
const inputDir = args.find((a) => !a.startsWith('--')) || '.';
const outFlag = args.indexOf('--out');
const outDir = outFlag >= 0 ? args[outFlag + 1] : path.join(inputDir, 'square');

const EXT = /\.(jpe?g|png|webp|avif|tiff?)$/i;

/** Dominant edge colour, used to pad a Fit crop. */
async function edgeColour(input) {
  const { data, info } = await sharp(input)
    .resize(64, 64, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const px = (x, y) => {
    const i = (y * width + x) * channels;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const corners = [px(0, 0), px(width - 1, 0), px(0, height - 1), px(width - 1, height - 1)];
  const sum = corners.reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2], a[3] + c[3]], [0, 0, 0, 0]);
  const n = corners.length;
  return {
    r: Math.round(sum[0] / n),
    g: Math.round(sum[1] / n),
    b: Math.round(sum[2] / n),
    a: Math.round(sum[3] / n)
  };
}

const files = (await readdir(inputDir)).filter((f) => EXT.test(f));
if (!files.length) {
  console.log(`No images found in ${inputDir}`);
  process.exit(0);
}
await mkdir(outDir, { recursive: true });

for (const file of files) {
  const input = path.join(inputDir, file);
  const base = path.parse(file).name;
  try {
    const bg = await edgeColour(input);
    const pipeline = sharp(input).rotate();
    const meta = await pipeline.metadata();

    // Trim uniform borders when the picture actually has them; never throw
    // away detail if trim finds nothing.
    let source = sharp(input).rotate();
    try {
      const trimmed = await sharp(input).rotate().trim({ threshold: 12 }).toBuffer({ resolveWithObject: true });
      const area = trimmed.info.width * trimmed.info.height;
      const total = (meta.width || 1) * (meta.height || 1);
      if (area > total * 0.05 && area < total * 0.995) source = sharp(trimmed.data);
    } catch { /* keep the untrimmed pipeline */ }

    const master = await source
      .resize(1024, 1024, {
        fit: 'contain',
        background: bg.a < 24 ? { r: 0, g: 0, b: 0, alpha: 0 } : bg
      })
      .webp({ quality: 85 })
      .toBuffer();

    const thumb = await sharp(master).resize(512, 512).webp({ quality: 85 }).toBuffer();

    await writeFile(path.join(outDir, `${base}-square.webp`), master);
    await writeFile(path.join(outDir, `${base}-square-512.webp`), thumb);
    console.log(`✓ ${file}`);
  } catch (err) {
    console.error(`✗ ${file}: ${err.message}`);
  }
}

console.log(`\nWrote square versions to ${outDir}. Originals untouched.`);
