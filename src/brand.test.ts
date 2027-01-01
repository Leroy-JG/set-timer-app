import { describe, expect, it } from 'vitest';
import { checkPalette, contrast, darkSurfaces, deltaE, FAMILY, hue, PALETTE, PIGMENTS, TONES } from './brand';

describe('famille de marque', () => {
  it("la palette de l'app respecte toutes les règles d'accord avec l'or", () => {
    expect(checkPalette(PALETTE)).toEqual([]);
  });

  it('retrouve la palette d’Alam (seule règle non tenue : secondaire / succès sombre, déjà connue)', () => {
    const ground = '#26428B';
    const palette = { ground, ...darkSurfaces(ground), secondary: PIGMENTS.turquoise };
    expect(checkPalette(palette)).toEqual(['secondaire trop proche de success sombre (ΔE < 35)']);
  });

  it('refuse un fond hors de la zone de teinte', () => {
    const ground = '#2F6B4F';
    expect(hue(ground)).toBeLessThan(210);
    expect(checkPalette({ ground, ...darkSurfaces(ground), secondary: PIGMENTS.ciel })).toContain('teinte du fond hors de 210°–350°');
  });

  it('le texte du cadran se lit sur toutes les couleurs d’eau, quel que soit son niveau', () => {
    for (const [theme, text, empty] of [['dark', FAMILY.cream, PALETTE.card], ['light', FAMILY.warmBlack, FAMILY.light.key]] as const) {
      expect(contrast(text, empty), `${theme} vide`).toBeGreaterThanOrEqual(4.5);
      for (const [tone, c] of Object.entries(TONES[theme])) {
        for (const water of [c.water, c.waterBack]) expect(contrast(text, water), `${theme} ${tone} ${water}`).toBeGreaterThanOrEqual(3.5);
        expect(contrast(text, c.water), `${theme} ${tone}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('effort, repos et fin ne se confondent pas', () => {
    for (const theme of ['dark', 'light'] as const) {
      const { work, rest, done } = TONES[theme];
      for (const [a, b] of [[work, rest], [work, done], [rest, done]] as const) expect(deltaE(a.water, b.water), theme).toBeGreaterThanOrEqual(25);
    }
  });

  it('texte secondaire lisible sur le fond et sur les touches', () => {
    expect(contrast(FAMILY.muted.light, FAMILY.cream)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(FAMILY.muted.light, FAMILY.light.key)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(FAMILY.muted.dark, PALETTE.night)).toBeGreaterThanOrEqual(4.5);
  });
});
