#!/usr/bin/env node
/**
 * Generates Google Play Store graphics from the brand logo.
 *
 * Usage:
 *   npm install --no-save sharp
 *   node scripts/generate-store-graphics.mjs
 *
 * Output (store/images/):
 *   feature-graphic.png   1024x500 Play feature graphic — AW monogram,
 *                         "ACCESS WEALTH" wordmark and tagline on brand navy
 *
 * The 512x512 Play app icon is public/icons/icon-512.png
 * (see generate-app-icons.mjs). Phone screenshots are captured from the
 * running app — see docs/PLAY-STORE-LISTING.md.
 */
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOGO = path.join(ROOT, 'public', 'access-wealth-logo.png');
const OUT_DIR = path.join(ROOT, 'store', 'images');

// Same navy as the logo backdrop so the alpha-keyed lockup blends perfectly.
const BG = { r: 11, g: 30, b: 56 }; // #0b1e38

async function alphaKeyed(buffer, width, height, tolerance = 42) {
    const { data, info } = await sharp(buffer)
        .removeAlpha().raw()
        .toBuffer({ resolveWithObject: true });
    let minX = info.width, minY = info.height, maxX = -1, maxY = -1;
    const differs = [];
    for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
            const i = (y * info.width + x) * info.channels;
            const dist = Math.max(
                Math.abs(data[i] - BG.r),
                Math.abs(data[i + 1] - BG.g),
                Math.abs(data[i + 2] - BG.b)
            );
            if (dist > tolerance) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
            differs.push(dist);
        }
    }
    if (maxX < 0) throw new Error('no artwork found');
    const w = maxX - minX + 1, h = maxY - minY + 1;
    const rgba = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const si = ((y + minY) * info.width + (x + minX));
            const i = si * info.channels, j = (y * w + x) * 4;
            rgba[j] = data[i]; rgba[j + 1] = data[i + 1]; rgba[j + 2] = data[i + 2];
            rgba[j + 3] = Math.max(0, Math.min(255, (differs[si] - 8) * 3));
        }
    }
    return sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

async function main() {
    await mkdir(OUT_DIR, { recursive: true });
    const lockup = await alphaKeyed(LOGO); // monogram + wordmark + tagline
    const meta = await sharp(lockup).metadata();

    // Fit the lockup to ~80% width of the 1024x500 canvas, height-capped.
    const maxW = Math.round(1024 * 0.8), maxH = Math.round(500 * 0.86);
    const scale = Math.min(maxW / meta.width, maxH / meta.height);
    const w = Math.round(meta.width * scale), h = Math.round(meta.height * scale);
    const resized = await sharp(lockup).resize(w, h).toBuffer();

    await sharp({ create: { width: 1024, height: 500, channels: 3, background: '#0b1e38' } })
        .composite([{ input: resized, left: Math.round((1024 - w) / 2), top: Math.round((500 - h) / 2) }])
        .png({ compressionLevel: 9 })
        .toFile(path.join(OUT_DIR, 'feature-graphic.png'));
    console.log('✓ store/images/feature-graphic.png (1024x500)');
}

main().catch((err) => { console.error('Store graphic generation failed:', err); process.exit(1); });
