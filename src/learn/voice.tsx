import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n, type Text } from '../i18n';
import { useSettings } from '../storage/settings';
import { clipKey, cuesOf, type Clip, type Scene } from './narration';
import { GESTURES, narrator, wake } from './player';

type Clips = Record<string, Clip>;

// Que textos têm gravação. O áudio em si fica em public/voz e só é baixado ao tocar.
const files = import.meta.glob<Clips>('/content/voz/*.json', { import: 'default' });
let clips: Promise<Clips> | undefined;
/** já carregados: o passo seguinte nasce sabendo se tem gravação */
let ready: Clips | null = null;
const loadClips = () =>
  (clips ??= Promise.all(Object.values(files).map((load) => load())).then(
    (levels) => (ready = Object.assign({}, ...levels) as Clips),
    () => {
      clips = undefined; // sem internet agora: tenta de novo no próximo passo
      return {};
    },
  ));

/** Espera antes de tocar sozinha: o som do lance e a troca de tela vêm primeiro. */
const BREATH = 500;

/**
 * Lê em voz alta o texto que está na tela e devolve as casas que a voz está citando, o movimento da boca enquanto toca e se este texto tem gravação (outra língua ou nível ainda não gravado: não tem).
 * `scene`: o tabuleiro, para acender as casas citadas; sem ele nada acende (no enunciado de uma pergunta, acender entregaria a resposta).
 */
export function useVoice(text: Text, scene: Scene | null): { lit: readonly string[]; mouth: string | null; recorded: boolean } {
  const { lang } = useI18n();
  const { settings } = useSettings();
  const [known, setKnown] = useState(ready);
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
  const src = clip && settings.voice ? `${import.meta.env.BASE_URL}voz/${key}.mp3` : null;
  const cues = useMemo(
    () => (clip && scene && pt !== null ? cuesOf(pt, clip, scene) : []),
    [clip, pt, scene?.fen, scene?.side, scene?.squares], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const speed = useRef(settings.voiceSpeed);
  speed.current = settings.voiceSpeed;

  // Outro texto toca sozinho. Saiu da tela, ou desligou a voz: para.
  useEffect(() => {
    if (!src) return;
    const audio = narrator();
    let alive = true;
    const forget = () => GESTURES.forEach((name) => window.removeEventListener(name, play, true));
    function play() {
      forget();
      if (!audio.src.endsWith(src!)) audio.src = src!;
      audio.playbackRate = speed.current;
      audio.play().then(
        () => alive && setPlaying(true),
        // Aberta direto na lição, a página ainda não pode fazer som: começa no primeiro toque.
        (error: DOMException) => alive && error.name === 'NotAllowedError' && GESTURES.forEach((name) => window.addEventListener(name, play, true)),
      );
    }
    const timer = window.setTimeout(play, BREATH);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      forget();
      audio.pause();
      audio.removeAttribute('src'); // o mesmo texto de novo recomeça do início
      setPlaying(false);
      setLit([]);
    };
  }, [src]);

  useEffect(() => {
    narrator().playbackRate = settings.voiceSpeed;
  }, [settings.voiceSpeed]);

  // Enquanto toca, acende o que a frase cita. Pausada, fica aceso o que estava.
  useEffect(() => {
    if (!playing) return;
    const audio = narrator();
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

  return { lit, mouth: playing ? (clip?.m ?? null) : null, recorded: clip !== undefined };
}

/** O alto-falante no canto da lição. Ligar de novo faz a voz repetir o passo. */
export function VoiceSwitch() {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const label = t(settings.voice ? 'voice.off' : 'voice.on');
  return (
    <button
      type="button"
      className="som"
      aria-label={label}
      title={label}
      onClick={() => {
        if (!settings.voice) wake().catch(() => {}); // no iPhone, só toca sozinha depois de liberada num toque
        update({ voice: !settings.voice });
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor" />
        {settings.voice ? <path d="M15.500 9a4.500 4.500 0 0 1 0 6M18.200 6.300a8 8 0 0 1 0 11.400" /> : <path d="M16 9.500l5 5M21 9.500l-5 5" />}
      </svg>
    </button>
  );
}
