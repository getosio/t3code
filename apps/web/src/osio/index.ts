import type { AnyRouter } from "@tanstack/react-router";
import type { AtomRegistry } from "effect/reactivity";

import { APP_VERSION } from "../branding";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { environmentThreadShells } from "../state/threads";
import { type OsioEventSources, startOsioEvents } from "./events";
import { installOsioNotify } from "./notify";
import { connectOsioPort } from "./port";
import type { OsioNavigate } from "./protocol";
import { applyOsioTheme } from "./theme";

interface OsioAdapterOptions {
  readonly router: AnyRouter;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly host?: { readonly osioLocalApp?: unknown };
  readonly eventSources?: OsioEventSources;
}

const defaultEventSources = (registry: AtomRegistry.AtomRegistry): OsioEventSources => ({
  threadShellsAtom: environmentThreadShells.threadShellsAtom,
  liveEnvironmentIdsAtom: liveShellEnvironmentIdsAtom,
  delegatedUnderParentAtom: environmentThreadShells.delegatedUnderParentAtom,
  isQuietRun: (thread) =>
    registry
      .get(environmentThreadShells.environmentThreadIndexAtom(thread.environmentId))
      .get(thread.id)?.latestRunStopRequested === true,
});

/** Mirrors the click handler of T3's own thread notification. */
function navigateToThread(router: AnyRouter, { environmentId, threadId }: OsioNavigate): void {
  window.focus();
  void window.desktopBridge?.revealWindow().catch(() => undefined);
  void router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId, threadId },
  });
}

/**
 * Wires T3 to the OSIO desktop host when the page runs in an OSIO local-app view.
 * Without `window.osioLocalApp` it does nothing, so other browsers and clients are unchanged.
 */
export function installOsioAdapter({
  router,
  registry,
  host = window,
  eventSources = defaultEventSources(registry),
}: OsioAdapterOptions): () => void {
  const port = connectOsioPort(host);
  if (port === null) return () => {};
  const stops = [
    installOsioNotify(port),
    port.subscribe((message) => {
      if (message.type === "theme") applyOsioTheme(message);
      else navigateToThread(router, message);
    }),
    startOsioEvents(port, registry, eventSources),
  ];
  port.send({ type: "hello", t3Version: APP_VERSION });
  return () => {
    for (const stop of stops) stop();
  };
}
