import { palettes } from "@ledgerhq/react-ui/styles/index";
import type { DefaultTheme } from "styled-components";
import { describe, expect, it } from "vitest";
import { getPageBackground } from "../pageBackground";

const themeWith = (palette: typeof palettes.dark) =>
  ({ colors: { ...palette, palette } }) as DefaultTheme;

describe("getPageBackground", () => {
  describe("on Ledger Wallet", () => {
    it("is black in dark mode", () => {
      expect(getPageBackground(themeWith(palettes.dark), true)).toBe("#000000");
    });

    it("stays white in light mode", () => {
      expect(getPageBackground(themeWith(palettes.light), true)).toBe(
        "#FFFFFF",
      );
    });
  });

  // Ledger Enterprise frames the app without a `theme` parameter, so it runs in dark mode.
  describe("on a host that frames the app (Ledger Enterprise)", () => {
    it("keeps the palette background in dark mode", () => {
      expect(getPageBackground(themeWith(palettes.dark), false)).toBe(
        palettes.dark.background.main,
      );
      expect(palettes.dark.background.main).not.toBe("#000000");
    });

    it("keeps the palette background in light mode", () => {
      expect(getPageBackground(themeWith(palettes.light), false)).toBe(
        palettes.light.background.main,
      );
    });
  });
});
