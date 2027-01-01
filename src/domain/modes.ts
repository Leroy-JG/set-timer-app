import { clamp, MAX_SECONDS, type Plan, type Segment } from './timer';

/** Les écrans de l'app. Chacun décrit ses réglages et en tire un programme pour le moteur (`timer.ts`). */
export type ModeId = 'series' | 'tabata' | 'tabata-plus' | 'fractionne' | 'emom' | 'amrap' | 'for-time' | 'pyramide' | 'boxe' | 'chrono';

export interface Field {
  key: string;
  label: string;
  /** `time` : en secondes, affiché MM:SS ; `count` : un nombre. */
  type: 'time' | 'count';
  min: number;
  max: number;
  /** Pas des touches − et +. */
  step: number;
  initial: number;
  /** Réglage montré seulement quand il sert à quelque chose. */
  when?: (c: Config) => boolean;
}

/** Réglages d'un écran : une valeur par champ. */
export type Config = Record<string, number>;

export interface Mode {
  id: ModeId;
  name: string;
  /** Une ligne dans le menu, pour ceux qui ne connaissent pas le sigle. */
  hint: string;
  fields: Field[];
  /** Comment s'appelle une barre (« Série 2 sur 4 »). null : pas de barres. */
  stepName: string | null;
  /** Comment s'appelle un groupe de barres, « bloc » par défaut. */
  blockName?: string;
  /** Nom d'un effort, affiché en grand pendant qu'il tourne. null : rien à distinguer. */
  workName: string | null;
  plan: (c: Config) => Plan;
}

/** Temps de mise en place après « GO », pour les chronos qui s'enchaînent seuls. */
const PREP = 10;

const time = (key: string, label: string, initial: number, step = 5, min = 1): Field => ({ key, label, type: 'time', min, max: MAX_SECONDS, step, initial });
const count = (key: string, label: string, initial: number, max = 99): Field => ({ key, label, type: 'count', min: 1, max, step: 1, initial });

function makePlan(segments: Segment[], extra: Partial<Plan> = {}): Plan {
  return {
    segments,
    prepMs: PREP * 1000,
    manual: false,
    countUp: false,
    rounds: (segments[segments.length - 1]?.step ?? 0) + 1,
    blocks: 1,
    warnMs: 0,
    ...extra,
  };
}

/** Efforts séparés par des repos ; pas de repos après le dernier. `pause` : repos entre deux blocs. */
function intervals(work: number, rest: number, rounds: number, blocks = 1, pause = 0, names: { rest?: string; pause?: string } = {}): Segment[] {
  const out: Segment[] = [];
  const total = rounds * blocks;
  for (let step = 0; step < total; step++) {
    out.push({ kind: 'work', ms: work * 1000, step });
    if (step === total - 1) break;
    const long = (step + 1) % rounds === 0;
    const ms = (long ? pause : rest) * 1000;
    const name = long ? names.pause : names.rest;
    if (ms > 0) out.push({ kind: 'rest', ms, step, ...(name ? { name } : null) });
  }
  return out;
}

const v = (c: Config, key: string) => c[key] ?? 0;

export const MODES: readonly Mode[] = [
  {
    id: 'series',
    name: 'Séries',
    hint: 'Un décompte par série, lancé à la main',
    fields: [time('seconds', 'Durée', 90), count('sets', 'Séries', 4)],
    stepName: 'Série',
    workName: null,
    plan: (c) =>
      makePlan(
        Array.from({ length: v(c, 'sets') }, (_, step) => ({ kind: 'work', ms: v(c, 'seconds') * 1000, step })),
        { manual: true, prepMs: 0 },
      ),
  },
  {
    id: 'tabata',
    name: 'Tabata',
    hint: 'Effort et repos courts, en boucle',
    fields: [time('work', 'Effort', 20), time('rest', 'Repos', 10, 5, 0), count('rounds', 'Tours', 8)],
    stepName: 'Tour',
    workName: 'Effort',
    plan: (c) => makePlan(intervals(v(c, 'work'), v(c, 'rest'), v(c, 'rounds'))),
  },
  {
    id: 'tabata-plus',
    name: 'Tabata avancé',
    hint: 'Plusieurs blocs, avec une pause entre les blocs',
    fields: [
      time('work', 'Effort', 20),
      time('rest', 'Repos', 10, 5, 0),
      count('rounds', 'Tours', 8, 30),
      count('blocks', 'Blocs', 3, 10),
      time('pause', 'Entre blocs', 60, 5, 0),
      time('prep', 'Mise en place', PREP, 5, 0),
    ],
    stepName: 'Tour',
    workName: 'Effort',
    plan: (c) =>
      makePlan(intervals(v(c, 'work'), v(c, 'rest'), v(c, 'rounds'), v(c, 'blocks'), v(c, 'pause'), { pause: 'Pause entre blocs' }), {
        prepMs: v(c, 'prep') * 1000,
        rounds: v(c, 'rounds'),
        blocks: v(c, 'blocks'),
      }),
  },
  {
    id: 'fractionne',
    name: 'Fractionné',
    hint: 'Rapide puis récup, avec échauffement',
    fields: [
      time('work', 'Rapide', 30),
      time('rest', 'Récup', 30, 5, 0),
      count('rounds', 'Fractions', 10, 30),
      count('blocks', 'Séries', 1, 10),
      time('warm', 'Échauffement', 10 * 60, 60, 0),
      time('cool', 'Retour au calme', 5 * 60, 60, 0),
      { ...time('pause', 'Entre séries', 3 * 60, 30, 0), when: (c) => v(c, 'blocks') > 1 },
    ],
    stepName: 'Fraction',
    blockName: 'série',
    workName: 'Rapide',
    plan: (c) => {
      const [rounds, blocks] = [v(c, 'rounds'), v(c, 'blocks')];
      const segments = intervals(v(c, 'work'), v(c, 'rest'), rounds, blocks, v(c, 'pause'), { rest: 'Récup', pause: 'Entre séries' });
      // en dehors des barres : appuyer sur la barre 1 passe directement aux fractions
      if (v(c, 'warm') > 0) segments.unshift({ kind: 'prep', ms: v(c, 'warm') * 1000, step: -1, name: 'Échauffement' });
      if (v(c, 'cool') > 0) segments.push({ kind: 'rest', ms: v(c, 'cool') * 1000, step: rounds * blocks, name: 'Retour au calme' });
      return makePlan(segments, { rounds, blocks });
    },
  },
  {
    id: 'emom',
    name: 'EMOM',
    hint: 'Un départ à chaque minute',
    fields: [time('every', 'Toutes les', 60, 15), count('rounds', 'Tours', 10)],
    stepName: 'Tour',
    workName: null,
    plan: (c) => makePlan(intervals(v(c, 'every'), 0, v(c, 'rounds'))),
  },
  {
    id: 'amrap',
    name: 'AMRAP',
    hint: 'Le plus de tours possible avant la fin',
    fields: [time('total', 'Durée', 12 * 60, 60)],
    stepName: null,
    workName: null,
    plan: (c) => makePlan(intervals(v(c, 'total'), 0, 1)),
  },
  {
    id: 'for-time',
    name: 'For Time',
    hint: 'Finir au plus vite, avec un temps limite',
    fields: [time('cap', 'Temps limite', 20 * 60, 60)],
    stepName: null,
    workName: null,
    plan: (c) => makePlan(intervals(v(c, 'cap'), 0, 1), { countUp: true }),
  },
  {
    id: 'pyramide',
    name: 'Pyramide',
    hint: 'Des efforts qui montent puis redescendent',
    fields: [time('first', 'Départ', 20), time('add', 'Ajout', 10), count('rungs', 'Marches', 4, 10), time('rest', 'Repos', 15, 5, 0)],
    stepName: 'Palier',
    workName: 'Effort',
    plan: (c) => {
      const rungs = v(c, 'rungs');
      const total = 2 * rungs - 1;
      const segments: Segment[] = [];
      for (let step = 0; step < total; step++) {
        const rung = step < rungs ? step : total - 1 - step;
        segments.push({ kind: 'work', ms: (v(c, 'first') + rung * v(c, 'add')) * 1000, step });
        if (step < total - 1 && v(c, 'rest') > 0) segments.push({ kind: 'rest', ms: v(c, 'rest') * 1000, step });
      }
      return makePlan(segments);
    },
  },
  {
    id: 'boxe',
    name: 'Boxe',
    hint: 'Rounds de 3 min, signal 10 s avant la fin',
    fields: [time('work', 'Round', 180, 30), time('rest', 'Repos', 60, 15, 0), count('rounds', 'Rounds', 6)],
    stepName: 'Round',
    workName: 'Combat',
    plan: (c) => makePlan(intervals(v(c, 'work'), v(c, 'rest'), v(c, 'rounds')), { warnMs: 10_000 }),
  },
  {
    id: 'chrono',
    name: 'Chronomètre',
    hint: 'Temps libre, avec des tours',
    fields: [],
    stepName: null,
    workName: null,
    plan: () => makePlan([{ kind: 'work', ms: Infinity, step: 0 }], { prepMs: 0, countUp: true }),
  },
];

export const MODE_IDS = MODES.map((m) => m.id);

export function modeOf(id: ModeId): Mode {
  return MODES.find((m) => m.id === id) ?? MODES[0]!;
}

export const isModeId = (raw: unknown): raw is ModeId => MODE_IDS.includes(raw as ModeId);

/** Réglages à montrer, dans l'ordre. */
export const visibleFields = (mode: Mode, c: Config) => (mode.fields.some((f) => f.when) ? mode.fields.filter((f) => !f.when || f.when(c)) : mode.fields);

export const clampField = (field: Field, value: number) =>
  clamp(Math.round(Number.isFinite(value) ? value : field.initial), field.min, field.max);

/** Touches − et + : au multiple du pas le plus proche (00:01 + 5 s donne 00:05, pas 00:06). */
export function nudge(field: Field, value: number, direction: 1 | -1): number {
  const { step } = field;
  return clampField(field, direction > 0 ? (Math.floor(value / step) + 1) * step : (Math.ceil(value / step) - 1) * step);
}

/** Réglages lus depuis le stockage : bornés, et toute valeur invalide retombe sur celle d'origine. */
export function sanitizeConfig(mode: Mode, raw: unknown): Config {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(
    mode.fields.map((f) => {
      const value = o[f.key];
      return [f.key, clampField(f, typeof value === 'number' ? value : f.initial)];
    }),
  );
}
