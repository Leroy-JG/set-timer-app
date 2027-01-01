import { useEffect, useReducer } from 'react';
import { AppState } from 'react-native';
import type { Run } from '../domain/timer';

/** L'heure, relue une fois par seconde, juste après le changement de seconde du chrono. Ne redessine que le composant qui l'utilise. */
export function useClock({ phase, startAt }: Run): number {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (phase !== 'running' || startAt === null) return;
    let id: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      const past = (Date.now() - startAt) % 1000;
      id = setTimeout(step, 1008 - (past < 0 ? past + 1000 : past));
    };
    const step = () => {
      clearTimeout(id);
      redraw();
      wait();
    };
    wait();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') step();
    });
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, [phase, startAt]);
  return Date.now();
}
