import styled from "styled-components";
import { Input, Button, Text, Flex, InfiniteLoader } from "@ledgerhq/react-ui";
import { useCallback, useRef, useState } from "react";
import {
  ArrowLeftMedium,
  PasteMedium,
  QrCodeMedium,
} from "@ledgerhq/react-ui/assets/icons";
import { QRScanner } from "../QRScanner";
import { useTranslation } from "react-i18next";
import useAnalytics from "@/hooks/useAnalytics";
import { useNavigate } from "@tanstack/react-router";
import { WalletConnectContainer } from "../atoms/containers/Elements";
import { ResponsiveContainer } from "@/styles/styles";
import { useConnect } from "@/hooks/useConnect";
import { InputMode } from "@/types/types";

const QRScannerContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: relative;
  overflow: hidden;
  height: 280px;
  width: 280px;
  border: ${(p) => `1px solid ${p.theme.colors.neutral.c100}`};
  border-radius: ${(p) => p.theme.space[8]}px;
`;

const QrCodeButton = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 8px;
  margin-right: 8px;
  &:disabled {
    color: ${(p) => p.theme.colors.neutral.c50};
    cursor: unset;
  }
`;

const BackButton = styled(Flex)`
  cursor: pointer;
  &:hover {
    opacity: 0.7;
  }
`;

const isRunningInAndroidWebview =
  navigator.userAgent.includes("; wv") &&
  navigator.userAgent.includes("Android");

type Props = {
  mode?: InputMode;
};

export function Connect({ mode }: Props) {
  const navigate = useNavigate({ from: "/connect" });
  const { t } = useTranslation();
  const [inputValue, setInputValue] = useState<string>("");
  const [errorValue, setErrorValue] = useState<string | undefined>(undefined);
  const [scanner, setScanner] = useState(mode === "scan");
  const analytics = useAnalytics();
  const [connecting, setConnecting] = useState(false);
  const lastScannedUriRef = useRef<string | undefined>(undefined);
  const lastTrackedUriRef = useRef<string | undefined>(undefined);

  const { onConnect } = useConnect(navigate);

  const handleConnect = useCallback(() => {
    try {
      const uri = new URL(inputValue);
      setInputValue("");

      setConnecting(true);
      void onConnect(uri, "paste").finally(() => {
        setConnecting(false);
      });
      analytics.track("button_clicked", {
        button: "WC-Connect URI",
        page: "Connect",
      });
    } catch {
      setErrorValue(t("error.invalidUri"));
    }
  }, [inputValue, onConnect, analytics, t]);

  const startScanning = useCallback(() => {
    setScanner(true);
    analytics.track("button_clicked", {
      button: "WC-Scan QR Code",
      page: "Connect",
    });
  }, [analytics]);

  const handlePasteClick = useCallback(() => {
    navigator.clipboard.readText().then((text) => {
      setInputValue(text);
      analytics.track("button_clicked", {
        button: "WC-Paste Url",
        page: "Connect",
      });
    }, console.error);
  }, [analytics]);

  // TODO improve looks like we have some duplication of logic with onConnect
  const tryConnect = useCallback(
    (rawURI: string) => {
      try {
        const url = new URL(rawURI);

        switch (url.protocol) {
          // handle usual wallet connect URIs
          case "wc:": {
            const scannedUri = url.toString();
            if (scannedUri === lastScannedUriRef.current) break;
            lastScannedUriRef.current = scannedUri;
            if (scannedUri !== lastTrackedUriRef.current) {
              lastTrackedUriRef.current = scannedUri;
              analytics.track("button_clicked", {
                button: "WC-Scan QR Code Success",
                page: "Connect",
              });
            }
            void onConnect(url, "scan").then((result) => {
              const retryable =
                result.status === "failed" ||
                result.status === "unsupported-version";
              if (retryable && lastScannedUriRef.current === scannedUri) {
                lastScannedUriRef.current = undefined;
              }
            });
            break;
          }

          // handle Ledger Live specific URIs
          case "ledgerlive:": {
            const uriParam = url.searchParams.get("uri");

            if (url.pathname === "//wc" && uriParam) {
              tryConnect(uriParam);
            }
            break;
          }
        }
      } catch (error) {
        // bad urls are just ignored
        if (error instanceof TypeError) {
          return;
        }
        throw error;
      }
    },
    [analytics, onConnect],
  );

  const navigateToHome = useCallback(() => {
    return navigate({
      to: "/",
      search: (search) => search,
    });
  }, [navigate]);

  const onGoBack = useCallback(() => {
    void navigateToHome();
    analytics.track("button_clicked", {
      button: "WC-Back",
      page: "Connect",
    });
  }, [analytics, navigateToHome]);

  return (
    <WalletConnectContainer>
      <ResponsiveContainer>
        <Flex mt={8} width="100%" alignItems="center">
          <BackButton onClick={onGoBack} position={"absolute"}>
            <ArrowLeftMedium size={24} color="neutral.c100" />
          </BackButton>

          <Text
            display="flex"
            flexGrow={1}
            justifyContent="center"
            variant="h3"
            color="neutral.c100"
            // Add margin to center the text when the back button is present
            ml={8}
          >
            {t("connect.title")}
          </Text>
        </Flex>
        <Flex
          flexDirection="column"
          width="100%"
          height="100%"
          justifyContent="space-between"
        >
          <Flex justifyContent="center" width="100%" my={14}>
            <QRScannerContainer>
              {scanner ? (
                <QRScanner onQRScan={tryConnect} />
              ) : (
                <>
                  <QrCodeMedium size={32} color="neutral.c100" />
                  <Flex position="absolute" bottom={6}>
                    <Button
                      onClick={startScanning}
                      data-testid="scan-button"
                      variant="main"
                      size="medium"
                    >
                      <Text
                        fontSize="body"
                        fontWeight="semiBold"
                        color="neutral.c00"
                      >
                        {t("connect.scanQRCode")}
                      </Text>
                    </Button>
                  </Flex>
                </>
              )}
            </QRScannerContainer>
          </Flex>
          <Flex flexDirection="column" width="100%" mb={6}>
            <Text
              variant="paragraph"
              fontWeight="medium"
              color="neutral.c100"
              mb={6}
              textAlign="center"
            >
              {t("connect.useWalletConnectUrl")}
            </Text>
            <Input
              value={inputValue}
              onChange={setInputValue}
              error={errorValue}
              data-testid="input-uri"
              renderRight={
                !isRunningInAndroidWebview ? (
                  <QrCodeButton
                    onClick={handlePasteClick}
                    data-test="copy-button"
                  >
                    <PasteMedium size={18} color="neutral.c100" />
                  </QrCodeButton>
                ) : null
              }
              placeholder={t("connect.pasteUrl")}
            />
            <Button
              mt={6}
              onClick={handleConnect}
              data-testid="connect-button"
              variant="main"
              size="large"
              disabled={!inputValue || connecting}
            >
              {connecting ? (
                <InfiniteLoader size={20} />
              ) : (
                <Text
                  fontSize="body"
                  fontWeight="semiBold"
                  color={!inputValue ? "neutral.c50" : "neutral.c00"}
                >
                  {t("connect.cta")}
                </Text>
              )}
            </Button>
          </Flex>
        </Flex>
      </ResponsiveContainer>
    </WalletConnectContainer>
  );
}
