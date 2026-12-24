// Copia o Stockfish (versão leve, uma thread) do pacote npm para public/engine.
// Essa versão roda em qualquer hospedagem estática, sem cabeçalhos especiais.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules', 'stockfish', 'bin');
const to = join(root, 'public', 'engine');
mkdirSync(to, { recursive: true });
for (const file of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  copyFileSync(join(from, file), join(to, file));
  console.log('copiado', file);
}
copyFileSync(join(root, 'node_modules', 'stockfish', 'Copying.txt'), join(to, 'LICENSE-stockfish.txt'));
