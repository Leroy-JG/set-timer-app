/**
 * Android : toute la séance est confiée au téléphone au « GO » par le module natif local `modules/live-timer` (temps dans la barre, bips
 * même en silencieux, fin annoncée même app fermée). Sans le module (Expo Go, iPhone, web) tout est sans effet et `startNative` renvoie
 * false : `session.ts` se débrouille alors avec les sons de l'app et les notifications programmées.
 */
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { Cue } from './domain/timer';
import type { SessionSpec } from './domain/session';

type LiveTimerNative = {
  start(json: string): boolean;
  stop(): void;
  beep(cue: string): boolean;
  isBackgroundUnrestricted(): boolean;
  requestBackgroundUnrestricted(): void;
};

const native = requireOptionalNativeModule<LiveTimerNative>('LiveTimer');

/** Confie la séance au téléphone ; rappelée, elle remplace la précédente. Renvoie true s'il s'occupe de tout (sons compris). */
export function startNative(spec: SessionSpec): boolean {
  try {
    return native?.start(JSON.stringify(spec)) === true;
  } catch {
    return false;
  }
}

/** Chrono arrêté avant l'heure : plus de bips, de minuterie ni de ligne dans la barre. */
export function stopNative() {
  try {
    native?.stop();
  } catch {
    // ignoré
  }
}

/** Bip immédiat. Renvoie false si le téléphone ne sait pas faire. */
export function beepNative(cue: Cue): boolean {
  try {
    return native?.beep(cue) === true;
  } catch {
    return false;
  }
}

function readRestricted(): boolean {
  try {
    return native ? !native.isBackgroundUnrestricted() : false;
  } catch {
    return false;
  }
}

/** Ouvre la fenêtre du système « Autoriser l'app à rester active en arrière-plan ? » (exemption d'économie de batterie). */
export function requestBackgroundUnrestricted() {
  try {
    native?.requestBackgroundUnrestricted();
  } catch {
    // ignoré
  }
}

/** true tant que le téléphone peut couper l'app en arrière-plan (économie de batterie) ; relu au retour dans l'app. */
export function useBackgroundRestricted(): boolean {
  const [restricted, setRestricted] = useState(readRestricted);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') setRestricted(readRestricted());
    });
    return () => sub.remove();
  }, []);
  return restricted;
}
