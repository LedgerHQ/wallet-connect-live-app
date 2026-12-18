import type { DefaultTheme } from "styled-components";

/**
 * The WalletConnect screen background (LIVE-42475): pure black in dark mode, the palette's own
 * background (white) in light mode, so that each theme keeps readable text.
 */
export function getPageBackground({ colors }: DefaultTheme): string {
  return colors.type === "dark"
    ? colors.constant.black
    : colors.background.main;
}
