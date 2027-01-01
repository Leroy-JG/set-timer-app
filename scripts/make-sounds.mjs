// Génère les bips de l'app à partir de src/domain/cues.json (mêmes notes que dans le navigateur, voir src/ui/sound.web.ts) :
//  - assets/sounds/*.wav : lus par expo-audio (iPhone, Expo Go) ;
//  - modules/live-timer/.../res/raw/binkam_*.wav : lus par Android lui-même, même app fermée et téléphone en silencieux.
// Usage : node scripts/make-sounds.mjs   (reproductible : mêmes octets à chaque exécution)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 22050;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CUES = JSON.parse(readFileSync(join(root, 'src/domain/cues.json'), 'utf8'));
const assets = join(root, 'assets/sounds');
const raw = join(root, 'modules/live-timer/android/src/main/res/raw');

/** Un bip franc (volume plein jusqu'au bout, pas une note qui s'éteint) : il doit percer la musique de la salle. */
function render(notes) {
  const total = Math.max(...notes.map((n) => n.at + n.len)) + 0.05;
  const samples = new Float32Array(Math.ceil(total * RATE));
  for (const { hz, at, len } of notes) {
    const start = Math.floor(at * RATE);
    const count = Math.floor(len * RATE);
    for (let i = 0; i < count && start + i < samples.length; i++) {
      const t = i / RATE;
      const edge = Math.min(1, t / 0.005, (len - t) / 0.02); // ni « clic » au début, ni à la fin
      const w = 2 * Math.PI * hz * t;
      samples[start + i] += edge * (0.72 * Math.sin(w) + 0.14 * Math.sin(2 * w) + 0.12 * Math.sin(3 * w));
    }
  }
  const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return samples.map((v) => (v / peak) * 0.95); // aussi fort que possible sans saturer
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // mono
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

mkdirSync(assets, { recursive: true });
mkdirSync(raw, { recursive: true });
for (const [name, notes] of Object.entries(CUES)) {
  const samples = render(notes);
  const file = wav(samples);
  writeFileSync(join(assets, `${name}.wav`), file);
  writeFileSync(join(raw, `binkam_${name}.wav`), file);
  console.log(`${name}.wav  ${(samples.length / RATE).toFixed(2)} s  ${(file.length / 1024).toFixed(1)} Ko`);
}
