import { palettes } from "@ledgerhq/react-ui/styles/index";
import type { DefaultTheme } from "styled-components";
import { describe, expect, it } from "vitest";
import { getPageBackground } from "../pageBackground";

const themeWith = (palette: typeof palettes.dark) =>
  ({ colors: { ...palette, palette } }) as DefaultTheme;

describe("getPageBackground", () => {
  it("is black in dark mode", () => {
    expect(getPageBackground(themeWith(palettes.dark))).toBe("#000000");
  });

  it("stays white in light mode", () => {
    expect(getPageBackground(themeWith(palettes.light))).toBe("#FFFFFF");
  });
});
