import { describe, expect, it } from 'vitest';
import { clampField, MODES, modeOf, nudge, sanitizeConfig, visibleFields } from './modes';
import { doneMessage, liveMessage, stepLabel } from './messages';
import { advance, completedSteps, INITIAL_RUN, jumpTo, signals, start, stepCount, stepProgress, totalMs } from './timer';

const initial = (id: Parameters<typeof modeOf>[0]) => sanitizeConfig(modeOf(id), null);
const planFor = (id: Parameters<typeof modeOf>[0], patch = {}) => modeOf(id).plan({ ...initial(id), ...patch });
const seconds = (id: Parameters<typeof modeOf>[0], patch = {}) => planFor(id, patch).segments.map((s) => `${s.kind[0]}${s.ms / 1000}`);

describe('programmes', () => {
  it('Tabata : 8 × 20/10, sans repos après le dernier effort', () => {
    expect(seconds('tabata', { rounds: 3 })).toEqual(['w20', 'r10', 'w20', 'r10', 'w20']);
    expect(totalMs(planFor('tabata'))).toBe((8 * 20 + 7 * 10) * 1000);
  });

  it('Tabata avancé : la pause remplace le repos entre deux blocs', () => {
    const plan = planFor('tabata-plus', { rounds: 2, blocks: 2, prep: 0 });
    expect(plan.segments.map((s) => [s.kind, s.ms / 1000, s.step])).toEqual([
      ['work', 20, 0],
      ['rest', 10, 0],
      ['work', 20, 1],
      ['rest', 60, 1],
      ['work', 20, 2],
      ['rest', 10, 2],
      ['work', 20, 3],
    ]);
    expect(plan).toMatchObject({ rounds: 2, blocks: 2, prepMs: 0 });
  });

  it('un repos à zéro disparaît du programme', () => {
    expect(seconds('tabata', { rest: 0, rounds: 2 })).toEqual(['w20', 'w20']);
  });

  it('EMOM : un effort par minute, dix minutes', () => {
    expect(seconds('emom')).toEqual(Array(10).fill('w60'));
  });

  it('Pyramide : monte puis redescend', () => {
    expect(seconds('pyramide', { rest: 0 })).toEqual(['w20', 'w30', 'w40', 'w50', 'w40', 'w30', 'w20']);
    expect(seconds('pyramide', { rungs: 1 })).toEqual(['w20']);
  });

  it('AMRAP descend, For Time monte, le chronomètre est libre', () => {
    expect(planFor('amrap')).toMatchObject({ countUp: false, manual: false });
    expect(planFor('for-time')).toMatchObject({ countUp: true });
    expect(totalMs(planFor('chrono'))).toBe(Infinity);
  });

  it('chaque écran donne un programme cohérent, du plus petit au plus grand réglage', () => {
    for (const mode of MODES) {
      for (const pick of ['min', 'initial', 'max'] as const) {
        const plan = mode.plan(Object.fromEntries(mode.fields.map((f) => [f.key, f[pick]])));
        expect(plan.segments.length, mode.id).toBeGreaterThan(0);
        expect(plan.segments.every((s) => s.ms > 0), mode.id).toBe(true);
        // une barre par effort, et rien après le dernier effort sauf un retour au calme
        const works = plan.segments.filter((s) => s.kind === 'work');
        expect(works.map((s) => s.step), mode.id).toEqual(Array.from({ length: stepCount(plan) }, (_, i) => i));
        const last = plan.segments[plan.segments.length - 1]!;
        expect(last.kind === 'work' || last.name === 'Retour au calme', mode.id).toBe(true);
      }
    }
  });
});

describe('Fractionné', () => {
  const mode = modeOf('fractionne');
  const plan = planFor('fractionne', { rounds: 2, blocks: 2 });

  it('échauffement, fractions par séries, retour au calme', () => {
    expect(plan.segments.map((s) => [s.name ?? s.kind, s.ms / 1000, s.step])).toEqual([
      ['Échauffement', 600, -1],
      ['work', 30, 0],
      ['Récup', 30, 0],
      ['work', 30, 1],
      ['Entre séries', 180, 1],
      ['work', 30, 2],
      ['Récup', 30, 2],
      ['work', 30, 3],
      ['Retour au calme', 300, 4],
    ]);
    expect(plan).toMatchObject({ rounds: 2, blocks: 2 });
  });

  it('GO lance tout de suite l’échauffement, sans mise en place', () => {
    const r = start(plan, INITIAL_RUN, 1_000);
    expect(r).toMatchObject({ prep: false, index: 0, startAt: 1_000 });
    expect(signals(plan, r, 1_000).slice(0, 4).map((s) => [(s.at - 1_000) / 1000, s.cue])).toEqual([[597, 'tick'], [598, 'tick'], [599, 'tick'], [600, 'go']]);
  });

  it('la barre 1 saute l’échauffement : première fraction, avec le temps de se mettre en place', () => {
    const r = jumpTo(plan, 0);
    expect(r.index).toBe(1);
    expect(start(plan, r, 0)).toMatchObject({ prep: true, index: 1 });
    expect(jumpTo(plan, 2).index).toBe(5);
  });

  it('les barres ne bougent pas pendant l’échauffement et sont pleines au retour au calme', () => {
    const r = start(plan, INITIAL_RUN, 0);
    expect([completedSteps(plan, r), stepProgress(plan, r, 300_000)]).toEqual([0, 0]);
    const end = advance(plan, r, totalMs(plan) - 1_000);
    expect([end.index, completedSteps(plan, end), stepProgress(plan, end, totalMs(plan) - 1_000)]).toEqual([8, 4, 0]);
    expect(advance(plan, r, totalMs(plan)).phase).toBe('done');
  });

  it('textes de chaque étape', () => {
    expect(liveMessage(mode, plan, 0, false)).toEqual({ title: 'Échauffement', body: 'Fractionné' });
    expect(liveMessage(mode, plan, 3, false)).toEqual({ title: 'Rapide', body: 'Fraction 2 sur 2 · série 1 sur 2 · Fractionné' });
    expect(liveMessage(mode, plan, 4, false).title).toBe('Entre séries');
    expect(liveMessage(mode, plan, 8, false)).toEqual({ title: 'Retour au calme', body: 'Fractionné' });
  });

  it('sans échauffement ni retour au calme, il reste les fractions', () => {
    expect(seconds('fractionne', { rounds: 2, warm: 0, cool: 0 })).toEqual(['w30', 'r30', 'w30']);
  });

  it('« Entre séries » n’apparaît qu’à partir de deux séries', () => {
    const labels = (patch = {}) => visibleFields(mode, { ...initial('fractionne'), ...patch }).map((f) => f.label);
    expect(labels()).not.toContain('Entre séries');
    expect(labels({ blocks: 2 })).toContain('Entre séries');
  });
});

describe('réglages', () => {
  it('retombe sur les valeurs d’origine si l’enregistrement est invalide, et borne le reste', () => {
    const series = modeOf('series');
    expect(sanitizeConfig(series, null)).toEqual({ seconds: 90, sets: 4 });
    expect(sanitizeConfig(series, { seconds: 'x', sets: 'y' })).toEqual({ seconds: 90, sets: 4 });
    expect(sanitizeConfig(series, { seconds: 45, sets: 6 })).toEqual({ seconds: 45, sets: 6 });
    expect(sanitizeConfig(series, { seconds: -1, sets: 1000 })).toEqual({ seconds: 1, sets: 99 });
  });

  it('un repos peut valoir zéro, un effort non', () => {
    const [work, rest] = modeOf('tabata').fields;
    expect(clampField(work!, 0)).toBe(1);
    expect(clampField(rest!, 0)).toBe(0);
    expect(clampField(rest!, NaN)).toBe(10);
  });
});

describe('touches − et +', () => {
  const [seconds, sets] = modeOf('series').fields;
  it('avance de pas en pas, sans valeurs bancales', () => {
    expect(nudge(seconds!, 90, 1)).toBe(95);
    expect(nudge(seconds!, 90, -1)).toBe(85);
    expect(nudge(seconds!, 92, 1)).toBe(95);
    expect(nudge(seconds!, 92, -1)).toBe(90);
    expect(nudge(seconds!, 5, -1)).toBe(1);
    expect(nudge(seconds!, 1, 1)).toBe(5);
    expect(nudge(sets!, 4, 1)).toBe(5);
    expect(nudge(sets!, 1, -1)).toBe(1);
    expect(nudge(sets!, 99, 1)).toBe(99);
  });
});

describe('textes', () => {
  it('annonce la série terminée et ce qu’il reste', () => {
    const mode = modeOf('series');
    const plan = planFor('series');
    expect(doneMessage(mode, plan, 0)).toEqual({ title: 'Série 1 sur 4 terminée', body: 'Encore 3.' });
    expect(doneMessage(mode, plan, 2)).toEqual({ title: 'Série 3 sur 4 terminée', body: 'Plus qu’une.' });
    expect(doneMessage(mode, plan, 3).title).toBe('4 séries terminées');
    expect(doneMessage(mode, planFor('series', { sets: 1 }), 0).title).toBe('Série terminée');
  });

  it('annonce la fin d’un programme', () => {
    expect(doneMessage(modeOf('tabata'), planFor('tabata'), 14)).toEqual({ title: 'Tabata terminé', body: 'Durée : 03:50.' });
    expect(doneMessage(modeOf('for-time'), planFor('for-time'), 0).body).toBe('Temps limite atteint : 20:00.');
  });

  it('compte à rebours dans la barre', () => {
    expect(liveMessage(modeOf('series'), planFor('series'), 0, false).title).toBe('Série 1 sur 4');
    expect(liveMessage(modeOf('tabata'), planFor('tabata'), 1, false)).toEqual({ title: 'Repos', body: 'Tour 1 sur 8 · Tabata' });
    expect(liveMessage(modeOf('tabata'), planFor('tabata'), 0, true).title).toBe('Mise en place');
    expect(liveMessage(modeOf('amrap'), planFor('amrap'), 0, false)).toEqual({ title: 'AMRAP', body: '' });
  });

  it('situe un tour dans son bloc', () => {
    expect(stepLabel(modeOf('tabata-plus'), planFor('tabata-plus'), 9)).toBe('Tour 2 sur 8 · bloc 2 sur 3');
    expect(stepLabel(modeOf('amrap'), planFor('amrap'), 0)).toBe('');
  });
});
