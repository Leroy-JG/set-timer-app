/** Bips dans le navigateur : Web Audio, aucun fichier ni connexion. Mêmes notes que sur téléphone (`cues.json`). */
import NOTES from '../domain/cues.json';
import type { Cue } from '../domain/timer';

let audio: AudioContext | null = null;

type AudioCtor = typeof AudioContext;
function audioContext(): AudioContext | null {
  try {
    const g = globalThis as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
    const Ctx = g.AudioContext ?? g.webkitAudioContext;
    if (!Ctx) return null;
    audio ??= new Ctx();
    return audio;
  } catch {
    return null;
  }
}

/** À appeler sur un geste de l'utilisateur : les navigateurs n'autorisent le son qu'après un geste. */
export function prepareSound() {
  try {
    void audioContext()?.resume();
  } catch {
    // ignoré
  }
}

export function playCue(cue: Cue) {
  try {
    const ctx = audioContext();
    if (!ctx) return;
    void ctx.resume();
    for (const { hz, at, len } of NOTES[cue]) {
      const t = ctx.currentTime + at;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.8, t + 0.005);
      gain.gain.setValueAtTime(0.8, t + len - 0.02);
      gain.gain.linearRampToValueAtTime(0, t + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + len + 0.02);
    }
  } catch {
    // pas de son disponible
  }
}
