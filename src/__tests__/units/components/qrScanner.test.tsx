import { beforeEach, describe, expect, it, vi } from "vitest";
import { QRScanner } from "@/components/QRScanner";
import { render, screen } from "@/tests/test.utils";

const { reader } = vi.hoisted(() => ({
  reader: {
    props: undefined as
      | {
          delay: number | false;
          onScan: (data: string | null) => void;
          onError: (error: unknown) => void;
        }
      | undefined,
  },
}));

vi.mock("react-qr-reader", () => ({
  default: (props: NonNullable<typeof reader.props>) => {
    reader.props = props;
    return <div data-testid="qr-reader" />;
  },
}));

describe("QRScanner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reader.props = undefined;
  });

  it("scans every 500ms and hides the loader by default", () => {
    render(<QRScanner onQRScan={vi.fn()} />);

    expect(reader.props?.delay).toBe(500);
    expect(screen.queryByTestId("qr-scanner-loader")).not.toBeInTheDocument();
  });

  it("pauses the scan and shows the loader while loading", () => {
    render(<QRScanner onQRScan={vi.fn()} loading />);

    expect(reader.props?.delay).toBe(false);
    expect(screen.getByTestId("qr-scanner-loader")).toBeInTheDocument();
  });

  it("forwards the scanned data", () => {
    const onQRScan = vi.fn();
    render(<QRScanner onQRScan={onQRScan} />);

    reader.props?.onScan("wc:data");

    expect(onQRScan).toHaveBeenCalledWith("wc:data");
  });

  it("ignores empty scans", () => {
    const onQRScan = vi.fn();
    render(<QRScanner onQRScan={onQRScan} />);

    reader.props?.onScan(null);

    expect(onQRScan).not.toHaveBeenCalled();
  });

  it("logs reader errors", () => {
    const error = new Error("camera");
    const consoleError = vi.spyOn(console, "error").mockReturnValue(undefined);
    render(<QRScanner onQRScan={vi.fn()} />);

    reader.props?.onError(error);

    expect(consoleError).toHaveBeenCalledWith(error);
    consoleError.mockRestore();
  });

  it("does not log when the reader reports no error", () => {
    const consoleError = vi.spyOn(console, "error").mockReturnValue(undefined);
    render(<QRScanner onQRScan={vi.fn()} />);

    reader.props?.onError(null);

    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
