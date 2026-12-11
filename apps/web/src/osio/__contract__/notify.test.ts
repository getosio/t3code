import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const settings = vi.hoisted(() => ({ notificationMode: "notifications" as string }));

vi.mock("../../hooks/useSettings", () => ({
  getClientSettings: () => settings,
}));

import { installOsioNotify, presentOsioNotification } from "../notify";
import { connectOsioPort } from "../port";
import { makeFakeLocalApp } from "./fakeLocalApp";

const input = {
  environmentId: "env" as EnvironmentId,
  threadId: "thread" as ThreadId,
  title: "Approval needed",
  body: "Fix the build",
  kind: "input",
  status: "approval",
} as const;

function setup({ focused = false, mode = "notifications" } = {}) {
  settings.notificationMode = mode;
  vi.stubGlobal("document", {
    visibilityState: focused ? "visible" : "hidden",
    hasFocus: () => focused,
  });
  const fake = makeFakeLocalApp();
  const uninstall = installOsioNotify(connectOsioPort({ osioLocalApp: fake.api })!);
  return { fake, uninstall };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("osio notify", () => {
  it("leaves T3's OS notification alone when no port is installed", () => {
    expect(presentOsioNotification(input)).toBe(false);
  });

  it("takes the notice in place of the OS notification", () => {
    const { fake, uninstall } = setup();
    expect(presentOsioNotification(input)).toBe(true);
    expect(fake.posted).toEqual([
      {
        protocol: "osio-t3/1",
        type: "notify",
        environmentId: "env",
        threadId: "thread",
        title: "Approval needed",
        body: "Fix the build",
        kind: "approval",
      },
    ]);
    uninstall();
    expect(presentOsioNotification(input)).toBe(false);
  });

  it.each([
    ["completion", "ready", "completion"],
    ["input", "failed", "failed"],
    ["input", "limited", "limited"],
    ["input", "input", "input"],
    ["input", "request", "input"],
  ] as const)("maps %s/%s to %s", (kind, status, expected) => {
    const { fake, uninstall } = setup();
    presentOsioNotification({ ...input, kind, status });
    expect(fake.posted).toMatchObject([{ kind: expected }]);
    uninstall();
  });

  it("stays silent where T3 would not notify, still skipping the OS branch", () => {
    const focused = setup({ focused: true });
    expect(presentOsioNotification(input)).toBe(true);
    expect(focused.fake.posted).toEqual([]);
    focused.uninstall();

    const soundOnly = setup({ mode: "sound" });
    expect(presentOsioNotification(input)).toBe(true);
    expect(soundOnly.fake.posted).toEqual([]);
    soundOnly.uninstall();
  });
});
