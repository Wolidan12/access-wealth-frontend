#!/usr/bin/env node
/**
 * Generates the Access Wealth Android/PWA app icons from the brand logo.
 *
 * Usage:
 *   npm install --no-save sharp
 *   node scripts/generate-app-icons.mjs
 *
 * Outputs (public/icons/):
 *   icon-192.png / icon-512.png            standard launcher icons (purpose "any")
 *   icon-maskable-192.png / -512.png       Android adaptive icons (safe-zone padded)
 *   apple-touch-icon.png                   180x180 iOS home-screen icon
 *
 * The monogram is extracted by cropping the artwork above the wordmark text and
 * trimming the deep-navy background, then composited onto a square brand canvas.
 */
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const LOGO = path.join(PUBLIC_DIR, 'access-wealth-logo.png');
const OUT_DIR = path.join(PUBLIC_DIR, 'icons');

// Deep-navy brand canvas, matching manifest background_color + logo backdrop.
const CANVAS_COLOR = '#0a1425';

async function extractMonogram() {
    // The wordmark text starts at roughly 58% of the logo height; crop above it
    // so only the "AW" mark remains, then find the artwork's bounding box by
    // scanning raw pixels against the deep-navy background color.
    const meta = await sharp(LOGO).metadata();
    const regionHeight = Math.round(meta.height * 0.56);
    const { data, info } = await sharp(LOGO)
        .extract({ left: 0, top: 0, width: meta.width, height: regionHeight })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    // Background is the navy in the top-left corner (#0b1e38).
    const bg = { r: 11, g: 30, b: 56 };
    const tolerance = 42;
    let minX = info.width, minY = info.height, maxX = -1, maxY = -1;
    for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
            const i = (y * info.width + x) * info.channels;
            const dr = Math.abs(data[i] - bg.r);
            const dg = Math.abs(data[i + 1] - bg.g);
            const db = Math.abs(data[i + 2] - bg.b);
            if (dr > tolerance || dg > tolerance || db > tolerance) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < 0) throw new Error('Could not locate monogram artwork in logo');

    // Small margin so glow effects are not clipped.
    const pad = 8;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(info.width - 1, maxX + pad); maxY = Math.min(info.height - 1, maxY + pad);
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;

    // Alpha-key the backdrop out: per-pixel transparency derived from color
    // distance to the navy background, so the artwork blends onto the icon
    // canvas without a visible rectangle seam (soft glow fades smoothly).
    const crop = await sharp(LOGO)
        .extract({ left: minX, top: minY, width: w, height: h })
        .removeAlpha()
        .raw()
        .toBuffer();
    const rgba = Buffer.alloc(w * h * 4);
    for (let i = 0, j = 0; i < crop.length; i += 3, j += 4) {
        const dist = Math.max(
            Math.abs(crop[i] - bg.r),
            Math.abs(crop[i + 1] - bg.g),
            Math.abs(crop[i + 2] - bg.b)
        );
        // dist <= 8 -> fully transparent backdrop; its haze fades in softly.
        rgba[j] = crop[i]; rgba[j + 1] = crop[i + 1]; rgba[j + 2] = crop[i + 2];
        rgba[j + 3] = Math.max(0, Math.min(255, (dist - 8) * 3));
    }
    return sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

async function composeIcon(size, monogramRatio, outFile) {
    const monogram = await extractMonogram();
    const targetWidth = Math.round(size * monogramRatio);
    const resized = await sharp(monogram)
        .resize({ width: targetWidth, fit: 'inside' })
        .toBuffer();
    const resizedMeta = await sharp(resized).metadata();
    const left = Math.round((size - resizedMeta.width) / 2);
    // Optical centering: nudge the mark a touch above mathematical center.
    const top = Math.round((size - resizedMeta.height) / 2) - Math.round(size * 0.015);

    await sharp({
        create: { width: size, height: size, channels: 3, background: CANVAS_COLOR }
    })
        .composite([{ input: resized, left: Math.max(0, left), top: Math.max(0, top) }])
        .png({ compressionLevel: 9 })
        .toFile(outFile);
    console.log(`✓ ${path.basename(outFile)} (${size}x${size}, mark ${Math.round(monogramRatio * 100)}%)`);
}

async function main() {
    await mkdir(OUT_DIR, { recursive: true });

    // Standard icons: monogram large but inset so launcher masks don't clip it.
    await composeIcon(192, 0.72, path.join(OUT_DIR, 'icon-192.png'));
    await composeIcon(512, 0.72, path.join(OUT_DIR, 'icon-512.png'));

    // Maskable icons: Android adaptive-icon safe zone keeps artwork within the
    // central ~66% diameter, so pad the mark down to ~52% of the canvas.
    await composeIcon(192, 0.52, path.join(OUT_DIR, 'icon-maskable-192.png'));
    await composeIcon(512, 0.52, path.join(OUT_DIR, 'icon-maskable-512.png'));

    // iOS home-screen icon (apple-touch-icon must not use alpha).
    await composeIcon(180, 0.70, path.join(OUT_DIR, 'apple-touch-icon.png'));
}

main().catch((err) => {
    console.error('Icon generation failed:', err);
    process.exit(1);
});
