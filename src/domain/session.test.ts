import { describe, expect, it } from 'vitest';
import { modeOf, sanitizeConfig, type ModeId } from './modes';
import { sessionSpec } from './session';
import { INITIAL_RUN, start } from './timer';

const on = { sound: true, notify: true };
const spec = (id: ModeId, patch = {}, index = 0) => {
  const mode = modeOf(id);
  const plan = mode.plan({ ...sanitizeConfig(mode, null), ...patch });
  return sessionSpec(mode, plan, start(plan, { ...INITIAL_RUN, index }, 1_000_000), 1_000_000, on)!;
};

describe('séance confiée au téléphone', () => {
  it('Séries : le temps restant, puis la fin de cette série', () => {
    expect(spec('series', {}, 1)).toEqual({
      ...on,
      live: { title: 'Série 2 sur 4', text: 'Séries', clock: 1_090_000, down: true },
      signals: [{ at: 1_090_000, cue: 'end', done: { title: 'Série 2 sur 4 terminée', text: 'Encore 2.' } }],
    });
  });

  it('Tabata : chaque changement porte la ligne à afficher et son heure de fin', () => {
    const s = spec('tabata', { rounds: 2 });
    expect(s.live).toMatchObject({ title: 'Mise en place', clock: 1_010_000 });
    expect(s.signals.filter((x) => x.live).map((x) => [x.cue, x.live!.title, x.live!.clock - 1_000_000])).toEqual([
      ['go', 'Effort', 30_000],
      ['rest', 'Repos', 40_000],
      ['go', 'Effort', 60_000],
    ]);
    expect(s.signals.at(-1)).toMatchObject({ cue: 'final', done: { title: 'Tabata terminé' } });
  });

  it('For Time : la mise en place descend, puis le temps monte', () => {
    const s = spec('for-time');
    expect(s.live).toMatchObject({ down: true, clock: 1_010_000 });
    expect(s.signals.find((x) => x.live)!.live).toMatchObject({ down: false, clock: 1_010_000 });
  });

  it('chronomètre : le temps monte dans la barre, aucun signal', () => {
    expect(spec('chrono')).toMatchObject({ live: { title: 'Chronomètre', clock: 1_000_000, down: false }, signals: [] });
  });

  it('rien à confier si le chrono est arrêté', () => {
    const mode = modeOf('tabata');
    expect(sessionSpec(mode, mode.plan(sanitizeConfig(mode, null)), INITIAL_RUN, 0, on)).toBeNull();
  });

  it('même le plus gros programme reste léger', () => {
    const s = spec('tabata-plus', { rounds: 30, blocks: 10 });
    expect(JSON.stringify(s).length).toBeLessThan(400_000);
  });
});
