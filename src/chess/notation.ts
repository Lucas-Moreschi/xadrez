export type Lang = 'pt' | 'en';

// Em português as peças são Rei, Dama, Torre, Bispo e Cavalo.
const PT: Record<string, string> = { K: 'R', Q: 'D', R: 'T', B: 'B', N: 'C' };

/**
 * Converte um lance em notação algébrica (SAN, em inglês) para o idioma do usuário.
 * Em SAN as únicas maiúsculas são as letras das peças e o "O" do roque,
 * então trocar letra por letra numa passada só é seguro.
 */
export function localizeSan(san: string, lang: Lang): string {
  if (lang === 'en') return san;
  return san.replace(/[KQRBN]/g, (c) => PT[c]);
}

/** Tira o que quase ninguém digita (captura, xeque, igual) e aceita roque com zero. */
const plain = (text: string) => text.replace(/[\s+#x:=!?]/g, '').replace(/0/g, 'O').replace(/-/g, '');

/**
 * O lance que a pessoa quis dizer, entre os legais: no idioma dela ("Cf3"), em inglês ("Nf3") ou por casas ("g1f3").
 * Maiúsculas só são exigidas quando mudam o sentido ("Bc4" é bispo, "bc4" é peão). Null se nenhum lance casa com o texto.
 */
export function matchTyped<M extends { san: string; from: string; to: string; promotion?: string }>(text: string, moves: readonly M[], lang: Lang): M | null {
  const typed = plain(text);
  if (typed === '') return null;
  const spellings = (move: M) => [plain(localizeSan(move.san, lang)), move.from + move.to + (move.promotion ?? '')];
  const english = (move: M) => [plain(move.san)];
  const loose = typed.toLowerCase();
  // Do mais fiel ao mais tolerante; em cada passo só vale se não houver dúvida.
  const attempts = [
    moves.filter((move) => spellings(move).includes(typed)),
    moves.filter((move) => spellings(move).some((item) => item.toLowerCase() === loose)),
    moves.filter((move) => english(move).includes(typed)),
  ];
  const found = attempts.find((list) => list.length > 0);
  return found?.length === 1 ? found[0] : null;
}
