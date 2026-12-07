import styled from "styled-components";
import QrReader from "react-qr-reader";
import { Flex, InfiniteLoader } from "@ledgerhq/react-ui";

const QRScannerContainer = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;
  position: relative;
`;

type QRScannerProps = {
  onQRScan: (data: string) => void;
  loading?: boolean;
};

export function QRScanner({ onQRScan, loading = false }: QRScannerProps) {
  return (
    <QRScannerContainer data-testid="qr-scanner">
      <QrReader
        delay={loading ? false : 500}
        onError={(error) => {
          if (error) {
            console.error(error);
          }
        }}
        onScan={(result) => {
          if (result) {
            onQRScan(result);
          }
        }}
        style={{ width: "100%" }}
        facingMode="environment"
        showViewFinder={false}
      />
      {loading ? (
        <Flex
          position="absolute"
          top={0}
          left={0}
          width="100%"
          height="100%"
          alignItems="center"
          justifyContent="center"
          data-testid="qr-scanner-loader"
        >
          <InfiniteLoader size={40} />
        </Flex>
      ) : null}
    </QRScannerContainer>
  );
}
