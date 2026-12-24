import { useState } from 'react';
import type { Chess } from 'chess.js';
import { matchTyped } from '../chess/notation';
import { useI18n } from '../i18n';

interface Props {
  chess: Chess;
  userTurn: boolean;
  peeking: boolean;
  peeks: number;
  onMove: (from: string, to: string, promotion?: string) => void;
  onPeek: () => void;
}

/** Xadrez às cegas: o último lance em destaque, um campo para escrever o seu e o botão de espiar. */
export function BlindPanel({ chess, userTurn, peeking, peeks, onMove, onPeek }: Props) {
  const { t, san, lang, count } = useI18n();
  const [text, setText] = useState('');
  const [error, setError] = useState(false);
  const last = chess.history().at(-1);

  return (
    <div className="blind">
      <p className="blind__last" role="status">
        {last ? san(last) : t('blind.start')}
      </p>
      <p className="field__note">{t(!userTurn ? 'blind.botTurn' : chess.inCheck() ? 'blind.yourTurnCheck' : 'blind.yourTurn')}</p>
      <form
        className="blind__form"
        onSubmit={(event) => {
          event.preventDefault();
          const move = matchTyped(text, chess.moves({ verbose: true }), lang);
          setError(!move);
          if (!move) return;
          setText('');
          onMove(move.from, move.to, move.promotion);
        }}
      >
        <label htmlFor="blind-move" className="visually-hidden">
          {t('blind.move')}
        </label>
        <input
          id="blind-move"
          className="input"
          value={text}
          placeholder={t('blind.placeholder')}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error}
          onChange={(event) => (setText(event.target.value), setError(false))}
        />
        <button type="submit" className="btn btn--primary" disabled={!userTurn || text.trim() === ''}>
          {t('blind.play')}
        </button>
      </form>
      {error && (
        <p className="notice notice--error" role="alert">
          {t('blind.invalid')}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={onPeek} disabled={peeking}>
          {t('blind.peek')}
        </button>
        {peeks > 0 && <span className="field__note">{count('blind.peeks', peeks)}</span>}
      </div>
    </div>
  );
}
