/**
 * Prévenir au bon moment, app ouverte ou non. Un seul responsable à la fois, jamais deux sons superposés :
 *  - Android : le téléphone s'occupe de tout (`startNative`) ;
 *  - iPhone, Expo Go, navigateur : l'app joue les signaux tant qu'elle tourne, et des notifications programmées prennent le relais
 *    quand elle est en arrière-plan (téléphone seulement).
 */
import { Platform, Vibration } from 'react-native';
import type { SessionSpec, SignalSpec } from './domain/session';
import { startNative, stopNative } from './liveTimer';
import { cancelAlerts, scheduleAlerts, showDone } from './notifications';
import { playCue } from './ui/sound';

/** Un signal constaté plus de 1,5 s trop tard (app rouverte après coup) ne sonne plus. */
const STALE_MS = 1500;

let timer: ReturnType<typeof setTimeout> | undefined;

/** Joue les signaux un par un depuis l'app. */
function follow(spec: SessionSpec, next: number, systemAlerts: boolean) {
  const signal = spec.signals[next];
  if (!signal) return;
  timer = setTimeout(() => {
    if (Date.now() - signal.at < STALE_MS) play(spec, signal, systemAlerts);
    follow(spec, next + 1, systemAlerts);
  }, Math.max(0, signal.at - Date.now()));
}

function play(spec: SessionSpec, signal: SignalSpec, systemAlerts: boolean) {
  if (spec.sound) playCue(signal.cue);
  if (signal.done && spec.notify) showDone(signal.done.title, signal.done.text);
  if (signal.done && systemAlerts) return; // la notification de fin vibre déjà
  if (!signal.done && !signal.live) return;
  try {
    Vibration.vibrate(signal.cue === 'final' ? [0, 400, 150, 400, 150, 400] : signal.cue === 'rest' ? [0, 150, 120, 150] : [0, 400]);
  } catch {
    // vibration indisponible
  }
}

/** Le chrono vient d'être lancé, repris ou déplacé : tout ce qui était prévu avant est remplacé. `granted` : notifications autorisées. */
export function armSession(spec: SessionSpec, granted: boolean) {
  clearTimeout(timer);
  if (startNative(spec)) {
    cancelAlerts();
    return;
  }
  stopNative(); // il ne prend pas cette séance : l'ancienne ne doit pas continuer
  const systemAlerts = Platform.OS !== 'web' && spec.notify && granted;
  if (systemAlerts) scheduleAlerts(spec.signals);
  else cancelAlerts();
  follow(spec, 0, systemAlerts);
}

/**
 * Le chrono s'arrête avant l'heure (appui, barre touchée, réglage modifié) : plus rien ne doit sonner. À ne PAS appeler quand il arrive
 * à 00:00 tout seul : le signal de fin est justement en train de partir.
 */
export function disarmSession() {
  clearTimeout(timer);
  cancelAlerts();
  stopNative();
}
