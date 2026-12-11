import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isShownUnderParent } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId } from "@t3tools/contracts";
import type { Atom, AtomRegistry } from "effect/reactivity";

import { resolveSidebarThreadStatus, type SidebarThreadStatus } from "../components/Sidebar.logic";
import {
  createThreadNotificationGate,
  type ThreadNotificationObservation,
} from "../components/ThreadNotificationCoordinator.logic";
import type { OsioPort } from "./port";
import type { OsioThreadEventName } from "./protocol";

export interface OsioEventSources {
  readonly threadShellsAtom: Atom.Atom<ReadonlyArray<EnvironmentThreadShell>>;
  readonly liveEnvironmentIdsAtom: Atom.Atom<ReadonlySet<EnvironmentId>>;
  readonly delegatedUnderParentAtom: Atom.Atom<ReadonlySet<string>>;
  /** A stopped or silent run, which never counts as finished (as for T3's own notices). */
  readonly isQuietRun: (thread: EnvironmentThreadShell) => boolean;
}

interface Observed extends ThreadNotificationObservation {
  readonly thread: EnvironmentThreadShell;
  readonly status: SidebarThreadStatus;
  readonly runId: string | null;
}

const UNSEEN: Omit<Observed, "thread" | "status"> = {
  attention: null,
  settled: false,
  completedAt: null,
  runId: null,
};

/** Same status and attention rules as ThreadNotificationCoordinator, so both agree on transitions. */
function observe(thread: EnvironmentThreadShell): Observed {
  let status = resolveSidebarThreadStatus(thread);
  if (status === "ready" && thread.latestRun?.status === "failed") status = "failed";
  const attention =
    status === "input" ||
    status === "request" ||
    status === "approval" ||
    status === "failed" ||
    status === "limited"
      ? `${thread.latestRun?.runId ?? ""}:${status}`
      : null;
  const completedAt = Date.parse(thread.latestRun?.completedAt ?? "");
  const settled = status === "ready" && thread.latestRun?.status === "completed";
  return {
    thread,
    status,
    attention,
    settled,
    completedAt: settled && Number.isFinite(completedAt) ? completedAt : null,
    runId: thread.latestRun?.runId ?? null,
  };
}

/**
 * Posts thread lifecycle events over the port. The first sighting of an environment's threads
 * (initial load, reconnect) is a baseline and emits nothing.
 */
export function startOsioEvents(
  port: OsioPort,
  registry: AtomRegistry.AtomRegistry,
  sources: OsioEventSources,
): () => void {
  let previous = new Map<string, Observed>();
  let liveBefore: ReadonlySet<EnvironmentId> = new Set();

  const emit = (name: OsioThreadEventName, thread: EnvironmentThreadShell) => {
    port.send({
      type: "event",
      name,
      environmentId: thread.environmentId,
      threadId: thread.id,
      projectId: thread.projectId,
      title: thread.title,
    });
  };

  const gate = createThreadNotificationGate<string>((key, kind) => {
    const state = previous.get(key);
    if (!state) return;
    if (kind === "completion") emit("thread.finished", state.thread);
    else if (state.status === "approval") emit("thread.approvalNeeded", state.thread);
    else if (state.status === "failed" || state.status === "limited") {
      emit("thread.failed", state.thread);
    }
  });

  const update = () => {
    const live = registry.get(sources.liveEnvironmentIdsAtom);
    const underParent = registry.get(sources.delegatedUnderParentAtom);
    const next = new Map<string, Observed>();
    const changed: Array<[string, Observed | undefined, Observed]> = [];
    for (const thread of registry.get(sources.threadShellsAtom)) {
      if (!live.has(thread.environmentId)) continue;
      const ref = { environmentId: thread.environmentId, threadId: thread.id };
      if (isShownUnderParent(ref, thread.lineage, underParent)) continue;
      const key = threadKey(ref);
      const prior = previous.get(key);
      if (prior?.thread === thread) {
        next.set(key, prior);
        continue;
      }
      const state = observe(thread);
      next.set(key, state);
      // A thread first seen in an environment that was already live is new, not a baseline.
      const before =
        prior ??
        (liveBefore.has(thread.environmentId)
          ? { ...UNSEEN, thread, status: "ready" as const }
          : undefined);
      changed.push([key, before, state]);
    }
    previous = next;
    liveBefore = live;
    gate.retain(new Set(next.keys()));
    for (const [key, before, state] of changed) {
      if (
        before !== undefined &&
        state.runId !== null &&
        state.runId !== before.runId &&
        state.thread.latestRun?.completedAt === null
      ) {
        emit("thread.started", state.thread);
      }
      gate.observe(key, before, state, {
        archived: state.thread.archivedAt !== null,
        // Quiet only matters for a settled run; the lookup stays off the streaming path.
        quiet: state.settled && sources.isQuietRun(state.thread),
      });
    }
  };

  const unsubscribes = [
    registry.subscribe(sources.threadShellsAtom, update),
    registry.subscribe(sources.liveEnvironmentIdsAtom, update),
    registry.subscribe(sources.delegatedUnderParentAtom, update),
  ];
  update();
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
    gate.clear();
  };
}
