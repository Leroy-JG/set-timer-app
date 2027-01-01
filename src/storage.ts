import AsyncStorage from '@react-native-async-storage/async-storage';
import { sanitizePrefs, type Prefs } from './domain/prefs';
import { restoreStore, type Store } from './domain/store';

const STORE_KEY = 'st:store:v2';
const PREFS_KEY = 'st:prefs:v1';
/** Durée et nombre de séries de la version à un seul écran (jusqu'à 1.3.0), repris dans « Séries ». */
const LEGACY_CONFIG_KEY = 'st:config:v1';

async function read(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null; // stockage indisponible ou contenu illisible : valeurs par défaut
  }
}

async function write(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // stockage indisponible (navigation privée, disque plein…) : l'app fonctionne quand même
  }
}

/** Tout reste sur l'appareil, jamais envoyé ailleurs. */
export async function loadStore(): Promise<Store> {
  const [raw, legacy] = await Promise.all([read(STORE_KEY), read(LEGACY_CONFIG_KEY)]);
  return restoreStore(raw, legacy, Date.now());
}

/** À chaque changement : l'état survit à la fermeture de l'app par le système. */
export function saveStore(store: Store): Promise<void> {
  return write(STORE_KEY, store);
}

export async function loadPrefs(): Promise<Prefs> {
  return sanitizePrefs(await read(PREFS_KEY));
}

export function savePrefs(prefs: Prefs): Promise<void> {
  return write(PREFS_KEY, prefs);
}
