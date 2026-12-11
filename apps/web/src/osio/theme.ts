import { getThemeSnapshot, setAppearanceMode, setTheme } from "../hooks/useTheme";
import type { OsioTheme } from "./protocol";

/** The theme the OSIO module publishes from the shell's tokens. */
export const OSIO_DEFAULT_THEME_ID = "osio-core-shell";

/** Stored in this pane's partition only, so other clients of the same server keep their theme. */
export function applyOsioTheme({ scheme, themeId }: Pick<OsioTheme, "scheme" | "themeId">): void {
  const theme = themeId ?? OSIO_DEFAULT_THEME_ID;
  const current = getThemeSnapshot();
  if (current.theme !== theme || current.themeHalves !== null) setTheme(theme);
  if (current.appearanceMode !== scheme) setAppearanceMode(scheme);
}
