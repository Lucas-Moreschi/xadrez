import { useEffect, useState } from 'react';
import { loadLesson } from './catalog';
import type { Lesson } from './types';

/** O conteúdo de uma lição, baixado na hora. `failed`: não chegou (sem internet); `retry` tenta de novo. */
export function useLesson(id: string | undefined): { lesson?: Lesson; failed: boolean; retry: () => void } {
  const [state, setState] = useState<{ id?: string; lesson?: Lesson; failed?: boolean }>({});
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    loadLesson(id).then(
      (lesson) => alive && setState({ id, lesson }),
      () => alive && setState({ id, failed: true }),
    );
    return () => {
      alive = false;
    };
  }, [id, round]);
  const mine = state.id === id ? state : {};
  return {
    lesson: mine.lesson,
    failed: Boolean(mine.failed),
    retry: () => {
      setState({});
      setRound((n) => n + 1);
    },
  };
}
