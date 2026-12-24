// Gera os ícones do app a partir de um SVG.
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(out, { recursive: true });

// Quatro casas de tabuleiro; a casa amarela é "o lance que acabou de acontecer".
const mark = (pad) => {
  const s = (512 - pad * 2) / 2;
  const g = 0;
  const r = 0;
  return `
  <rect x="${pad}" y="${pad}" width="${s - g}" height="${s - g}" rx="${r}" fill="#E4C38E"/>
  <rect x="${pad + s + g}" y="${pad}" width="${s - g}" height="${s - g}" rx="${r}" fill="#96643A"/>
  <rect x="${pad}" y="${pad + s + g}" width="${s - g}" height="${s - g}" rx="${r}" fill="#96643A"/>
  <rect x="${pad + s + g}" y="${pad + s + g}" width="${s - g}" height="${s - g}" rx="${r}" fill="#F4CF4A"/>`;
};
const svg = (pad, radius) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${radius}" fill="#133D30"/>${mark(pad)}
</svg>`;

writeFileSync(join(out, 'icon.svg'), svg(96, 112));
await sharp(Buffer.from(svg(96, 112))).resize(192, 192).png().toFile(join(out, 'icon-192.png'));
await sharp(Buffer.from(svg(96, 112))).resize(512, 512).png().toFile(join(out, 'icon-512.png'));
await sharp(Buffer.from(svg(136, 0))).resize(512, 512).png().toFile(join(out, 'maskable-512.png'));
await sharp(Buffer.from(svg(110, 0))).resize(180, 180).png().toFile(join(out, 'apple-touch-icon.png'));
console.log('ícones gerados em', out);
