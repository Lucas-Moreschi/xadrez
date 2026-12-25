import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n, type Text } from '../i18n';
import { useSettings } from '../storage/settings';
import { clipKey, cuesOf, type Clip, type Scene } from './narration';

type Clips = Record<string, Clip>;

// Que textos têm gravação. O áudio em si fica em public/voz e só é baixado ao tocar.
const files = import.meta.glob<Clips>('/content/voz/*.json', { import: 'default' });
let clips: Promise<Clips> | undefined;
const loadClips = () =>
  (clips ??= Promise.all(Object.values(files).map((load) => load())).then(
    (levels) => Object.assign({}, ...levels) as Clips,
    () => {
      clips = undefined; // sem internet agora: tenta de novo no próximo passo
      return {};
    },
  ));

/** Um tocador só para o app inteiro: o iPhone libera o som por elemento, no primeiro toque da pessoa. */
let player: HTMLAudioElement | undefined;

export const SPEEDS = [1, 1.15, 1.3, 0.9] as const;

/** Espera antes de tocar sozinha: o som do lance e a troca de tela vêm primeiro. */
const BREATH = 500;

export interface Voice {
  playing: boolean;
  toggle: () => void;
  /** o que está para ser lido é a explicação da resposta, que aparece embaixo do tabuleiro */
  answer: boolean;
}

const VoiceContext = createContext<Voice | null>(null);
export const VoiceProvider = VoiceContext.Provider;

/**
 * A voz do texto que está na tela. Null quando não há gravação dele (outra língua, nível ainda não gravado).
 * `scene`: o tabuleiro, para acender as casas citadas; sem ele nada acende (no enunciado de uma pergunta, acender entregaria a resposta).
 */
export function useVoice(text: Text, scene: Scene | null, answer: boolean): { voice: Voice | null; lit: readonly string[] } {
  const { lang } = useI18n();
  const { settings, update } = useSettings();
  const [known, setKnown] = useState<Clips | null>(null);
  const [playing, setPlaying] = useState(false);
  const [lit, setLit] = useState<readonly string[]>([]);
  const pt = lang === 'pt' ? text.pt : null;

  useEffect(() => {
    if (pt === null) return;
    let alive = true;
    loadClips().then((found) => alive && setKnown(found));
    return () => {
      alive = false;
    };
  }, [pt]);

  const key = pt === null ? null : clipKey(pt);
  const clip = key === null ? undefined : known?.[key];
  const src = clip ? `${import.meta.env.BASE_URL}voz/${key}.mp3` : null;
  const cues = useMemo(
    () => (clip && scene && pt !== null ? cuesOf(pt, clip, scene) : []),
    [clip, pt, scene?.fen, scene?.side, scene?.squares], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const speed = useRef(settings.voiceSpeed);
  speed.current = settings.voiceSpeed;

  /** este texto já está carregado no tocador: continuar de onde parou, em vez de recomeçar */
  const loaded = useRef(false);

  const play = useCallback(() => {
    if (!src) return;
    player ??= new Audio();
    if (!loaded.current) {
      player.src = src;
      loaded.current = true;
    }
    player.playbackRate = speed.current;
    setPlaying(true);
    player.play().catch((error: DOMException) => {
      // Trocar de passo no meio do carregamento também rejeita, com AbortError: aí quem manda é o texto novo.
      if (error.name !== 'AbortError') setPlaying(false);
    });
  }, [src]);

  // Outro texto, ou saiu da tela: a voz para.
  useEffect(() => {
    if (!src) return;
    loaded.current = false;
    const timer = settings.voiceAuto && settings.heard ? window.setTimeout(play, BREATH) : undefined;
    return () => {
      window.clearTimeout(timer);
      player?.pause();
      loaded.current = false;
      setPlaying(false);
      setLit([]);
    };
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (player) player.playbackRate = settings.voiceSpeed;
  }, [settings.voiceSpeed]);

  // Enquanto toca, acende o que a frase cita. Pausada, fica aceso o que estava.
  useEffect(() => {
    if (!playing || !player) return;
    const audio = player;
    let shown: readonly string[] | undefined;
    const tick = () => {
      const now = cues.findLast((cue) => cue.at <= audio.currentTime + 0.05)?.squares ?? [];
      if (now !== shown) setLit((shown = now));
    };
    const stop = () => {
      setPlaying(false);
      setLit([]);
    };
    const pause = () => audio.paused && !audio.ended && setPlaying(false); // o sistema também pausa: ligação, fone desconectado
    const timer = window.setInterval(tick, 40);
    audio.addEventListener('ended', stop);
    audio.addEventListener('pause', pause);
    return () => {
      window.clearInterval(timer);
      audio.removeEventListener('ended', stop);
      audio.removeEventListener('pause', pause);
    };
  }, [playing, cues]);

  const toggle = useCallback(() => {
    if (playing) return player?.pause();
    update({ heard: true });
    play();
  }, [playing, play, update]);
  const voice = useMemo(() => (src ? { playing, toggle, answer } : null), [src, playing, toggle, answer]);
  return { voice, lit };
}

function Icon({ playing }: { playing: boolean }) {
  return (
    <svg className="voz__icone" viewBox="0 0 24 24" aria-hidden="true">
      {playing ? (
        <path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" />
      ) : (
        <>
          <path d="M3 9v6h4l5 4.5v-15L7 9z" fill="currentColor" />
          <path d="M15.5 8.5a5 5 0 0 1 0 7M18.3 5.7a9 9 0 0 1 0 12.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** Ouvir ou pausar, tocar sozinho a cada passo e a velocidade. */
export function VoiceBar() {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const voice = useContext(VoiceContext);
  if (!voice) return null;
  const speed = String(settings.voiceSpeed).replace('.', ',');
  return (
    <div className="voz" role="group" aria-label={t('voice.group')}>
      <button type="button" className="btn voz__ouvir" onClick={voice.toggle}>
        <Icon playing={voice.playing} />
        {t(voice.playing ? 'voice.pause' : 'voice.listen')}
      </button>
      <button
        type="button"
        className="btn btn--quiet voz__ritmo"
        aria-label={t('voice.speed', { n: speed })}
        title={t('voice.speed', { n: speed })}
        onClick={() => update({ voiceSpeed: SPEEDS[(SPEEDS.findIndex((n) => n === settings.voiceSpeed) + 1) % SPEEDS.length] })}
      >
        {speed}×
      </button>
      <label className="voz__auto">
        <input
          type="checkbox"
          checked={settings.voiceAuto}
          onChange={(event) => {
            update({ voiceAuto: event.target.checked });
            if (event.target.checked && !voice.playing) voice.toggle();
          }}
        />
        {t('voice.auto')}
      </label>
    </div>
  );
}

/** O mesmo botão, pequeno, dentro da barra embaixo do tabuleiro: é lá que o texto está no celular e depois da resposta. */
export function VoiceButton() {
  const { t } = useI18n();
  const voice = useContext(VoiceContext);
  if (!voice) return null;
  const label = t(voice.playing ? 'voice.pause' : 'voice.listen');
  return (
    <button type="button" className={`btn btn--quiet voz__mini${voice.answer ? ' voz__mini--resposta' : ''}`} onClick={voice.toggle} aria-label={label} title={label}>
      <Icon playing={voice.playing} />
    </button>
  );
}
