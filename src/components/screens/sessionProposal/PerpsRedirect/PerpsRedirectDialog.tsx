import {
  Banner,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  Spot,
} from "@ledgerhq/lumen-ui-react";
import { InformationFill } from "@ledgerhq/lumen-ui-react/symbols";
import { useId } from "react";
import { useTranslation } from "react-i18next";

type Props = Readonly<{
  exploreFailed: boolean;
  onExplore: () => void;
  onDismiss: () => void;
}>;

export function PerpsRedirectDialog({
  exploreFailed,
  onExplore,
  onDismiss,
}: Props) {
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
    >
      <DialogContent
        className="lumen"
        data-testid="perps-redirect-dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <DialogHeader density="compact" onClose={onDismiss} />
        <DialogBody className="flex flex-col items-center gap-16 text-center">
          <Spot appearance="muted" icon={InformationFill} size={56} />
          <div className="flex flex-col gap-8">
            <h2 id={titleId} className="heading-4-semi-bold text-base">
              {t("perpsRedirect.dialog.title")}
            </h2>
            <p id={descriptionId} className="body-2 text-muted">
              {t("perpsRedirect.dialog.description")}
            </p>
          </div>
          {exploreFailed && (
            <Banner
              appearance="error"
              role="alert"
              className="w-full text-left"
              title={t("perpsRedirect.exploreError")}
            />
          )}
        </DialogBody>
        <DialogFooter>
          <Button
            appearance="base"
            size="lg"
            className="w-full"
            onClick={onExplore}
          >
            {t("perpsRedirect.dialog.cta")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
