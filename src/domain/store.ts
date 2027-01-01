import { clampField, isModeId, MODES, modeOf, sanitizeConfig, type Config, type ModeId } from './modes';
import { advance, clamp, halt, INITIAL_RUN, sanitizeRun, type Plan, type Run } from './timer';

/** Tout ce que l'app retient d'une fois sur l'autre (hors boutons Son / Notifs / Écran). */
export interface Store {
  /** Écran affiché. */
  mode: ModeId;
  configs: Record<ModeId, Config>;
  runs: Record<ModeId, Run>;
  /** Petit compteur − / +, un par écran. */
  counts: Record<ModeId, number>;
  /** Chronomètre : temps écoulé à chaque « Tour », du premier au dernier. */
  laps: number[];
}

export const MAX_COUNT = 999;
export const MAX_LAPS = 99;

const each = <T>(make: (id: ModeId) => T) => Object.fromEntries(MODES.map((m) => [m.id, make(m.id)])) as Record<ModeId, T>;

const plans = new Map<ModeId, { config: Config; plan: Plan }>();
/** Programme d'un écran (gardé en mémoire tant que ses réglages ne changent pas). */
export function planOf(store: Pick<Store, 'configs'>, id: ModeId): Plan {
  const config = store.configs[id];
  const known = plans.get(id);
  if (known && known.config === config) return known.plan;
  const plan = modeOf(id).plan(config);
  plans.set(id, { config, plan });
  return plan;
}

/** Le chrono qui tourne, s'il y en a un (il n'y en a jamais deux). */
export function runningMode(store: Store): ModeId | null {
  return MODES.find((m) => store.runs[m.id].phase === 'running')?.id ?? null;
}

const record = (raw: unknown) => (typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {});

/**
 * État relu au lancement, amené à l'heure `now`. `legacy` : réglages de la version à un seul écran (`st:config:v1`), repris dans « Séries ».
 * Si un chrono tourne encore, c'est son écran qui s'ouvre.
 */
export function restoreStore(raw: unknown, legacy: unknown, now: number): Store {
  const o = record(raw);
  const configs = each((id) => sanitizeConfig(modeOf(id), record(o.configs)[id] ?? (id === 'series' ? legacy : null)));
  const store: Store = {
    mode: isModeId(o.mode) ? o.mode : 'series',
    configs,
    runs: each((id) => {
      const plan = planOf({ configs }, id);
      return advance(plan, sanitizeRun(record(o.runs)[id], plan), now);
    }),
    counts: each((id) => {
      const n = record(o.counts)[id];
      return typeof n === 'number' && Number.isFinite(n) ? clamp(Math.round(n), 0, MAX_COUNT) : 0;
    }),
    laps: Array.isArray(o.laps) ? o.laps.filter((l): l is number => typeof l === 'number' && Number.isFinite(l) && l >= 0).slice(0, MAX_LAPS) : [],
  };
  const running = runningMode(store);
  if (!running) return store;
  return keepOnly({ ...store, mode: running }, running, now);
}

/** Arrête (sans rien perdre) tous les chronos sauf `id`. */
export function keepOnly(store: Store, id: ModeId, now: number): Store {
  if (!MODES.some((m) => m.id !== id && store.runs[m.id].phase === 'running')) return store;
  return { ...store, runs: each((m) => (m === id ? store.runs[m] : halt(planOf(store, m), store.runs[m], now))) };
}

export function setRun(store: Store, id: ModeId, run: Run): Store {
  return run === store.runs[id] ? store : { ...store, runs: { ...store.runs, [id]: run } };
}

/** Change des réglages : le chrono de cet écran repart de zéro. Renvoie le même objet si aucune valeur ne change. */
export function setConfig(store: Store, id: ModeId, patch: Config): Store {
  const before = store.configs[id];
  const after = { ...before };
  for (const field of modeOf(id).fields) {
    const wanted = patch[field.key];
    if (wanted !== undefined) after[field.key] = clampField(field, wanted);
  }
  if (Object.keys(after).every((k) => after[k] === before[k])) return store;
  return { ...store, configs: { ...store.configs, [id]: after }, runs: { ...store.runs, [id]: INITIAL_RUN } };
}

export function setCount(store: Store, id: ModeId, value: number): Store {
  const next = clamp(value, 0, MAX_COUNT);
  return next === store.counts[id] ? store : { ...store, counts: { ...store.counts, [id]: next } };
}
