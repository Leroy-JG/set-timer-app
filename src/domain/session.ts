import { doneMessage, liveMessage } from './messages';
import type { Mode } from './modes';
import { currentSegment, signals, type Cue, type Plan, type Run } from './timer';

/** Ce que montre la notification du chrono : `clock` = heure de fin (`down`) ou de départ, le téléphone fait défiler le temps. */
export interface LiveSpec {
  title: string;
  text: string;
  clock: number;
  down: boolean;
}

export interface SignalSpec {
  at: number;
  cue: Cue;
  /** Une nouvelle étape commence. */
  live?: LiveSpec;
  /** La séance (ou la série) est finie. */
  done?: { title: string; text: string };
}

/** La séance telle qu'elle est confiée au téléphone (lue par `Session.kt` : garder les mêmes noms). */
export interface SessionSpec {
  sound: boolean;
  notify: boolean;
  live: LiveSpec;
  signals: SignalSpec[];
}

function liveSpec(mode: Mode, plan: Plan, index: number, prep: boolean, startAt: number): LiveSpec {
  const { title, body } = liveMessage(mode, plan, index, prep);
  const { ms } = currentSegment(plan, { phase: 'running', index, prep, startAt, elapsedMs: 0 });
  // la mise en place se compte toujours à rebours
  return plan.countUp && !prep ? { title, text: body, clock: startAt, down: false } : { title, text: body, clock: startAt + ms, down: true };
}

/** Tout ce qui va se passer jusqu'à la fin si on ne touche plus à rien. null si le chrono ne tourne pas. */
export function sessionSpec(mode: Mode, plan: Plan, run: Run, now: number, options: { sound: boolean; notify: boolean }): SessionSpec | null {
  if (run.phase !== 'running' || run.startAt === null) return null;
  return {
    ...options,
    live: liveSpec(mode, plan, run.index, run.prep, run.startAt),
    signals: signals(plan, run, now).map(({ at, cue, starts }) => {
      if (starts !== undefined) return { at, cue, live: liveSpec(mode, plan, starts, false, at) };
      if (cue !== 'end' && cue !== 'final') return { at, cue };
      const { title, body } = doneMessage(mode, plan, plan.manual ? run.index : plan.segments.length - 1);
      return { at, cue, done: { title, text: body } };
    }),
  };
}
