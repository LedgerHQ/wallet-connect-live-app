import { PerpsRedirectBanner } from "./PerpsRedirectBanner";
import { PerpsRedirectDialog } from "./PerpsRedirectDialog";
import type { PerpsRedirectViewModel } from "./usePerpsRedirectViewModel";

export function PerpsRedirectView({
  variant,
  onExplore,
  onDismiss,
}: PerpsRedirectViewModel) {
  switch (variant) {
    case "banner":
      return <PerpsRedirectBanner onExplore={onExplore} />;
    case "modal":
      // The dialog renders in a portal, so where the container sits does not matter for it.
      return (
        <PerpsRedirectDialog onExplore={onExplore} onDismiss={onDismiss} />
      );
    default:
      return null;
  }
}
