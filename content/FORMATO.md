# Como escrever uma lição

Cada lição é um arquivo JSON em `content/lessons/n<nível>/<NN>-<assunto>.json`. O app lê esses arquivos e
mostra a lição; não há código por lição. Antes de entrar, toda lição passa pelo conferidor:

```
node tools/check-content.mjs n1          # confere a pasta n1
node tools/check-content.mjs n1/03       # confere um arquivo
```

Ele confere o formato, a legalidade de cada lance e, com o Stockfish, se a resposta pedida é a melhor.
Uma lição só está pronta quando o conferidor mostra `ok` e nenhum `ERRO`. Avisos (`aviso`) devem ser lidos e,
se fizerem sentido, corrigidos.

Modelos prontos e conferidos: `content/lessons/n0/02-torre.json` e `content/lessons/n0/15-mate-com-duas-torres.json`.

## Estrutura

```json
{
  "id": "n1-03-espeto",          // n<nível>-<NN>-<assunto>, igual ao nome do arquivo
  "level": 1,
  "order": 3,                    // lugar no curso, sem repetir no nível; pode ser diferente do NN
  "title": { "pt": "O espeto", "en": "The skewer" },          // até 60 caracteres
  "summary": { "pt": "...", "en": "..." },                    // uma frase, até 200 caracteres
  "minutes": 8,                  // tempo estimado, 2 a 30
  "skill": "tactics",            // rules, tactics, mates, openings, endgames, strategy, calculation, practical
  "steps": [ ... ],              // a aula: 5 a 18 passos, pelo menos 3 em que o aluno faz algo
  "test": [ ... ]                // a prova: 4 a 10 perguntas (só move, line, squares, choice)
}
```

A prova decide se a lição conta como aprendida (80% de acerto de primeira; com 4 ou 5 perguntas, um erro ainda passa) e é
o que o aluno refaz nas revisões. Ela precisa cobrir o que a aula ensinou, com posições diferentes das da aula.
O app sorteia a ordem das perguntas e das opções e, nas revisões, troca até duas por exercícios da aula. Por isso cada
enunciado deve fazer sentido sozinho; o que começa com "A mesma posição" ou "Agora" anda junto com o anterior.

## Textos

- Todo texto existe em português do Brasil (`pt`) e inglês (`en`), com o mesmo conteúdo.
- Lances dentro do texto vão entre colchetes, em notação inglesa: `[Nf3]`, `[exd5]`, `[O-O]`, `[Qxf7#]`.
  O app troca para a notação do idioma (Cf3 em português). Nunca escreva `[Cf3]` nem número de lance dentro dos colchetes.
  Casas e peças fora de lances vão em texto normal: "o peão de e4", "a casa f7".
- Frases curtas e diretas, falando com o aluno ("você"). No máximo 420 caracteres por texto (520 em `explain`).
  Sem travessão longo, sem emoji, sem "parabéns" e sem enrolação. Diga o que olhar no tabuleiro.
- Nível do vocabulário: no nível 0 e 1, toda palavra de xadrez nova é explicada na hora em que aparece.

## Posições (FEN)

- `move`, `line` e `play` exigem FEN completo e legal, com os dois reis (`"6k1/1R6/8/8/8/8/8/R6K w - - 0 1"`).
- `explain`, `squares` e `choice` aceitam também só a parte das peças (`"8/8/8/8/3R4/8/8/8"`), para mostrar uma peça sozinha.
- Prefira posições com poucas peças e sem distração nos níveis 0 e 1; posições de partida real nos níveis 2 a 4.
- O aluno joga sempre o lado que tem a vez no FEN. O tabuleiro aparece do lado dele (mude com `"orientation": "w"` ou `"b"`).

## Tipos de passo

### explain: texto, com ou sem tabuleiro

```json
{ "type": "explain", "fen": "...", "arrows": ["e2e4"], "squares": ["f7"], "text": { "pt": "...", "en": "..." } }
```

`fen`, `arrows` (setas) e `squares` (casas destacadas) são opcionais.

### move: o aluno joga um lance

```json
{
  "type": "move",
  "fen": "6k1/1R6/8/8/8/8/8/R6K w - - 0 1",
  "text": { "pt": "Dê mate em um lance.", "en": "Checkmate in one move." },
  "solutions": ["Ra8#"],
  "verify": "mate",
  "hint": { "pt": "...", "en": "..." },
  "explain": { "pt": "...", "en": "..." },
  "wrong": { "Rb8+": { "pt": "O rei escapa por g7.", "en": "The king escapes via g7." } }
}
```

- `solutions`: os lances aceitos, exatamente como o xadrez os escreve (com `+`, `#`, `x`, `=Q`). Se errar a grafia, o conferidor lista os lances legais.
- `verify` diz o que o conferidor exige do motor:
  - `"best"` (padrão): cada solução precisa ser boa, e nenhum outro lance pode ser tão bom quanto. Se o conferidor
    disser que outro lance é tão bom, inclua-o em `solutions` ou troque a posição.
  - `"mate"`: as soluções precisam ser exatamente os lances que dão o mate mais rápido.
  - `"none"`: só confere a legalidade. Use apenas quando o enunciado manda fazer um lance específico
    ("faça o roque pequeno", "dê xeque com a torre de b3") e não quando pergunta "qual é o melhor lance".
- `depth`: profundidade do motor neste passo, quando a padrão é curta para ver a ideia. Vale também em `line` e `play`.
- `hint` (dica, aparece depois de um erro), `explain` (aparece depois do acerto) e `wrong` (resposta para um erro específico) são opcionais, mas `explain` é recomendado.

### line: o aluno joga uma sequência

```json
{
  "type": "line",
  "fen": "8/6k1/R7/1R6/8/8/8/7K w - - 0 1",
  "text": { "pt": "...", "en": "..." },
  "moves": ["Rb7+", "Kg8", "Ra8#"],
  "verify": "mate"
}
```

- `moves` alterna: lance do aluno, resposta do adversário (jogada sozinha pelo app), lance do aluno... Termina sempre num lance do aluno.
- Só o último lance aceita alternativas: `"Qg7#|Qh7#"`.
- `verify`: `"best"` (padrão) exige que cada lance do aluno seja o melhor e o único tão bom; `"mate"` exige que a linha
  seja o mate mais rápido, com a melhor defesa, e que cada lance do aluno seja o único que mantém esse mate;
  `"none"` só confere a legalidade (use para sequências de abertura: "jogue os três primeiros lances da Italiana").
- Se o conferidor reclamar que a defesa não é a melhor, troque a resposta do adversário pela que ele indica.

### squares: o aluno marca casas

```json
{ "type": "squares", "fen": "...", "text": { ... }, "answer": ["c4", "e4"], "explain": { ... } }
```

Para "onde esta peça pode ir", "qual peça está pendurada" (marque a casa dela), "quais casas o cavalo ataca". O aluno precisa marcar todas as casas de `answer` e só elas.

### choice: múltipla escolha

```json
{ "type": "choice", "fen": "...", "text": { ... }, "options": [{ "pt": "...", "en": "..." }, ...], "answer": 0, "explain": { ... } }
```

2 a 5 opções de até 160 caracteres e de tamanho parecido: se a certa é bem mais longa, dá para acertar sem saber. `answer` é o índice da certa (0 é a primeira). `fen`, `arrows` e `squares` são opcionais.
Varie a posição da resposta certa; não deixe sempre na primeira.

### collect: uma peça sozinha captura peões parados (só nível 0)

```json
{ "type": "collect", "piece": "N", "at": "b1", "targets": ["c3", "e4"], "blocks": ["d2"], "maxMoves": 2, "text": { ... } }
```

`piece`: R, B, Q, N, K ou P (peão branco: anda para cima, captura na diagonal). `blocks` são peças próprias que atrapalham. O conferidor verifica que dá para resolver em `maxMoves`.

### play: o aluno joga contra o motor até cumprir um objetivo

```json
{ "type": "play", "fen": "8/8/8/4k3/8/8/8/RR4K1 w - - 0 1", "goal": "mate", "maxMoves": 12, "text": { ... }, "explain": { ... } }
```

`goal`: `"mate"` (dar mate), `"promote"` (promover um peão sem perdê-lo) ou `"draw"` (segurar o empate por `maxMoves` lances ou até empatar).
Use para técnica: mates elementares, finais teóricos, conversão. O motor joga na força máxima.

### puzzles: problemas do banco, por tema (só em `steps`)

```json
{ "type": "puzzles", "themes": ["fork"], "rating": [600, 1000], "count": 5, "text": { ... } }
```

Sorteia problemas do banco aberto do Lichess. Temas mais usados: `mateIn1`, `mateIn2`, `mateIn3`, `fork`, `pin`, `skewer`,
`discoveredAttack`, `doubleCheck`, `hangingPiece`, `backRankMate`, `smotheredMate`, `deflection`, `attraction`, `interference`,
`intermezzo`, `xRayAttack`, `clearance`, `sacrifice`, `trappedPiece`, `capturingDefender`, `exposedKing`, `kingsideAttack`,
`quietMove`, `zugzwang`, `defensiveMove`, `promotion`, `advancedPawn`, `endgame`, `pawnEndgame`, `rookEndgame`, `bishopEndgame`,
`knightEndgame`, `queenEndgame`, `anastasiaMate`, `arabianMate`, `bodenMate`, `hookMate`, `dovetailMate`, `doubleBishopMate`,
`opening`, `middlegame`, `advantage`, `crushing`, `equality`, `long`, `veryLong`.
A lista completa, com a quantidade por faixa de rating, está em `public/puzzles/index.json`. Faixa de rating por nível:
nível 0: 400 a 800; nível 1: 600 a 1100; nível 2: 1000 a 1500; nível 3: 1400 a 1900; nível 4: 1800 a 2600.

## Receita de uma boa lição

1. Um `explain` curto dizendo o que é a ideia e por que ela ganha partidas.
2. Um exemplo no tabuleiro com setas, e logo um passo em que o aluno faz a jogada.
3. Mais dois a cinco exercícios em ordem de dificuldade, alternando tipos. Cada exercício com `explain` dizendo o porquê.
4. Uma pergunta de `choice` ou `squares` sobre o erro mais comum.
5. Quando fizer sentido, um passo `puzzles` com 4 a 6 problemas do tema, ou um `play` para praticar a técnica.
6. Uma prova de 5 a 8 perguntas, em posições novas.

Não confie na memória para posições: monte, rode o conferidor e corrija até passar. Uma posição que o conferidor
recusa três vezes deve ser trocada por outra mais simples, não remendada.
