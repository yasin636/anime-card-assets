// Pure lock/state derivation for FeedScreen.
//
// Reads (feed load, refresh, navigation) must NOT be blocked by a stuck media
// upload or an unrelated pending mutation — only auth/config/focus guard them.
// Mutations keep an operation-safety lock (in-flight operations) but a stuck
// upload (mediaPending) is a recovery state, not an in-flight operation, so it
// does not block a new mutation.
export type FeedGuardInput = {
  configured: boolean;
  ready: boolean;
  focused: boolean;
  foreground: boolean;
  economyBusy: boolean;
  economyPending: boolean;
  mediaBusy: boolean;
  mediaPending: boolean;
};

/** Guard for read/navigation: blocked only by auth/config/focus/foreground. */
export function readGuard(s: FeedGuardInput): boolean {
  return !s.configured || !s.ready || !s.focused || !s.foreground;
}

/** Guard for mutations: read guard + in-flight operation safety. A stuck media
 * upload (mediaPending) is NOT an in-flight operation, so it does not block. */
export function mutationGuard(s: FeedGuardInput): boolean {
  return readGuard(s) || s.economyBusy || s.economyPending || s.mediaBusy;
}

export type FeedState = 'idle' | 'loading' | 'error' | 'loaded';
export type FeedDisplay = 'not-configured' | 'loading' | 'error' | 'loaded';

/** Map internal feed state + config to a display state (no infinite spinner). */
export function feedDisplay(input: { configured: boolean; feedState: FeedState }): FeedDisplay {
  if (!input.configured) return 'not-configured';
  return input.feedState === 'idle' ? 'loading' : input.feedState;
}
