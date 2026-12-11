import type { OsioLocalApp } from "../port";

/** A stand-in for the desktop preload's `window.osioLocalApp`, with JSON round trips like IPC. */
export function makeFakeLocalApp() {
  const posted: Array<unknown> = [];
  const listeners = new Set<(data: unknown) => void>();
  const api: OsioLocalApp = {
    version: 1,
    post: (data) => {
      posted.push(JSON.parse(JSON.stringify(data)));
      return true;
    },
    onMessage: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    api,
    posted,
    deliver: (data: unknown) => {
      for (const listener of listeners) listener(JSON.parse(JSON.stringify(data)));
    },
    listenerCount: () => listeners.size,
  };
}
