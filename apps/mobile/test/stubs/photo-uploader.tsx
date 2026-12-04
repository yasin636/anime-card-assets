import React, {useEffect} from 'react';
// Controllable PhotoUploader stub: the test drives pending/ready via setUploaderState.
let pending = false;
let readyId: string | null = null;
const subs = new Set<() => void>();

export function setUploaderState(nextPending: boolean, nextReadyId: string | null) {
  pending = nextPending;
  readyId = nextReadyId;
  subs.forEach((fn) => fn());
}

export function PhotoUploader({onReady, onBusy, onPending}: any) {
  useEffect(() => {
    const fn = () => {
      onPending?.(pending);
      onReady?.(readyId);
      onBusy?.(false);
    };
    fn();
    subs.add(fn);
    return () => {
      subs.delete(fn);
    };
  }, []);
  return null;
}
