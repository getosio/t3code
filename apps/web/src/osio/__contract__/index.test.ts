import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import { Atom, AtomRegistry } from "effect/reactivity";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const theme = vi.hoisted(() => ({
  setTheme: vi.fn(() => true),
  setAppearanceMode: vi.fn(() => true),
}));

vi.mock("../../hooks/useTheme", () => ({
  getThemeSnapshot: () => ({ theme: "system", appearanceMode: "system", themeHalves: null }),
  setTheme: theme.setTheme,
  setAppearanceMode: theme.setAppearanceMode,
}));

import { installOsioAdapter } from "../index";
import { presentOsioNotification } from "../notify";
import { makeFakeLocalApp } from "./fakeLocalApp";

function setup(host: { readonly osioLocalApp?: unknown }) {
  const registry = AtomRegistry.make();
  const navigate = vi.fn(() => Promise.resolve());
  const revealWindow = vi.fn(() => Promise.resolve());
  const focus = vi.fn();
  vi.stubGlobal("window", { focus, desktopBridge: { revealWindow } });
  const uninstall = installOsioAdapter({
    router: { navigate } as unknown as AnyRouter,
    registry,
    host,
    eventSources: {
      threadShellsAtom: Atom.make<ReadonlyArray<EnvironmentThreadShell>>([]),
      liveEnvironmentIdsAtom: Atom.make<ReadonlySet<EnvironmentId>>(new Set<EnvironmentId>()),
      delegatedUnderParentAtom: Atom.make<ReadonlySet<string>>(new Set<string>()),
      isQuietRun: () => false,
    },
  });
  return { uninstall, navigate, revealWindow, focus };
}

afterEach(() => {
  vi.unstubAllGlobals();
  theme.setTheme.mockClear();
  theme.setAppearanceMode.mockClear();
});

describe("osio adapter", () => {
  it("is inert without window.osioLocalApp", () => {
    const harness = setup({});
    expect(
      presentOsioNotification({
        environmentId: "env" as EnvironmentId,
        threadId: "t" as never,
        title: "Thread completed",
        body: "x",
        kind: "completion",
        status: "ready",
      }),
    ).toBe(false);
    harness.uninstall();
  });

  it("says hello once installed and detaches on uninstall", () => {
    const fake = makeFakeLocalApp();
    const harness = setup({ osioLocalApp: fake.api });
    expect(fake.posted).toEqual([
      { protocol: "osio-t3/1", type: "hello", t3Version: expect.any(String) },
    ]);
    expect(fake.listenerCount()).toBe(1);
    harness.uninstall();
    expect(fake.listenerCount()).toBe(0);
  });

  it("applies a theme from the host", () => {
    const fake = makeFakeLocalApp();
    const harness = setup({ osioLocalApp: fake.api });
    fake.deliver({ protocol: "osio-t3/1", type: "theme", scheme: "light" });
    expect(theme.setTheme).toHaveBeenCalledWith("osio-core-shell");
    expect(theme.setAppearanceMode).toHaveBeenCalledWith("light");
    harness.uninstall();
  });

  it("navigates as T3's notification click does", () => {
    const fake = makeFakeLocalApp();
    const harness = setup({ osioLocalApp: fake.api });
    fake.deliver({ protocol: "osio-t3/1", type: "navigate", environmentId: "env", threadId: "t" });
    expect(harness.focus).toHaveBeenCalledOnce();
    expect(harness.revealWindow).toHaveBeenCalledOnce();
    expect(harness.navigate).toHaveBeenCalledWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: "env", threadId: "t" },
    });
    harness.uninstall();
  });
});
