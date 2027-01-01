/** Web / PWA : une page ne peut ni armer de minuterie ni faire défiler une notification en arrière-plan. Sans effet. */
import type { Cue } from './domain/timer';
import type { SessionSpec } from './domain/session';

export function startNative(_spec: SessionSpec): boolean {
  return false;
}
export function stopNative() {}
export function beepNative(_cue: Cue): boolean {
  return false;
}
export function requestBackgroundUnrestricted() {}
export function useBackgroundRestricted(): boolean {
  return false;
}
