/**
 * Moteur commun à tous les chronos (aucune horloge, aucun effet de bord : l'heure est passée en paramètre).
 * Un chrono = un programme (`Plan`, une suite d'étapes) + un état (`Run`, où on en est). Rien n'est compté « top par top » :
 * tout se recalcule depuis l'heure de début de l'étape, donc une app endormie ou tuée retombe toujours sur la bonne valeur.
 */

export const MAX_SECONDS = 99 * 60 + 59;
/** Reste minimal après un déplacement sur le cercle : seul le temps (ou un appui sur le chrono) termine une étape. */
export const MIN_SEEK_MS = 1000;

export type Kind = 'prep' | 'work' | 'rest';

export interface Segment {
  kind: Kind;
  /** Durée ; `Infinity` pour un chronomètre libre. */
  ms: number;
  /**
   * Barre du bas à laquelle l'étape appartient (0 = la première). Un repos appartient à l'effort qui le précède. Hors des barres : -1 pour
   * un échauffement, le nombre de barres pour un retour au calme.
   */
  step: number;
  /** Nom particulier (« Échauffement », « Pause entre blocs »…), sinon celui du genre d'étape. */
  name?: string;
}

export interface Plan {
  segments: Segment[];
  /** Temps pour se mettre en place après « GO », avant un effort (0 = départ immédiat). */
  prepMs: number;
  /** true : chaque étape attend un « GO » et un appui la termine. false : tout s'enchaîne et un appui met en pause. */
  manual: boolean;
  /** Le temps monte au lieu de descendre. */
  countUp: boolean;
  /** Barres par bloc × nombre de blocs. */
  rounds: number;
  blocks: number;
  /** Signal d'avertissement avant la fin d'un effort (0 = aucun). */
  warnMs: number;
}

/** - `idle` : attend « GO » ; `paused` : arrêté en route (jamais pour un programme manuel) ; `done` : tout est fait. */
export type Phase = 'idle' | 'running' | 'paused' | 'done';

export interface Run {
  phase: Phase;
  /** Étape en cours (ou la prochaine à lancer). */
  index: number;
  /** En train de se mettre en place avant l'étape `index`. */
  prep: boolean;
  /** Instant (ms) où l'étape en cours a commencé ; seulement en `running`. */
  startAt: number | null;
  /** Temps déjà écoulé sur l'étape quand le chrono ne tourne pas. */
  elapsedMs: number;
}

export const INITIAL_RUN: Run = { phase: 'idle', index: 0, prep: false, startAt: null, elapsedMs: 0 };

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const stepCount = (plan: Plan) => plan.rounds * plan.blocks;

/** L'étape affichée : la mise en place, ou l'étape du programme. */
export function currentSegment(plan: Plan, run: Run): Segment {
  const segment = plan.segments[run.index] ?? plan.segments[plan.segments.length - 1]!;
  return run.prep ? { kind: 'prep', ms: plan.prepMs, step: segment.step } : segment;
}

/** Temps écoulé sur l'étape, toujours entre 0 et sa durée (même si l'horloge du téléphone est remise en arrière). */
export function elapsedMs(plan: Plan, run: Run, now: number): number {
  const raw = run.phase === 'running' && run.startAt !== null ? now - run.startAt : run.elapsedMs;
  return clamp(raw, 0, currentSegment(plan, run).ms);
}

/** Temps restant sur l'étape. */
export function remainingMs(plan: Plan, run: Run, now: number): number {
  return currentSegment(plan, run).ms - elapsedMs(plan, run, now);
}

/** Barres déjà faites. */
export function completedSteps(plan: Plan, run: Run): number {
  return run.phase === 'done' ? stepCount(plan) : Math.max(0, currentSegment(plan, run).step);
}

/** Part faite de la barre en cours (0–1). Pour un effort suivi d'un repos, la barre couvre les deux. */
export function stepProgress(plan: Plan, run: Run, now: number): number {
  if (run.phase === 'done' || run.phase === 'idle' || run.prep) return 0;
  const { step } = currentSegment(plan, run);
  if (step < 0 || step >= stepCount(plan)) return 0; // échauffement, retour au calme
  let total = 0;
  let past = 0;
  plan.segments.forEach((s, i) => {
    if (s.step !== step) return;
    total += s.ms;
    if (i < run.index) past += s.ms;
  });
  return Number.isFinite(total) && total > 0 ? clamp((past + elapsedMs(plan, run, now)) / total, 0, 1) : 0;
}

/** Durée totale du programme, mise en place non comprise. */
export function totalMs(plan: Plan): number {
  return plan.segments.reduce((sum, s) => sum + s.ms, 0);
}

/** « GO » : lance l'étape (après la mise en place), reprend après une pause, ou recommence tout si c'était fini. */
export function start(plan: Plan, run: Run, now: number): Run {
  if (run.phase === 'running') return run;
  if (run.phase === 'paused') return { ...run, phase: 'running', startAt: now - run.elapsedMs, elapsedMs: 0 };
  const index = run.phase === 'done' ? 0 : run.index;
  const prep = plan.prepMs > 0 && plan.segments[index]?.kind === 'work'; // pas besoin de se préparer à s'échauffer
  return { phase: 'running', index, prep, startAt: now, elapsedMs: 0 };
}

export function pause(plan: Plan, run: Run, now: number): Run {
  if (run.phase !== 'running') return run;
  return { ...run, phase: 'paused', startAt: null, elapsedMs: elapsedMs(plan, run, now) };
}

const finished = (plan: Plan): Run => {
  const index = plan.segments.length - 1;
  const { ms } = plan.segments[index]!;
  return { phase: 'done', index, prep: false, startAt: null, elapsedMs: Number.isFinite(ms) ? ms : 0 };
};

/** Programme manuel : l'étape est comptée, le chrono reste à 00:00 et attend le prochain « GO ». */
export function finishStep(plan: Plan, run: Run): Run {
  if (run.phase !== 'running') return run;
  const index = run.index + 1;
  const next = plan.segments[index];
  if (!next) return finished(plan);
  return { phase: 'idle', index, prep: false, startAt: null, elapsedMs: next.ms };
}

/** Amène le chrono à l'heure `now` : il peut y avoir plusieurs étapes à rattraper si l'app dormait. */
export function advance(plan: Plan, run: Run, now: number): Run {
  let r = run;
  while (r.phase === 'running' && r.startAt !== null) {
    const { ms } = currentSegment(plan, r);
    if (now - r.startAt < ms) return r;
    if (plan.manual) return finishStep(plan, r);
    const startAt = r.startAt + ms; // l'étape suivante part de l'heure exacte de fin : aucune dérive
    if (r.prep) r = { ...r, prep: false, startAt };
    else if (r.index + 1 < plan.segments.length) r = { ...r, index: r.index + 1, startAt };
    else return finished(plan);
  }
  return r;
}

/** Appui au centre du cadran. */
export function press(plan: Plan, run: Run, now: number): Run {
  if (run.phase !== 'running') return start(plan, run, now);
  return plan.manual ? finishStep(plan, run) : pause(plan, run, now);
}

/** Appui sur une barre : on se place au début de son effort, chrono remis à sa durée pleine, en attente du « GO ». */
export function jumpTo(plan: Plan, step: number): Run {
  const wanted = clamp(Math.round(step), 0, stepCount(plan) - 1);
  return { ...INITIAL_RUN, index: Math.max(0, plan.segments.findIndex((s) => s.step === wanted && s.kind === 'work')) };
}

/** Un autre chrono démarre : celui-ci s'arrête sans rien perdre (un programme manuel n'a pas de pause : il revient au début de l'étape). */
export function halt(plan: Plan, run: Run, now: number): Run {
  if (run.phase !== 'running') return run;
  return plan.manual ? { ...INITIAL_RUN, index: run.index } : pause(plan, run, now);
}

/**
 * Déplace l'horloge : `fraction` (0–1) = part de l'étape déjà écoulée, comme sur le cercle
 * (un quart du cercle = un quart du temps écoulé). Seulement pendant un décompte.
 */
export function seek(plan: Plan, run: Run, fraction: number, now: number): Run {
  if (run.phase !== 'running' || !Number.isFinite(fraction)) return run;
  const { ms } = currentSegment(plan, run);
  if (!Number.isFinite(ms)) return run;
  const left = clamp(Math.round(ms * (1 - clamp(fraction, 0, 1))), Math.min(MIN_SEEK_MS, ms), ms);
  return { ...run, startAt: now - (ms - left) };
}

/**
 * État relu depuis le stockage (l'app a pu être tuée en plein décompte) : toute donnée incohérente retombe sur un état neutre
 * plutôt que sur un chrono faux.
 */
export function sanitizeRun(raw: unknown, plan: Plan): Run {
  if (typeof raw !== 'object' || raw === null) return INITIAL_RUN;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const { phase, index } = o;
  if (phase !== 'idle' && phase !== 'running' && phase !== 'paused' && phase !== 'done') return INITIAL_RUN;
  if (!num(index) || !Number.isInteger(index) || index < 0 || index >= plan.segments.length) return INITIAL_RUN;
  if (phase === 'done') return finished(plan);
  if (phase === 'paused' && plan.manual) return INITIAL_RUN;
  const prep = o.prep === true && plan.prepMs > 0 && phase !== 'idle';
  const base: Run = { phase, index, prep, startAt: null, elapsedMs: 0 };
  if (phase === 'running') return num(o.startAt) && o.startAt > 0 ? { ...base, startAt: o.startAt } : INITIAL_RUN;
  const { ms } = currentSegment(plan, base);
  const elapsed = num(o.elapsedMs) ? clamp(o.elapsedMs, 0, ms) : 0;
  // à l'arrêt : durée pleine, ou 00:00 entre deux étapes manuelles
  if (phase === 'idle') return { ...base, elapsedMs: plan.manual && index > 0 && elapsed === ms ? ms : 0 };
  return { ...base, elapsedMs: elapsed };
}

// --- signaux -------------------------------------------------------------------------------------------------------------------

/** `tick` : 3-2-1 ; `go` : début d'effort ; `rest` : début de repos ; `warn` : bientôt la fin ; `end` : étape manuelle finie ; `final` : tout est fini. */
export type Cue = 'tick' | 'go' | 'rest' | 'warn' | 'end' | 'final';

export interface Signal {
  at: number;
  cue: Cue;
  /** Étape qui commence à cet instant. */
  starts?: number;
}

/**
 * Tous les signaux à venir, du plus proche au dernier, si on ne touche plus à rien. C'est cette liste qui est confiée au téléphone :
 * il n'a plus besoin de l'app pour sonner au bon moment.
 */
export function signals(plan: Plan, run: Run, now: number): Signal[] {
  if (run.phase !== 'running' || run.startAt === null) return [];
  const out: Signal[] = [];
  const last = plan.segments.length - 1;

  if (plan.manual) {
    out.push({ at: run.startAt + currentSegment(plan, run).ms, cue: run.index >= last ? 'final' : 'end' });
  } else {
    let from = run.startAt;
    let index = run.index;
    let prep = run.prep;
    for (;;) {
      const { kind, ms } = currentSegment(plan, { ...run, index, prep });
      const end = from + ms;
      if (!Number.isFinite(end)) break;
      if (kind === 'work' && plan.warnMs > 0 && ms >= 2 * plan.warnMs) out.push({ at: end - plan.warnMs, cue: 'warn' });
      // 3-2-1, sauf sur les étapes si courtes que les tops les rempliraient
      for (const s of [3, 2, 1]) if (ms > 4000) out.push({ at: end - s * 1000, cue: 'tick' });
      if (!prep && index >= last) {
        out.push({ at: end, cue: 'final' });
        break;
      }
      if (prep) prep = false;
      else index++;
      out.push({ at: end, cue: plan.segments[index]!.kind === 'rest' ? 'rest' : 'go', starts: index });
      from = end;
    }
  }
  return out.filter((s) => s.at > now);
}

// --- cercle --------------------------------------------------------------------------------------------------------------------

/**
 * Angle d'un point du cercle → part écoulée (0–1) : 0 en haut (minuit), croît dans le sens des aiguilles d'une montre.
 * `dx`, `dy` : position du doigt par rapport au centre (y vers le bas).
 */
export function angleFraction(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 0;
  const theta = Math.atan2(dx, -dy); // -π..π, 0 en haut
  const fraction = (theta < 0 ? theta + 2 * Math.PI : theta) / (2 * Math.PI);
  return fraction >= 1 ? 0 : fraction;
}

/** Pendant un glissement : si le doigt repasse par le haut du cercle, on reste au bout (1) ou au début (0) au lieu de sauter de l'autre côté. */
export function unwrapFraction(previous: number, next: number): number {
  if (previous - next > 0.5) return 1;
  if (next - previous > 0.5) return 0;
  return next;
}

// --- affichage ----------------------------------------------------------------------------------------------------------------

const two = (n: number) => String(n).padStart(2, '0');

function clock(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60);
  return h > 0 && m > 99 ? `${h}:${two(m % 60)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`;
}

/** Temps restant « MM:SS », arrondi à la seconde supérieure (le cadran reste à 00:01 jusqu'à la toute fin). */
export const formatTime = (ms: number) => clock(Math.ceil(ms / 1000));

/** Temps écoulé « MM:SS » (« H:MM:SS » au-delà de 99 minutes). */
export const formatElapsed = (ms: number) => clock(Math.floor(ms / 1000));

/** Temps d'un tour au dixième : « 01:04,3 ». */
export const formatLap = (ms: number) => `${formatElapsed(ms)},${Math.floor(Math.max(0, ms) / 100) % 10}`;
