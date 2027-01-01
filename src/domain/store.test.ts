import { describe, expect, it } from 'vitest';
import { keepOnly, planOf, restoreStore, runningMode, setConfig, setCount, setRun } from './store';
import { INITIAL_RUN, start } from './timer';

const fresh = () => restoreStore(null, null, 0);
const go = (store = fresh(), id: 'series' | 'tabata' = 'series', now = 1_000) => setRun(store, id, start(planOf(store, id), store.runs[id], now));

describe('état de l’app', () => {
  it('première ouverture : Séries, 1:30 × 4, tout à zéro', () => {
    const s = fresh();
    expect(s.mode).toBe('series');
    expect(s.configs.series).toEqual({ seconds: 90, sets: 4 });
    expect(s.counts.amrap).toBe(0);
    expect(runningMode(s)).toBeNull();
  });

  it('reprend la durée et le nombre de séries de la version à un seul écran', () => {
    expect(restoreStore(null, { seconds: 45, sets: 6 }, 0).configs.series).toEqual({ seconds: 45, sets: 6 });
    // une fois le nouvel enregistrement en place, c'est lui qui compte
    expect(restoreStore({ configs: { series: { seconds: 30, sets: 2 } } }, { seconds: 45, sets: 6 }, 0).configs.series).toEqual({ seconds: 30, sets: 2 });
  });

  it('survit à un aller-retour par le stockage, et rouvre l’écran du chrono qui tourne', () => {
    const before = { ...setCount(go(fresh(), 'tabata'), 'tabata', 7), mode: 'series' as const, laps: [1_000, 2_500] };
    const after = restoreStore(JSON.parse(JSON.stringify(before)), null, 2_000);
    expect(after).toEqual({ ...before, mode: 'tabata' });
  });

  it('ignore des données abîmées', () => {
    const s = restoreStore({ mode: 'volé', configs: 3, runs: [], counts: { series: 'x', emom: -4, boxe: 1e9 }, laps: [1, 'x', -2, NaN] }, 'x', 0);
    expect(s).toMatchObject({ mode: 'series', counts: { series: 0, emom: 0, boxe: 999 }, laps: [1] });
    expect(s.runs.series).toEqual(INITIAL_RUN);
  });

  it('un seul chrono à la fois', () => {
    const both = go(go(), 'tabata', 5_000);
    const s = keepOnly(both, 'tabata', 5_000);
    expect(s.runs.tabata.phase).toBe('running');
    expect(s.runs.series).toEqual(INITIAL_RUN);
    expect(keepOnly(s, 'tabata', 6_000)).toBe(s);
  });

  it('changer un réglage remet ce chrono à zéro ; la même valeur ne change rien', () => {
    const s = go();
    expect(setConfig(s, 'series', { seconds: 90 })).toBe(s);
    const changed = setConfig(s, 'series', { seconds: 60 });
    expect(changed.runs.series).toEqual(INITIAL_RUN);
    expect(changed.configs.series).toEqual({ seconds: 60, sets: 4 });
    expect(setConfig(s, 'series', { inconnu: 3 })).toBe(s);
  });

  it('compteur borné de 0 à 999, un par écran', () => {
    const s = setCount(fresh(), 'series', 1);
    expect(s.counts).toMatchObject({ series: 1, tabata: 0 });
    expect(setCount(s, 'series', -1).counts.series).toBe(0);
    expect(setCount(s, 'series', 5000).counts.series).toBe(999);
    expect(setCount(s, 'series', 1)).toBe(s);
  });
});
