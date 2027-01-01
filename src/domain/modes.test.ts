import { describe, expect, it } from 'vitest';
import { clampField, MODES, modeOf, nudge, sanitizeConfig } from './modes';
import { doneMessage, liveMessage, stepLabel } from './messages';
import { stepCount, totalMs } from './timer';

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
        expect(new Set(plan.segments.map((s) => s.step)).size, mode.id).toBe(stepCount(plan));
        expect(plan.segments[plan.segments.length - 1]!.kind, mode.id).toBe('work');
      }
    }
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
