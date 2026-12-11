import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import { Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";

import { startOsioEvents } from "../events";
import { connectOsioPort } from "../port";
import { makeFakeLocalApp } from "./fakeLocalApp";

const ENV = "env" as EnvironmentId;

type ShellState = "idle" | "running" | "approval" | "completed" | "failed";

function shell(
  id: string,
  state: ShellState,
  { runId = "run-1", completedAt = "2026-12-11T10:00:00.000Z", stopped = false } = {},
) {
  return {
    environmentId: ENV,
    id,
    projectId: "project",
    title: `Thread ${id}`,
    lineage: { relationshipToParent: null },
    archivedAt: null,
    hasPendingApprovals: state === "approval",
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    blockedOnThreadWait: false,
    stopped,
    runtime:
      state === "running" || state === "approval"
        ? { status: "running", activeRunId: runId }
        : state === "failed"
          ? { status: "failed", activeRunId: null, lastErrorClass: null }
          : null,
    latestRun:
      state === "idle"
        ? null
        : {
            runId,
            status: state === "completed" ? "completed" : state === "failed" ? "failed" : "running",
            completedAt: state === "completed" || state === "failed" ? completedAt : null,
          },
  } as unknown as EnvironmentThreadShell;
}

function setup(live: ReadonlyArray<EnvironmentId> = []) {
  const registry = AtomRegistry.make();
  const threadShellsAtom = Atom.make<ReadonlyArray<EnvironmentThreadShell>>([]);
  const liveEnvironmentIdsAtom = Atom.make<ReadonlySet<EnvironmentId>>(new Set(live));
  const delegatedUnderParentAtom = Atom.make<ReadonlySet<string>>(new Set<string>());
  const fake = makeFakeLocalApp();
  const stop = startOsioEvents(connectOsioPort({ osioLocalApp: fake.api })!, registry, {
    threadShellsAtom,
    liveEnvironmentIdsAtom,
    delegatedUnderParentAtom,
    isQuietRun: (thread) => (thread as unknown as { stopped: boolean }).stopped,
  });
  return {
    stop,
    setThreads: (...threads: Array<EnvironmentThreadShell>) =>
      registry.set(threadShellsAtom, threads),
    setLive: (...ids: Array<EnvironmentId>) => registry.set(liveEnvironmentIdsAtom, new Set(ids)),
    names: () => fake.posted.map((message) => (message as { name: string }).name),
    posted: fake.posted,
  };
}

describe("osio events", () => {
  it("treats the first live snapshot as a baseline", () => {
    const harness = setup();
    harness.setThreads(shell("a", "running"), shell("b", "approval"), shell("c", "completed"));
    harness.setLive(ENV);
    expect(harness.posted).toEqual([]);
    harness.stop();
  });

  it("reports a run's lifecycle", () => {
    const harness = setup();
    harness.setThreads(
      shell("a", "completed", { runId: "run-0", completedAt: "2026-12-11T09:00:00.000Z" }),
    );
    harness.setLive(ENV);
    harness.setThreads(shell("a", "running"));
    harness.setThreads(shell("a", "approval"));
    harness.setThreads(shell("a", "running"));
    harness.setThreads(shell("a", "completed"));
    expect(harness.names()).toEqual(["thread.started", "thread.approvalNeeded", "thread.finished"]);
    expect(harness.posted[0]).toEqual({
      protocol: "osio-t3/1",
      type: "event",
      name: "thread.started",
      environmentId: "env",
      threadId: "a",
      projectId: "project",
      title: "Thread a",
    });
    harness.stop();
  });

  it("reports a new thread's run and a failure", () => {
    const harness = setup([ENV]);
    harness.setThreads(shell("b", "running"));
    harness.setThreads(shell("b", "failed"));
    expect(harness.names()).toEqual(["thread.started", "thread.failed"]);
    harness.stop();
  });

  it("does not report a stopped run as finished", () => {
    const harness = setup([ENV]);
    harness.setThreads(shell("a", "running"));
    harness.setThreads(shell("a", "completed", { stopped: true }));
    expect(harness.names()).toEqual(["thread.started"]);
    harness.stop();
  });

  it("re-baselines an environment that reconnects", () => {
    const harness = setup([ENV]);
    harness.setThreads(shell("a", "running"));
    harness.setLive();
    harness.setThreads(shell("a", "completed"));
    harness.setLive(ENV);
    expect(harness.names()).toEqual(["thread.started"]);
    harness.stop();
  });
});
