# Xadrez

Plataforma para aprender, treinar, jogar e analisar xadrez, do primeiro lance até perto de 2000 de rating. Em português e inglês.

No ar em https://supersitemonstro.com.br

## Rodar

Precisa do Node 24 ou mais novo.

```
npm install
npm run dev
```

Abre em http://localhost:5173.

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm test` | Testes automáticos (regras, relógio, notação, PGN, bot) |
| `npm run build` | Gera a versão final em `dist/`, pronta para qualquer hospedagem estática |
| `npm run preview` | Serve a versão de `dist/` para conferir antes de publicar |
| `npm run engine` | Copia o Stockfish do pacote npm para `public/engine` (depois de atualizar o pacote) |
| `npm run icons` | Gera de novo os ícones do app |
| `npm run server` | Servidor do app (treinador, contas, sincronização, ranking). Serve também o que está em `dist/`, em http://localhost:8787 |
| `npm run content:check` | Confere as lições com o motor. Aceita um filtro: `npm run content:check n2/15` |

## Servidor, treinador e contas

O app funciona sem servidor. Ele só é necessário para o treinador com IA, as contas, a sincronização e o ranking.

```
npm run build
npm run server
```

A credencial da API do Claude fica só no servidor, nunca no navegador:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

O treinador usa o Claude Opus 5.6, que exige retenção de dados por 30 dias na conta da API.

As opções podem ir num arquivo `.env` na raiz (já ignorado pelo git):

| Variável | Padrão | Para quê |
|---|---|---|
| `ANTHROPIC_API_KEY` | | Chave da API, quando não se usa o `ant auth login` |
| `INVITE_CODE` | vazio | Com ele o servidor aceita conexões de fora, e criar conta exige o código. Sem ele, só atende esta máquina |
| `COACH_DAILY_LIMIT` | 40 | Pedidos ao treinador por pessoa por dia |
| `COACH_MONTHLY_USD` | 60 | Teto de gasto do treinador por mês, em dólares. Cada pedido reserva o custo máximo antes de começar, então ele para um pouco antes do teto |
| `COACH_MOCK` | | `1` usa respostas de teste, sem gastar API |
| `PORT`, `HOST`, `DATA_DIR` | 8787, automático, `server/data` | Porta, endereço e pasta do banco de dados |
| `ALLOW_ORIGIN` | vazio | Endereço do app, se ele ficar hospedado separado do servidor |

`node tools/check-server.mjs <endereço local> <convite>` confere todas as rotas, neste servidor ou no da Cloudflare. Rode com `COACH_MOCK=1` e um banco novo: ele cria contas, e a trava de tentativas soma as rodadas.

### Contas

- **Senha:** é derivada no navegador antes de sair; o servidor nunca vê a original.
- **Código de recuperação:** aparece uma vez, ao criar a conta. Quem já tinha conta cria o seu em Conta e amigos. Sem senha e sem código não há como recuperar o acesso.
- **Sessão:** vale 90 dias depois do último uso. Trocar a senha encerra as dos outros aparelhos.
- **Sincronização:** o servidor recusa mudança feita em cima de uma versão que o aparelho ainda não viu; o aparelho junta as duas (`src/storage/merge.ts`) e manda de novo.
- **Ranking:** os números vêm de cada aparelho. O servidor confere o formato e as faixas, mas não impede trapaça.

### Na Cloudflare

O servidor é um só, `server/worker.mjs`, para Cloudflare Workers com banco D1; `server/index.mjs` roda o mesmo código em Node, com SQLite. A configuração está em `wrangler.jsonc`.

1. `npx wrangler login` abre o navegador para entrar na conta.
2. `npx wrangler d1 create xadrez` cria o banco. Em `wrangler.jsonc`, troque o `database_id` e o endereço em `routes` pelos seus.
3. `npm run publicar` confere se o último commit está no GitHub, testa, compila, prepara o banco e publica.
4. `npx wrangler secret put INVITE_CODE` e `npx wrangler secret put ANTHROPIC_API_KEY` guardam o convite e a chave da API. Sem o convite ninguém consegue criar conta; sem a chave só o treinador fica desligado.

`npm run worker` roda essa versão nesta máquina.

Mudanças no banco vão em `server/migrations` e só acrescentam: `npm run publicar` aplica a migração antes de trocar o servidor, e o anterior precisa continuar funcionando nesse intervalo.

No painel da Cloudflare, ligue "Always Use HTTPS". Use um convite longo e aleatório, e ponha um limite de gasto também na conta da Anthropic.

`public/_headers` traz a política de segurança do site (CSP). Um serviço externo novo precisa entrar em `connect-src`, senão o navegador bloqueia o pedido.

### Em outro lugar

Para amigos usarem de fora, o servidor em Node precisa estar atrás de HTTPS: sem isso a sessão trafega aberta e o celular não instala o app. Atrás de um proxy todos chegam com o mesmo endereço, e a trava de tentativas por rede vale para o grupo inteiro.

## Serviços externos

Além de importar partidas, o app consulta o Lichess em dois pontos, sempre sem conta e enviando só a posição do tabuleiro: o explorador de mestres (`explorer.lichess.org`) e a tabela de finais (`tablebase.lichess.ovh`). Sem conexão, os dois avisam na tela e o resto continua funcionando.

`node tools/check-endgames.mjs` e `node tools/check-positions.mjs` conferem com o Stockfish os finais e as posições de treino.

## Força dos bots

O bot enxerga poucos lances à frente e sorteia entre os lances que parecem bons, com uma folga que diminui conforme o rating sobe. Os números vêm destas etapas, cada uma um programa em `tools/`. As medições intermediárias vão para `tools/data`, que não faz parte do repositório: comece pela primeira etapa.

1. `human-stats.mjs`: mede quanto pessoas reais de cada faixa erram.
2. `fit-bots.mjs` e `fit-bots-solve.mjs`: ajustam o bot para errar igual (`src/bots/fit.json`).
3. `bot-arena.mjs 700 900 60`: põe dois bots para jogar 60 partidas.
4. `fit-ladder.mjs`: transforma os resultados na escala de força (`src/bots/scale.json`).
5. `bot-arena.mjs 550 700 60 --escada`: confere a distância entre dois bots como estão no app.
6. No uso, as partidas com relógio de quem informou o usuário do Chess.com corrigem o rating mostrado, em separado para bullet, blitz e rápidas. Até haver 10 partidas no ritmo, bullet e rápidas mostram o número do blitz.

## Onde fica cada coisa

| Pasta | Conteúdo |
|---|---|
| `src/chess` | Regras, notação por idioma, relógio, PGN. Código puro, sem tela |
| `src/engine` | Conversa com o Stockfish |
| `src/bots` | Personagens, cérebro, livro de aberturas e calibração dos bots |
| `src/analysis` | Revisão de partidas e fila de análise |
| `src/coach` | Pedidos ao treinador com IA |
| `src/learn` | Motor das lições e da revisão espaçada |
| `src/train` | Problemas, finais, posições para jogar, tabela de finais, repertórios e partidas clássicas |
| `src/progress` | Plano do dia e da semana, relatório, gestão de tempo, conselhos e conquistas |
| `src/explore` | Explorador de aberturas: mestres, jogadores do nível e suas partidas |
| `src/account` | Conta, sincronização e ratings do Chess.com |
| `content/lessons` | As lições, um arquivo por lição |
| `content/voz` | Quando começa cada frase da narração, um arquivo por nível |
| `server` | Servidor pequeno, sem dependências além do SDK da Anthropic |
| `tools` | Programas que geram e conferem conteúdo e bots |
| `src/play` | Estado de uma partida contra o bot e abertura combinada |
| `src/components` | Tabuleiro, planilha de lances, relógio, promoção, navegação |
| `src/pages` | Telas |
| `src/i18n` | Textos em português e inglês |
| `src/storage` | Ajustes, partidas e progresso, guardados no próprio aparelho |
| `public/engine` | Stockfish em WebAssembly |
| `public/voz` | Áudios da narração em português, um por texto. Se o texto da lição muda, o áudio antigo deixa de tocar |

## Licenças

O projeto é distribuído sob a GPL-3.0 ou mais nova ([LICENSE](LICENSE)), porque usa:

- [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0), pacote `stockfish` do npm, copiado sem mudanças para `public/engine`.
- [chessground](https://github.com/lichess-org/chessground) (GPL-3.0 ou mais nova), o tabuleiro do Lichess.

As versões exatas estão em `package-lock.json`. Quem recebe o app precisa poder ver o código: o link fica em Ajustes. Se publicar a sua versão, aponte-o para o seu repositório.

Também usa:

- Problemas e estatísticas de partidas do [banco aberto do Lichess](https://database.lichess.org) (CC0).
- Fontes [Figtree](https://github.com/erikdkennedy/figtree), [Zilla Slab](https://github.com/mozilla/zilla-slab) e [Kalam](https://github.com/itfoundry/kalam), sob a [SIL Open Font License 1.1](https://openfontlicense.org).
- A narração das lições foi gerada com o [Chatterbox](https://github.com/resemble-ai/chatterbox) (MIT). A voz não é de uma pessoa.

## Commits

Seguem o [Conventional Commits](https://www.conventionalcommits.org/pt-br/): `feat:`, `fix:`, `docs:`, `refactor:`, `chore:`.
