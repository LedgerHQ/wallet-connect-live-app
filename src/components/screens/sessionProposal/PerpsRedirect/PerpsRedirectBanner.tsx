import {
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

type Props = {
  onExplore: () => void;
};

export function PerpsRedirectBanner({ onExplore }: Props) {
  const { t } = useTranslation();

  return (
    <Card
      className="lumen -mt-8 mb-8 w-full"
      data-testid="perps-redirect-banner"
    >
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
  );
}
