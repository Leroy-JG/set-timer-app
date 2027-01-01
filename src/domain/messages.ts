import { formatTime, stepCount, type Plan } from './timer';
import type { Mode } from './modes';

export interface Message {
  title: string;
  body: string;
}

/** « Tour 3 sur 8 », « Tour 3 sur 8 · bloc 2 sur 3 ». Vide pour un chrono sans barres, un échauffement ou un retour au calme. */
export function stepLabel(mode: Mode, plan: Plan, step: number): string {
  if (!mode.stepName || step < 0 || step >= stepCount(plan)) return '';
  const label = `${mode.stepName} ${(step % plan.rounds) + 1} sur ${plan.rounds}`;
  return plan.blocks > 1 ? `${label} · ${mode.blockName ?? 'bloc'} ${Math.floor(step / plan.rounds) + 1} sur ${plan.blocks}` : label;
}

/** Nom de ce qui se passe : « Effort », « Repos », « Mise en place »… Vide s'il n'y a rien à distinguer. */
export function kindLabel(mode: Mode, plan: Plan, index: number, prep: boolean): string {
  if (prep) return 'Mise en place';
  const segment = plan.segments[index];
  return segment?.name ?? (segment?.kind === 'rest' ? 'Repos' : (mode.workName ?? ''));
}

/** Ligne du compte à rebours dans la barre de notifications pendant l'étape `index`. */
export function liveMessage(mode: Mode, plan: Plan, index: number, prep: boolean): Message {
  const step = stepLabel(mode, plan, plan.segments[index]?.step ?? 0);
  const kind = kindLabel(mode, plan, index, prep);
  const [title, ...rest] = [kind, step, mode.name].filter((s, i, all) => s && all.indexOf(s) === i);
  return { title: title ?? mode.name, body: plan.manual ? '' : rest.join(' · ') }; // « Série 1 sur 4 » se suffit
}

/** Notification de fin : une étape manuelle (« Série 2 sur 4 terminée ») ou tout le programme. */
export function doneMessage(mode: Mode, plan: Plan, index: number): Message {
  const total = stepCount(plan);
  const left = total - ((plan.segments[index]?.step ?? 0) + 1);
  if (plan.manual && left > 0) {
    return { title: `${stepLabel(mode, plan, total - left - 1)} terminée`, body: left === 1 ? 'Plus qu’une.' : `Encore ${left}.` };
  }
  if (plan.manual) return { title: total === 1 ? 'Série terminée' : `${total} séries terminées`, body: 'Séance finie.' };
  const ms = plan.segments.reduce((sum, s) => sum + s.ms, 0);
  return { title: `${mode.name} terminé`, body: plan.countUp ? `Temps limite atteint : ${formatTime(ms)}.` : `Durée : ${formatTime(ms)}.` };
}
