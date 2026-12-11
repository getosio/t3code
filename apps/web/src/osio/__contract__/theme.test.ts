import { describe, expect, it, vi } from "vite-plus/test";

const theme = vi.hoisted(() => ({
  snapshot: { theme: "system", appearanceMode: "system", themeHalves: null as unknown },
  setTheme: vi.fn(() => true),
  setAppearanceMode: vi.fn(() => true),
}));

vi.mock("../../hooks/useTheme", () => ({
  getThemeSnapshot: () => theme.snapshot,
  setTheme: theme.setTheme,
  setAppearanceMode: theme.setAppearanceMode,
}));

import { applyOsioTheme } from "../theme";

function setup(snapshot: typeof theme.snapshot) {
  theme.snapshot = snapshot;
  theme.setTheme.mockClear();
  theme.setAppearanceMode.mockClear();
}

describe("osio theme", () => {
  it("selects the OSIO shell theme and the host's scheme", () => {
    setup({ theme: "system", appearanceMode: "system", themeHalves: null });
    applyOsioTheme({ scheme: "dark" });
    expect(theme.setTheme).toHaveBeenCalledWith("osio-core-shell");
    expect(theme.setAppearanceMode).toHaveBeenCalledWith("dark");
  });

  it("uses a theme id the host names", () => {
    setup({ theme: "system", appearanceMode: "light", themeHalves: null });
    applyOsioTheme({ scheme: "light", themeId: "custom" });
    expect(theme.setTheme).toHaveBeenCalledWith("custom");
    expect(theme.setAppearanceMode).not.toHaveBeenCalled();
  });

  it("leaves an already matching theme alone, unless a light/dark mix overrides it", () => {
    setup({ theme: "osio-core-shell", appearanceMode: "dark", themeHalves: null });
    applyOsioTheme({ scheme: "dark" });
    expect(theme.setTheme).not.toHaveBeenCalled();
    expect(theme.setAppearanceMode).not.toHaveBeenCalled();

    setup({ theme: "osio-core-shell", appearanceMode: "dark", themeHalves: { dark: "x" } });
    applyOsioTheme({ scheme: "dark" });
    expect(theme.setTheme).toHaveBeenCalledWith("osio-core-shell");
  });
});
