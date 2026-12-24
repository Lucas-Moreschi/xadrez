import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const LESSONS = 'content/lessons';
/** Partes pesadas (4 MB ou mais no aparelho): fora da instalação, guardadas depois, sem disputar a internet com a primeira tela. */
const HEAVY = ['engine', 'puzzles', 'bots'];

/**
 * Duas listas montadas a partir das pastas do projeto:
 * virtual:lessons é o índice do curso, só com o que as listas mostram (o texto de cada lição fica no arquivo dela, baixado ao abrir);
 * virtual:heavy são os endereços das partes pesadas, para guardar com calma.
 */
function folderLists(): Plugin {
  const id = '\0virtual:lessons';
  const heavy = '\0virtual:heavy';
  return {
    name: 'listas-das-pastas',
    resolveId: (source) => (source === 'virtual:lessons' ? id : source === 'virtual:heavy' ? heavy : undefined),
    load(asked) {
      if (asked === heavy) {
        const files = HEAVY.flatMap((dir) => readdirSync(`public/${dir}`).filter((file) => /\.(js|wasm|json)$/.test(file)).map((file) => `${dir}/${file}`));
        return `export default ${JSON.stringify(files)}`;
      }
      if (asked !== id) return;
      const lessons = readdirSync(LESSONS, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.json'))
        .map((file) => {
          const { steps, test, ...info } = JSON.parse(readFileSync(`${LESSONS}/${file}`, 'utf8'));
          return { ...info, stepCount: steps.length, testCount: test.length };
        })
        .sort((a, b) => a.level - b.level || a.order - b.order);
      return `export default ${JSON.stringify(lessons)}`;
    },
    // Em desenvolvimento, mexer numa lição refaz o índice.
    handleHotUpdate({ file, server }) {
      const index = file.includes(LESSONS) && server.moduleGraph.getModuleById(id);
      if (index) server.moduleGraph.invalidateModule(index);
    },
  };
}

// base relativa: o site funciona em qualquer pasta de qualquer hospedagem estática.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    folderLists(),
    VitePWA({
      // A versão nova espera a pessoa aceitar (src/update.ts): trocar sozinha recarregava a página no meio de uma partida.
      registerType: 'prompt',
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Xadrez',
        short_name: 'Xadrez',
        description: 'Aprender, treinar, jogar e analisar xadrez.',
        lang: 'pt-BR',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        background_color: '#133d30',
        theme_color: '#133d30',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Na instalação entram as telas e todas as lições. O resto (HEAVY) é guardado no primeiro uso ou por src/update.ts.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json}'],
        globIgnores: [...HEAVY.map((dir) => `${dir}/**`), 'troca.js'],
        navigateFallbackDenylist: [/^\/api\//],
        clientsClaim: true,
        importScripts: ['troca.js'],
        runtimeCaching: [
          // o nome do arquivo do motor traz a versão: guardado uma vez, não muda
          { urlPattern: /\/engine\//, handler: 'CacheFirst', options: { cacheName: 'motor' } },
          { urlPattern: /\/(puzzles|bots)\/[^/]+\.json$/, handler: 'StaleWhileRevalidate', options: { cacheName: 'treinos' } },
        ],
      },
    }),
  ],
  // Em desenvolvimento, /api vai para o servidor pequeno (npm run server).
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8787' } },
  preview: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  // .claude guarda cópias de trabalho do projeto: os testes delas não são destes.
  test: { environment: 'node', exclude: ['**/node_modules/**', '**/dist/**', '**/.claude/**'] },
});
