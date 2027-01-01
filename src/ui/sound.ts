/**
 * Bips joués depuis l'app. Sur Android c'est le téléphone qui les joue (`beepNative`) : ils passent même en silencieux. Ailleurs (iPhone,
 * Expo Go), de petits fichiers lus par expo-audio, qui ignorent aussi le bouton silencieux de l'iPhone.
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { Cue } from '../domain/timer';
import { beepNative } from '../liveTimer';

const SOURCES: Record<Cue, number> = {
  tick: require('../../assets/sounds/tick.wav'),
  go: require('../../assets/sounds/go.wav'),
  rest: require('../../assets/sounds/rest.wav'),
  warn: require('../../assets/sounds/warn.wav'),
  end: require('../../assets/sounds/end.wav'),
  final: require('../../assets/sounds/final.wav'),
};

let players: Partial<Record<Cue, AudioPlayer>> | null = null;

/** Créés une seule fois, au premier besoin. */
function load(): Partial<Record<Cue, AudioPlayer>> {
  if (players) return players;
  players = {};
  try {
    // playsInSilentMode : demande de l'utilisateur, « Son » activé = on l'entend. La musique baisse un instant au lieu de s'arrêter.
    void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'duckOthers', shouldPlayInBackground: false }).catch(() => {});
    for (const cue of Object.keys(SOURCES) as Cue[]) players[cue] = createAudioPlayer(SOURCES[cue]);
  } catch {
    // pas de son disponible : la vibration et l'affichage suffisent
  }
  return players;
}

/** Sans objet sur téléphone (voir `sound.web.ts`). */
export function prepareSound() {}

export function playCue(cue: Cue) {
  if (beepNative(cue)) return;
  try {
    const player = load()[cue];
    player?.seekTo(0).then(() => player.play(), () => player.play());
  } catch {
    // ignoré
  }
}
