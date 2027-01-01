import { describe, expect, it } from 'vitest';
import { modeOf } from './modes';
import {
  advance,
  angleFraction,
  completedSteps,
  currentSegment,
  elapsedMs,
  finishStep,
  formatElapsed,
  formatLap,
  formatTime,
  halt,
  INITIAL_RUN,
  jumpTo,
  pause,
  press,
  remainingMs,
  sanitizeRun,
  seek,
  signals,
  start,
  stepProgress,
  totalMs,
  unwrapFraction,
  type Run,
} from './timer';

const series = (seconds: number, sets: number) => modeOf('series').plan({ seconds, sets });
const plan = series(30, 3);
const running = (now = 0) => start(plan, INITIAL_RUN, now);
const tabata = modeOf('tabata').plan({ work: 20, rest: 10, rounds: 3 });

describe('affichage', () => {
  it('affiche le temps restant en arrondissant à la seconde supérieure', () => {
    expect(formatTime(90_000)).toBe('01:30');
    expect(formatTime(1)).toBe('00:01');
    expect(formatTime(999)).toBe('00:01');
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(-50)).toBe('00:00');
    expect(formatTime(99 * 60_000 + 59_000)).toBe('99:59');
  });

  it('affiche le temps écoulé en arrondissant à la seconde inférieure, puis en heures', () => {
    expect(formatElapsed(999)).toBe('00:00');
    expect(formatElapsed(61_500)).toBe('01:01');
    expect(formatElapsed(100 * 60_000)).toBe('1:40:00');
    expect(formatLap(64_390)).toBe('01:04,3');
  });
});

describe('Séries : un GO par série', () => {
  it('démarre et avance à partir de l’heure réelle', () => {
    const r = running(1_000);
    expect(r).toEqual({ phase: 'running', index: 0, prep: false, startAt: 1_000, elapsedMs: 0 });
    expect(remainingMs(plan, r, 11_000)).toBe(20_000);
    expect(start(plan, r, 20_000)).toBe(r); // déjà en marche : un deuxième GO ne change rien
  });

  it('à 00:00 compte la série, reste à 00:00 et attend le prochain GO', () => {
    const r = advance(plan, running(0), 30_000);
    expect(r.phase).toBe('idle');
    expect(completedSteps(plan, r)).toBe(1);
    expect(remainingMs(plan, r, 99_000)).toBe(0);
    // le GO suivant repart de la durée pleine
    const next = start(plan, r, 100_000);
    expect(next).toMatchObject({ phase: 'running', index: 1, startAt: 100_000 });
    expect(remainingMs(plan, next, 100_000)).toBe(30_000);
  });

  it('fait toutes les séries puis passe à « done » ; GO recommence une partie', () => {
    let r: Run = INITIAL_RUN;
    for (let i = 0; i < 3; i++) r = advance(plan, start(plan, r, i * 50_000), i * 50_000 + 30_000);
    expect(r.phase).toBe('done');
    expect(completedSteps(plan, r)).toBe(3);
    expect(remainingMs(plan, r, 0)).toBe(0);
    expect(start(plan, r, 500_000)).toMatchObject({ phase: 'running', index: 0, startAt: 500_000 });
  });

  it("rattrape le retard si l'app était en arrière-plan (une seule série comptée)", () => {
    const r = advance(plan, running(0), 10 * 60_000);
    expect(r).toMatchObject({ phase: 'idle', index: 1 });
  });

  it('une horloge système remise en arrière ne rallonge pas la série au-delà de sa durée', () => {
    expect(remainingMs(plan, running(1_000_000), 0)).toBe(30_000);
  });

  it('un appui pendant le décompte termine la série et la compte', () => {
    const r = press(plan, running(0), 10_000);
    expect(r).toMatchObject({ phase: 'idle', index: 1 });
    expect(remainingMs(plan, r, 10_000)).toBe(0);
    expect(press(plan, { ...running(0), index: 2 }, 5_000).phase).toBe('done');
    expect(finishStep(plan, INITIAL_RUN)).toBe(INITIAL_RUN);
  });
});

describe('appuyer sur une barre', () => {
  it('se place à la série touchée, chrono remis à la durée pleine, sans le lancer', () => {
    const r = jumpTo(plan, 1);
    expect(r).toEqual({ phase: 'idle', index: 1, prep: false, startAt: null, elapsedMs: 0 });
    expect(remainingMs(plan, r, 0)).toBe(30_000);
    expect(completedSteps(plan, r)).toBe(1);
    expect(start(plan, r, 7_000)).toMatchObject({ phase: 'running', index: 1, startAt: 7_000 });
  });

  it('marche en avant, en arrière, et borne les valeurs absurdes', () => {
    expect(jumpTo(plan, 2).index).toBe(2);
    expect(jumpTo(plan, 0)).toEqual(INITIAL_RUN);
    expect(jumpTo(plan, 50).index).toBe(2);
    expect(jumpTo(plan, -4).index).toBe(0);
  });

  it('dans un Tabata, vise l’effort du tour (pas son repos)', () => {
    const r = jumpTo(tabata, 2);
    expect(r.index).toBe(4);
    expect(tabata.segments[r.index]).toMatchObject({ kind: 'work', step: 2 });
  });
});

describe('programmes qui s’enchaînent', () => {
  it('GO laisse le temps de se mettre en place, puis tout s’enchaîne sans dérive', () => {
    const r = start(tabata, INITIAL_RUN, 0);
    expect(currentSegment(tabata, r)).toMatchObject({ kind: 'prep', ms: 10_000 });
    expect(advance(tabata, r, 10_003)).toMatchObject({ prep: false, index: 0, startAt: 10_000 });
    expect(advance(tabata, r, 30_050)).toMatchObject({ index: 1, startAt: 30_000 });
    // 10 + 20+10 + 20+10 + 20 = 90 s
    expect(advance(tabata, r, 89_999)).toMatchObject({ phase: 'running', index: 4, startAt: 70_000 });
    expect(advance(tabata, r, 90_000).phase).toBe('done');
    expect(totalMs(tabata)).toBe(80_000);
  });

  it('une app endormie rattrape plusieurs étapes d’un coup', () => {
    expect(advance(tabata, start(tabata, INITIAL_RUN, 0), 65_000)).toMatchObject({ index: 3, startAt: 60_000 });
  });

  it('un appui met en pause, le suivant reprend là où c’était', () => {
    const r = advance(tabata, start(tabata, INITIAL_RUN, 0), 15_000);
    const paused = press(tabata, r, 15_000);
    expect(paused).toMatchObject({ phase: 'paused', index: 0, elapsedMs: 5_000, startAt: null });
    expect(remainingMs(tabata, paused, 999_000)).toBe(15_000);
    const back = press(tabata, paused, 100_000);
    expect(back).toMatchObject({ phase: 'running', index: 0, startAt: 95_000 });
    expect(remainingMs(tabata, back, 100_000)).toBe(15_000);
  });

  it('une pause pendant la mise en place garde la mise en place', () => {
    const p = pause(tabata, start(tabata, INITIAL_RUN, 0), 4_000);
    expect(p).toMatchObject({ phase: 'paused', prep: true, elapsedMs: 4_000 });
    expect(start(tabata, p, 50_000)).toMatchObject({ prep: true, startAt: 46_000 });
  });

  it('la barre d’un tour couvre l’effort et son repos', () => {
    const r = start(tabata, INITIAL_RUN, 0);
    expect(stepProgress(tabata, r, 5_000)).toBe(0); // mise en place
    expect(stepProgress(tabata, advance(tabata, r, 25_000), 25_000)).toBeCloseTo(0.5);
    expect(stepProgress(tabata, advance(tabata, r, 35_000), 35_000)).toBeCloseTo(25 / 30);
  });

  it('le chronomètre monte sans fin', () => {
    const free = modeOf('chrono').plan({});
    const r = start(free, INITIAL_RUN, 0);
    expect(r.prep).toBe(false);
    expect(advance(free, r, 9_999_999)).toBe(r);
    expect(elapsedMs(free, r, 9_999_999)).toBe(9_999_999);
    expect(stepProgress(free, r, 5_000)).toBe(0);
  });

  it('quand un autre chrono démarre : pause, ou retour au début de la série', () => {
    expect(halt(tabata, start(tabata, INITIAL_RUN, 0), 3_000)).toMatchObject({ phase: 'paused', elapsedMs: 3_000 });
    expect(halt(plan, { ...running(0), index: 2 }, 3_000)).toEqual({ ...INITIAL_RUN, index: 2 });
    expect(halt(plan, INITIAL_RUN, 0)).toBe(INITIAL_RUN);
  });
});

describe('déplacer l’horloge sur le cercle', () => {
  const two = series(120, 3);
  const go = start(two, INITIAL_RUN, 0);

  it('un quart du cercle = un quart du temps écoulé (2 min → 1:30)', () => {
    const r = seek(two, go, 0.25, 50_000);
    expect(remainingMs(two, r, 50_000)).toBe(90_000);
    expect(r.startAt).toBe(20_000);
  });

  it('on peut aussi rajouter du temps (revenir en arrière)', () => {
    const r = seek(two, go, 0.1, 100_000);
    expect(remainingMs(two, r, 100_000)).toBe(108_000);
  });

  it('ne termine jamais la série de lui-même : il reste au moins 1 s', () => {
    expect(remainingMs(two, seek(two, go, 1, 0), 0)).toBe(1000);
    expect(remainingMs(two, seek(two, go, 0, 0), 0)).toBe(120_000);
    const tiny = series(1, 2);
    expect(remainingMs(tiny, seek(tiny, start(tiny, INITIAL_RUN, 0), 0.9, 0), 0)).toBe(1000);
  });

  it('ne fait rien à l’arrêt ni avec une valeur absurde', () => {
    expect(seek(two, INITIAL_RUN, 0.5, 0)).toBe(INITIAL_RUN);
    expect(seek(two, go, NaN, 0)).toBe(go);
  });

  it('convertit un point du cercle en fraction : haut 0, droite ¼, bas ½, gauche ¾', () => {
    expect(angleFraction(0, -10)).toBe(0);
    expect(angleFraction(10, 0)).toBeCloseTo(0.25);
    expect(angleFraction(0, 10)).toBeCloseTo(0.5);
    expect(angleFraction(-10, 0)).toBeCloseTo(0.75);
    expect(angleFraction(-0.0001, -10)).toBeGreaterThan(0.99);
    expect(angleFraction(0, 0)).toBe(0);
  });

  it('pendant un glissement, passer par le haut ne fait pas sauter de l’autre côté', () => {
    expect(unwrapFraction(0.95, 0.02)).toBe(1);
    expect(unwrapFraction(0.03, 0.97)).toBe(0);
    expect(unwrapFraction(0.3, 0.4)).toBe(0.4);
  });
});

describe('signaux confiés au téléphone', () => {
  const short = (list: ReturnType<typeof signals>) => list.map((s) => `${s.at / 1000}:${s.cue}`);

  it('Séries : un seul signal, à la fin de la série en cours', () => {
    expect(signals(plan, running(0), 0)).toEqual([{ at: 30_000, cue: 'end' }]);
    expect(signals(plan, { ...running(0), index: 2 }, 0)).toEqual([{ at: 30_000, cue: 'final' }]);
    expect(signals(plan, INITIAL_RUN, 0)).toEqual([]);
  });

  it('Tabata : 3-2-1 avant chaque changement, puis effort / repos, puis la fin', () => {
    expect(short(signals(tabata, start(tabata, INITIAL_RUN, 0), 0))).toEqual([
      '7:tick', '8:tick', '9:tick', '10:go',
      '27:tick', '28:tick', '29:tick', '30:rest',
      '37:tick', '38:tick', '39:tick', '40:go',
      '57:tick', '58:tick', '59:tick', '60:rest',
      '67:tick', '68:tick', '69:tick', '70:go',
      '87:tick', '88:tick', '89:tick', '90:final',
    ]);
  });

  it('après une reprise, seulement ce qui reste à venir', () => {
    const r = start(tabata, pause(tabata, advance(tabata, start(tabata, INITIAL_RUN, 0), 89_000), 88_500), 200_000);
    expect(short(signals(tabata, r, 200_000))).toEqual(['200.5:tick', '201.5:final']);
  });

  it('les étapes très courtes n’ont pas de 3-2-1', () => {
    const quick = modeOf('tabata').plan({ work: 4, rest: 0, rounds: 2 });
    expect(short(signals(quick, { ...INITIAL_RUN, phase: 'running', startAt: 0 }, 0))).toEqual(['4:go', '8:final']);
  });

  it('Boxe : un avertissement 10 s avant la fin de chaque round, pas des repos', () => {
    const box = modeOf('boxe').plan({ work: 180, rest: 60, rounds: 2 });
    const all = signals(box, start(box, INITIAL_RUN, 0), 0);
    expect(all.filter((s) => s.cue === 'warn').map((s) => s.at / 1000)).toEqual([10 + 170, 10 + 240 + 170]);
  });

  it('un chronomètre libre ne sonne jamais', () => {
    const free = modeOf('chrono').plan({});
    expect(signals(free, start(free, INITIAL_RUN, 0), 0)).toEqual([]);
  });

  it('toujours dans l’ordre du temps', () => {
    const big = modeOf('tabata-plus').plan({ work: 5, rest: 5, rounds: 30, blocks: 10, pause: 60, prep: 5 });
    const at = signals(big, start(big, INITIAL_RUN, 0), 0).map((s) => s.at);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
});

describe('état enregistré (app fermée ou tuée par le système)', () => {
  it('restitue fidèlement chaque état valide', () => {
    const states: Run[] = [
      INITIAL_RUN,
      { phase: 'running', index: 1, prep: false, startAt: 1_700_000_000_000, elapsedMs: 0 },
      { phase: 'idle', index: 1, prep: false, startAt: null, elapsedMs: 30_000 }, // 00:00 entre deux séries
      { phase: 'idle', index: 1, prep: false, startAt: null, elapsedMs: 0 }, // après un appui sur une barre
      { phase: 'done', index: 2, prep: false, startAt: null, elapsedMs: 30_000 },
    ];
    for (const r of states) expect(sanitizeRun(JSON.parse(JSON.stringify(r)), plan)).toEqual(r);
    const paused = pause(tabata, start(tabata, INITIAL_RUN, 0), 4_000);
    expect(sanitizeRun(JSON.parse(JSON.stringify(paused)), tabata)).toEqual(paused);
  });

  it('retombe sur un état neutre (jamais un chrono faux) si les données sont abîmées', () => {
    const bad: unknown[] = [
      null,
      'x',
      42,
      {},
      { phase: 'running', index: 0, startAt: null },
      { phase: 'running', index: 0, startAt: NaN },
      { phase: 'running', index: 0, startAt: -5 },
      { phase: 'paused', index: 0, elapsedMs: 7_000 }, // pas de pause dans Séries
      { phase: 'idle', index: 1.5 },
      { phase: 'idle', index: -1 },
      { phase: 'idle', index: 9 },
      { phase: 'volé', index: 0 },
    ];
    for (const raw of bad) expect(sanitizeRun(raw, plan)).toEqual(INITIAL_RUN);
  });

  it('un décompte interrompu dont l’heure est passée compte la série à la reprise', () => {
    const saved = sanitizeRun({ phase: 'running', index: 0, startAt: 5_000 }, plan);
    expect(advance(plan, saved, 60_000)).toMatchObject({ phase: 'idle', index: 1 });
    expect(remainingMs(plan, advance(plan, saved, 9_000), 9_000)).toBe(26_000);
  });
});
