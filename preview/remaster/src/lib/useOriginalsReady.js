import { useSyncExternalStore } from 'react';
import { originalsLoaded, originalsStatus, subscribeOriginals } from './sprites';

// True once punks.png has loaded, so original-punk canvases can (re)draw.
export function useOriginalsReady() {
  return useSyncExternalStore(subscribeOriginals, originalsLoaded);
}

// 'idle' | 'loading' | 'ready' | 'error' for the punks.png composite.
export function useOriginalsStatus() {
  return useSyncExternalStore(subscribeOriginals, originalsStatus);
}
