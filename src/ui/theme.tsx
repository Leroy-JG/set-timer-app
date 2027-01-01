import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { FAMILY, PALETTE, TONES, type Palette, type Tone, type ToneColors } from '../brand';

export interface Theme {
  dark: boolean;
  bg: string;
  /** Touches (−, +, compteur) et panneau du menu. */
  key: string;
  text: string;
  /** Texte secondaire (contraste ≥ 4,5:1 sur le fond). */
  muted: string;
  /** Filets, barres et anneau vides. */
  track: string;
  /** La seule couleur d'accent : écran courant, champ en cours de saisie. */
  action: string;
  /** Barre terminée (blanc en sombre). */
  done: string;
  error: string;
  tones: Record<Tone, ToneColors>;
}

export function themeFor(p: Palette, dark: boolean): Theme {
  if (dark) {
    return {
      dark,
      bg: p.night,
      key: p.card,
      text: FAMILY.cream,
      muted: FAMILY.muted.dark,
      track: p.track,
      action: FAMILY.accent, // le fond de marque est trop sombre sur la nuit : l'or porte l'accent
      done: '#FFFFFF',
      error: FAMILY.error.dark,
      tones: TONES.dark,
    };
  }
  return {
    dark,
    bg: FAMILY.cream,
    key: FAMILY.light.key,
    text: FAMILY.warmBlack,
    muted: FAMILY.muted.light,
    track: FAMILY.light.track,
    action: p.ground,
    done: p.ground,
    error: FAMILY.error.light,
    tones: TONES.light,
  };
}

const ThemeContext = createContext<Theme>(themeFor(PALETTE, false));

/** Thème clair / sombre : suit le téléphone. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  const theme = useMemo(() => themeFor(PALETTE, scheme === 'dark'), [scheme]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

export const FONT = {
  semibold: 'Raleway_600SemiBold',
  bold: 'Raleway_700Bold',
  /** Tous les chiffres : étroits et gras, donc deux fois plus grands à largeur égale, lisibles téléphone posé par terre. */
  digits: 'BarlowCondensed_600SemiBold',
} as const;
