import { tryDecodeURI } from "@/utils/image";
import { WalletConnectMedium } from "@ledgerhq/react-ui/assets/icons";
import { useEffect, useState } from "react";
import { useTheme } from "styled-components";

type Props = {
  icon: string | null;
};
export const ImageWithPlaceholder = ({ icon }: Props) => {
  const { colors } = useTheme();
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [icon]);

  if (!icon) {
    return null;
  }

  const iconImage = tryDecodeURI(icon);

  return iconImage && !hasError ? (
    <img
      src={iconImage}
      alt="Picture of the proposer"
      onError={() => setHasError(true)}
      width={32}
      style={{
        borderRadius: "8px",
      }}
      height={32}
    />
  ) : (
    <WalletConnectMedium
      size={30}
      style={{
        borderRadius: "8px",
        backgroundColor: colors.background.drawer,
        color: colors.neutral.c100,
      }}
    />
  );
};
