import { isInLedgerWalletApp } from "@/store/wallet-api.store";
import type { DefaultTheme } from "styled-components";

/**
 * The WalletConnect screen background (LIVE-42475): pure black in dark mode on Ledger Wallet,
 * the palette's own background everywhere else. Light mode stays white so that text stays
 * readable, and hosts that frame the app keep their look: Ledger Enterprise sends no `theme`,
 * so the app runs in dark mode there.
 */
export function getPageBackground(
  { colors }: DefaultTheme,
  onLedgerWalletApp = isInLedgerWalletApp,
): string {
  return onLedgerWalletApp && colors.type === "dark"
    ? colors.constant.black
    : colors.background.main;
}
