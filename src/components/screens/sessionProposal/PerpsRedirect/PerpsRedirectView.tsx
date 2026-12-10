import { PerpsRedirectBanner } from "./PerpsRedirectBanner";
import { PerpsRedirectDialog } from "./PerpsRedirectDialog";
import type { PerpsRedirectViewModel } from "./usePerpsRedirectViewModel";

export function PerpsRedirectView({
  variant,
  exploreFailed,
  onExplore,
  onDismiss,
}: Readonly<PerpsRedirectViewModel>) {
  switch (variant) {
    case "banner":
      return (
        <PerpsRedirectBanner
          exploreFailed={exploreFailed}
          onExplore={onExplore}
        />
      );
    case "modal":
      // The dialog renders in a portal, so where the container sits does not matter for it.
      return (
        <PerpsRedirectDialog
          exploreFailed={exploreFailed}
          onExplore={onExplore}
          onDismiss={onDismiss}
        />
      );
    default:
      return null;
  }
}
