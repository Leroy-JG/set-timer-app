/**
 * Notifications par `expo-notifications` : sur Android c'est le SECOURS du module natif (`liveTimer.ts`) ; sans lui (Expo Go, iPhone)
 * ce sont elles qui préviennent hors de l'app. Programmées auprès du système dès le « GO », donc elles sonnent et vibrent
 * même si l'app est en arrière-plan, l'écran verrouillé, ou si le système a fermé l'app pour libérer de la mémoire.
 * Le son et la vibration suivent les réglages du téléphone (mode vibreur = vibration seule, mode silencieux = rien).
 * Quand l'app est au premier plan, elle s'affiche de la même façon (bandeau, son et vibration du téléphone) : il ne faut surtout pas
 * lui retirer le son, car `expo-notifications` la rend alors « silencieuse » (ni bandeau ni vibration, seulement une ligne discrète
 * dans la barre). Dans ce cas l'app ne vibre pas elle-même (voir `session.ts`).
 */
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { useSyncExternalStore } from 'react';
import type { SignalSpec } from './domain/session';

const CHANNEL = 'set-end';
const ID = 'set-end';

export type NotificationStatus = 'unknown' | 'granted' | 'denied';

let status: NotificationStatus = 'unknown';
const listeners = new Set<() => void>();
function setStatus(next: NotificationStatus) {
  if (next === status) return;
  status = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useNotificationStatus(): NotificationStatus {
  return useSyncExternalStore(subscribe, () => status, () => status);
}

// Les appels au système sont exécutés un par un, dans l'ordre, et ne font jamais planter l'app.
let queue: Promise<unknown> = Promise.resolve();
function enqueue(task: () => Promise<unknown>) {
  queue = queue.then(task).catch(() => {});
}

let hasScheduled = false;

export async function setupNotifications(): Promise<void> {
  try {
    // App au premier plan : la notification s'affiche quand même (elle n'est programmée que si le bouton est activé), avec bandeau,
    // son et vibration. Avec `shouldPlaySound: false`, Android la présente en « silencieux » (aucun bandeau) : réservé aux changements
    // d'étape, que l'app ouverte signale déjà elle-même.
    Notifications.setNotificationHandler({
      handleNotification: async ({ request }) => {
        const show = request.content.data?.step !== true;
        return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
      },
    });
    if (Platform.OS === 'android') {
      // Le canal doit exister avant la demande d'autorisation (Android 13+).
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: 'Fin de série',
        description: 'Prévient quand le chrono d’une série arrive à 00:00',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        enableVibrate: true,
        vibrationPattern: [0, 500, 250, 500],
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        showBadge: false,
      });
    }
    // Une notification programmée par une session précédente est reprogrammée, si besoin, à partir de l'état enregistré.
    await Notifications.cancelAllScheduledNotificationsAsync();
    const current = await Notifications.getPermissionsAsync();
    setStatus(current.granted ? 'granted' : current.canAskAgain ? 'unknown' : 'denied');
  } catch {
    // notifications indisponibles : la vibration dans l'app prend le relais
  }
}

/** À appeler au « GO » (la demande s'affiche une seule fois). */
export async function requestNotificationPermission(): Promise<void> {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return setStatus('granted');
    if (!current.canAskAgain) return setStatus('denied');
    const asked = await Notifications.requestPermissionsAsync();
    setStatus(asked.granted ? 'granted' : 'denied');
  } catch {
    // ignoré
  }
}

/** iOS n'accepte que 64 notifications en attente par app. */
const MAX_ALERTS = 60;

/** Programme (en remplaçant les précédentes) une notification par changement d'étape et une pour la fin. */
export function scheduleAlerts(signals: SignalSpec[]) {
  if (status !== 'granted') return;
  const alerts = signals.filter((s) => s.done || s.live).slice(0, MAX_ALERTS);
  hasScheduled = true;
  enqueue(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    // celles de la série précédente, restées dans la barre (une par une : tout effacer retirerait aussi le chrono d'Android)
    for (const { request } of await Notifications.getPresentedNotificationsAsync()) {
      if (request.identifier.startsWith(ID)) await Notifications.dismissNotificationAsync(request.identifier);
    }
    for (const [i, { at, live, done }] of alerts.entries()) {
      if (at - Date.now() < 700) continue; // trop tard : l'app s'en charge
      await Notifications.scheduleNotificationAsync({
        identifier: `${ID}-${i}`,
        content: {
          title: done?.title ?? live?.title,
          body: done?.text ?? live?.text,
          sound: 'default',
          priority: Notifications.AndroidNotificationPriority.MAX,
          data: { step: !done }, // changement d'étape : inutile à l'écran quand l'app est ouverte
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
      });
    }
  });
}

export function cancelAlerts() {
  if (!hasScheduled) return;
  hasScheduled = false;
  enqueue(() => Notifications.cancelAllScheduledNotificationsAsync());
}

/** Notifications refusées : ouvre les réglages du téléphone. */
export function openNotificationSettings() {
  void Linking.openSettings().catch(() => {});
}

/** Fin constatée dans l'app : sur téléphone, la notification programmée s'affiche d'elle-même (rien à faire ici). */
export function showDone(_title: string, _body: string) {}
