// Livros de abertura dos bots: os lances que humanos de cada faixa de rating jogam de verdade nos primeiros lances.
// Lê tools/data/human-books.json e grava um arquivo por faixa em public/bots.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const books = JSON.parse(readFileSync(new URL('./data/human-books.json', import.meta.url), 'utf8'));
mkdirSync(new URL('../public/bots/', import.meta.url), { recursive: true });
for (const [band, book] of Object.entries(books)) {
  const slim = {};
  for (const [line, options] of Object.entries(book)) {
    const total = Object.values(options).reduce((sum, n) => sum + n, 0);
    if (total >= 5) slim[line] = options;
  }
  writeFileSync(new URL(`../public/bots/book-${band}.json`, import.meta.url), JSON.stringify(slim));
  console.log(band, Object.keys(slim).length, 'posições');
}
