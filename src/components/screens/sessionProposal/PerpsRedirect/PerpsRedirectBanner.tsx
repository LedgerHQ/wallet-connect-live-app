import {
  Banner,
  Button,
  Card,
  CardContent,
  CardContentDescription,
  CardContentTitle,
  CardHeader,
  CardLeading,
  CardTrailing,
  Spot,
} from "@ledgerhq/lumen-ui-react";
import { Infinite } from "@ledgerhq/lumen-ui-react/symbols";
import { useTranslation } from "react-i18next";

type Props = Readonly<{
  exploreFailed: boolean;
  onExplore: () => void;
}>;

export function PerpsRedirectBanner({ exploreFailed, onExplore }: Props) {
  const { t } = useTranslation();

  return (
    <div
      className="lumen -mt-8 mb-8 flex w-full flex-col gap-8"
      data-testid="perps-redirect-banner"
    >
      <Card>
        <CardHeader>
          <CardLeading>
            <Spot appearance="muted" icon={Infinite} size={40} />
            <CardContent>
              <CardContentTitle>
                {t("perpsRedirect.banner.title")}
              </CardContentTitle>
              <CardContentDescription>
                {t("perpsRedirect.banner.description")}
              </CardContentDescription>
            </CardContent>
          </CardLeading>
          <CardTrailing>
            <Button appearance="base" size="md" onClick={onExplore}>
              {t("perpsRedirect.banner.cta")}
            </Button>
          </CardTrailing>
        </CardHeader>
      </Card>
      {exploreFailed && (
        <Banner
          appearance="error"
          role="alert"
          title={t("perpsRedirect.exploreError")}
        />
      )}
    </div>
  );
}
