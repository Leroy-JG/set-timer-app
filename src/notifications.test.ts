import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// chemins relatifs à la racine du projet (là où `vitest` est lancé)
const KOTLIN = 'modules/live-timer/android/src/main/java/expo/modules/livetimer';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Ces garde-fous protègent des réglages qu'on ne peut pas voir en lançant l'app dans un navigateur : ils n'existent que sur Android.
describe('notifications Android', () => {
  it("au premier plan, la notification de fin garde son son (sinon expo-notifications la rend silencieuse : ni bandeau ni vibration)", () => {
    const source = read('src/notifications.ts');
    // seuls les changements d'étape (`step`) sont muets, l'app ouverte les signale déjà
    expect(source).toContain('const show = request.content.data?.step !== true;');
    expect(source).toMatch(/shouldPlaySound:\s*show/);
    expect(source).toContain('data: { step: !done }');
  });

  it("le compte à rebours n'est pas retiré par dismissAllNotificationsAsync (qui efface toutes les notifications de l'app)", () => {
    expect(read('src/notifications.ts')).not.toMatch(/dismissAllNotificationsAsync\(/);
  });

  it('le compte à rebours est un vrai chronomètre à rebours, persistant', () => {
    const kotlin = read(`${KOTLIN}/TimerNotifications.kt`);
    for (const call of ['setUsesChronometer(true)', 'setChronometerCountDown(live.down)', 'setWhen(live.clock)', 'setTimeoutAfter(remaining)', 'setOngoing(true)']) {
      expect(kotlin).toContain(call);
    }
  });

  it("la fin de série est une notification ordinaire (pas une sonnerie de réveil), relayée sur les montres connectées", () => {
    const kotlin = read(`${KOTLIN}/TimerNotifications.kt`);
    expect(kotlin).toContain('setExactAndAllowWhileIdle');
    expect(kotlin).toContain('setLocalOnly(false)');
    // « alarme de réveil » (icône d'alarme, prochain réveil affiché) et catégorie « alarme » (passe le mode Ne pas déranger) : refusés par l'utilisateur
    expect(kotlin).not.toContain('setAlarmClock');
    expect(kotlin).not.toContain('CATEGORY_ALARM');
    expect(kotlin).not.toContain('USAGE_ALARM');
    expect(read(`${KOTLIN}/EndReceiver.kt`)).toContain('TimerEnd.announce');
    expect(read(`${KOTLIN}/TimerEnd.kt`)).toContain('TimerNotifications.postDone');
  });

  // Demande de l'utilisateur (1.4.0) : « Son » activé = on l'entend, même téléphone en silencieux et même hors de l'app.
  it('les bips passent en silencieux : canal alarme ou médias, jamais celui des notifications ou de la sonnerie', () => {
    const beeper = read(`${KOTLIN}/Beeper.kt`);
    expect(beeper).toContain('AudioAttributes.USAGE_ALARM');
    expect(beeper).toContain('AudioAttributes.USAGE_MEDIA');
    expect(beeper).not.toMatch(/USAGE_NOTIFICATION|RINGTONE/);
    expect(read('src/ui/sound.ts')).toContain('playsInSilentMode: true');
    // et pas deux sons à la fois : avec le bip, la notification de fin est muette (bandeau + vibration)
    expect(read(`${KOTLIN}/TimerNotifications.kt`)).toContain('if (beeps) CHANNEL_DONE_BEEP else CHANNEL_DONE');
  });

  it('chaque bip existe pour le téléphone et pour l’app, avec les mêmes octets', () => {
    const beeper = read(`${KOTLIN}/Beeper.kt`);
    for (const cue of Object.keys(JSON.parse(read('src/domain/cues.json')))) {
      expect(beeper).toContain(`"${cue}" -> R.raw.binkam_${cue}`);
      const [a, b] = [`assets/sounds/${cue}.wav`, `modules/live-timer/android/src/main/res/raw/binkam_${cue}.wav`].map((f) => readFileSync(join(process.cwd(), f)));
      expect(a!.equals(b!), cue).toBe(true);
    }
  });

  it('écran éteint, le processeur reste éveillé jusqu’à la fin de la séance seulement', () => {
    const service = read(`${KOTLIN}/TimerService.kt`);
    expect(service).toContain('PARTIAL_WAKE_LOCK');
    expect(service).toMatch(/acquire\(end\.at - System\.currentTimeMillis\(\) \+ [\d_]+L\)/);
  });

  it('le service du chrono est déclaré avec son type, le récepteur aussi, sans accès à Internet', () => {
    const manifest = read('modules/live-timer/android/src/main/AndroidManifest.xml');
    expect(manifest).toContain('expo.modules.livetimer.TimerService');
    expect(manifest).toContain('android:foregroundServiceType="specialUse"');
    expect(manifest).toContain('expo.modules.livetimer.EndReceiver');
    expect(manifest).toContain('expo.modules.livetimer.LiveDismissReceiver');
    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_SPECIAL_USE');
    expect(manifest).not.toContain('android.permission.INTERNET');
  });

  it("les permissions du module natif sont autorisées explicitement par le workflow de l'APK (liste blanche)", () => {
    const workflow = read('.github/workflows/android-apk.yml');
    for (const p of ['WAKE_LOCK', 'VIBRATE', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_SPECIAL_USE', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', 'POST_PROMOTED_NOTIFICATIONS']) {
      expect(workflow).toContain(` android.permission.${p} `);
    }
  });

  it('le module natif est déclaré pour Android seulement et se lie tout seul (dossier modules/)', () => {
    const config = JSON.parse(read('modules/live-timer/expo-module.config.json'));
    expect(config.platforms).toEqual(['android']);
    expect(config.android.modules).toEqual(['expo.modules.livetimer.LiveTimerModule']);
  });

  it("le test de bout en bout sur émulateur existe et couvre l'écran verrouillé, le volet, le Doze et l'arrêt", () => {
    const script = read('scripts/e2e-android.sh');
    for (const needle of ['locksettings set-pin', 'expand-notifications', 'deviceidle force-idle', 'Terminer la série', 'channel=set-live', 'channel=set-end-beep', 'set-ringer-mode SILENT', 'Aller à : série 2']) {
      expect(script).toContain(needle);
    }
    expect(read('.github/workflows/android-e2e.yml')).toContain('android-emulator-runner');
  });
});
