// Antes de publicar o site: o código dele precisa estar no GitHub, que é para onde o link de Ajustes aponta.
// A GPL do Stockfish e do chessground pede que quem recebe o app possa baixar o código correspondente.
import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (git('status', '--porcelain')) stop('Há mudanças sem commit. Faça o commit e envie ao GitHub antes de publicar.');
if (git('rev-parse', 'HEAD') !== git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0]) {
  stop('O último commit ainda não está no GitHub. Rode git push antes de publicar.');
}
