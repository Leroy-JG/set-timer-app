import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard } from 'react-native';
import { modeOf, nudge as nudged, type ModeId } from '../domain/modes';
import { DEFAULT_PREFS, type Prefs } from '../domain/prefs';
import { sessionSpec } from '../domain/session';
import { keepOnly, MAX_LAPS, planOf, restoreStore, runningMode, setConfig, setCount, setRun, type Store } from '../domain/store';
import { advance, elapsedMs, jumpTo, press as pressed, remainingMs, seek, type Run } from '../domain/timer';
import { requestNotificationPermission, setupNotifications, useNotificationStatus } from '../notifications';
import { armSession, disarmSession } from '../session';
import { loadPrefs, loadStore, savePrefs, saveStore } from '../storage';
import { commitPendingEdits } from './pendingEdit';
import { playCue, prepareSound } from './sound';

const KEEP_AWAKE_TAG = 'set-timer';
/** Délai avant de confier la séance au téléphone : un glissement sur le cercle change l'heure de fin à chaque mouvement. */
const ARM_DEBOUNCE_MS = 200;

/** Tous les chronos de l'app : un seul tourne à la fois, et il continue quand on regarde un autre écran. */
export function useTimers() {
  const [store, setStore] = useState<Store>(() => restoreStore(null, null, 0));
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [ready, setReady] = useState(false);
  /** Change à chaque geste qui rend caduc ce qui a été confié au téléphone (et pas quand le chrono avance tout seul). */
  const [epoch, setEpoch] = useState(0);
  const storeRef = useRef(store);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const notificationStatus = useNotificationStatus();

  /** La référence change tout de suite : un « GO » juste après une saisie part avec la nouvelle valeur. */
  const apply = useCallback((next: Store) => {
    if (next === storeRef.current) return;
    storeRef.current = next;
    setStore(next);
    void saveStore(next);
  }, []);

  // Au lancement. Si le système avait fermé l'app pendant un décompte, il reprend là où il en est vraiment.
  useEffect(() => {
    let alive = true;
    void (async () => {
      await setupNotifications();
      const [savedStore, savedPrefs] = await Promise.all([loadStore(), loadPrefs()]);
      if (!alive) return;
      storeRef.current = savedStore;
      setStore(savedStore);
      setPrefs(savedPrefs);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const running = runningMode(store);
  const run: Run | null = running ? store.runs[running] : null;

  // Étape suivante à l'heure dite, et rattrapage au retour au premier plan. L'affichage des secondes se débrouille seul (`useClock`).
  useEffect(() => {
    if (!running || !run) return;
    let id: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      clearTimeout(id);
      const s = storeRef.current;
      if (s.runs[running] !== run) return;
      const plan = planOf(s, running);
      apply(setRun(s, running, advance(plan, run, Date.now())));
      if (storeRef.current.runs[running] === run) wait();
    };
    const wait = () => {
      const left = remainingMs(planOf(storeRef.current, running), run, Date.now());
      if (Number.isFinite(left)) id = setTimeout(step, left + 8);
    };
    wait();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') step();
    });
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, [running, run, apply]);

  // L'écran reste allumé pendant que ça tourne (si le bouton est activé).
  const keepAwake = running !== null && prefs.awake;
  useEffect(() => {
    if (!keepAwake) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [keepAwake]);

  // La séance est confiée au téléphone. Quand le chrono arrive au bout tout seul on ne touche à rien : le signal de fin est en train de
  // partir. Ce sont les gestes (`stopped`) qui annulent.
  const { sound, notifications: notify } = prefs;
  useEffect(() => {
    if (!ready || !running) return;
    const id = setTimeout(() => {
      const s = storeRef.current;
      const spec = sessionSpec(modeOf(running), planOf(s, running), s.runs[running], Date.now(), { sound, notify });
      if (spec) armSession(spec, notificationStatus === 'granted');
    }, ARM_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [ready, running, epoch, sound, notify, notificationStatus]);

  /** Applique un geste sur l'écran affiché ; si c'est son chrono qui tournait, ce qui était prévu est annulé. */
  const change = useCallback(
    (next: Store) => {
      const before = storeRef.current;
      if (next === before) return;
      if (before.runs[before.mode].phase === 'running') disarmSession();
      apply(next);
      setEpoch((n) => n + 1);
    },
    [apply],
  );

  /** Appui au centre du cadran. */
  const press = useCallback(() => {
    // Un champ encore en cours de saisie : sa valeur est enregistrée d'abord, c'est elle qui part. Si le chrono tournait, ce changement
    // l'a remis à zéro, et l'appui le lance avec la nouvelle valeur.
    commitPendingEdits();
    Keyboard.dismiss();
    const s = storeRef.current;
    const id = s.mode;
    const plan = planOf(s, id);
    const now = Date.now();
    const before = s.runs[id];
    const after = pressed(plan, before, now);
    prepareSound(); // les navigateurs n'autorisent le son qu'après un geste
    if (after.phase === 'running') {
      if (prefsRef.current.sound) playCue(after.prep || plan.segments[after.index]?.kind === 'rest' ? 'tick' : 'go');
      if (prefsRef.current.notifications) void requestNotificationPermission();
      if (runningMode(s)) disarmSession(); // un autre chrono tournait
      change(keepOnly(setRun(s, id, after), id, now));
    } else {
      change(setRun(s, id, after));
      if (plan.manual && prefsRef.current.sound) playCue(after.phase === 'done' ? 'final' : 'end');
    }
  }, [change]);

  /** Appui sur une barre : on se place à cette série, chrono remis à zéro, en attente du « GO ». */
  const jump = useCallback(
    (step: number) => {
      commitPendingEdits();
      const s = storeRef.current;
      change(setRun(s, s.mode, jumpTo(planOf(s, s.mode), step)));
    },
    [change],
  );

  const reset = useCallback(() => {
    const s = storeRef.current;
    change({ ...setRun(s, s.mode, jumpTo(planOf(s, s.mode), 0)), ...(s.mode === 'chrono' ? { laps: [] } : null) });
  }, [change]);

  /** Appui ou glissement sur le cercle : `elapsed` (0–1) = part écoulée. */
  const seekTo = useCallback(
    (elapsed: number) => {
      const s = storeRef.current;
      const next = setRun(s, s.mode, seek(planOf(s, s.mode), s.runs[s.mode], elapsed, Date.now()));
      if (next === s) return;
      apply(next);
      setEpoch((n) => n + 1);
    },
    [apply],
  );

  const lap = useCallback(() => {
    const s = storeRef.current;
    if (s.mode !== 'chrono' || s.laps.length >= MAX_LAPS) return;
    apply({ ...s, laps: [...s.laps, elapsedMs(planOf(s, 'chrono'), s.runs.chrono, Date.now())] });
  }, [apply]);

  /** Changer un réglage remet ce chrono à zéro (même en plein décompte). Rien ne change si la valeur est la même. */
  const set = useCallback((key: string, value: number) => change(setConfig(storeRef.current, storeRef.current.mode, { [key]: value })), [change]);

  const nudge = useCallback(
    (key: string, direction: 1 | -1) => {
      const { mode, configs } = storeRef.current;
      const field = modeOf(mode).fields.find((f) => f.key === key);
      if (field) set(key, nudged(field, configs[mode][key] ?? field.initial, direction));
    },
    [set],
  );

  const addCount = useCallback(
    (delta: number) => {
      const s = storeRef.current;
      apply(setCount(s, s.mode, s.counts[s.mode] + delta));
    },
    [apply],
  );
  const resetCount = useCallback(() => apply(setCount(storeRef.current, storeRef.current.mode, 0)), [apply]);

  /** Changer d'écran n'arrête rien. */
  const show = useCallback(
    (mode: ModeId) => {
      commitPendingEdits();
      Keyboard.dismiss();
      if (mode !== storeRef.current.mode) apply({ ...storeRef.current, mode });
    },
    [apply],
  );

  const setPref = useCallback((key: keyof Prefs, value: boolean) => {
    const next = { ...prefsRef.current, [key]: value };
    setPrefs(next);
    void savePrefs(next);
    if (!value) return;
    if (key === 'sound') {
      prepareSound();
      playCue('go'); // aperçu
    }
    if (key === 'notifications') void requestNotificationPermission();
  }, []);

  return { store, running, prefs, ready, press, jump, reset, seekTo, lap, set, nudge, addCount, resetCount, show, setPref };
}
