import { beforeEach, describe, expect, it, vi } from "vitest";
import { Connect } from "@/components/screens/Connect";
import { renderWithRouter, screen } from "@/tests/test.utils";
import userEvent from "@testing-library/user-event";

const { trackMock, mockOnConnect } = vi.hoisted(() => ({
  trackMock: vi.fn(),
  mockOnConnect: vi.fn(),
}));

vi.mock("@/hooks/useAnalytics", () => ({
  default: () => ({ page: vi.fn(), track: trackMock }),
}));

vi.mock("@/hooks/useConnect", () => ({
  useConnect: () => ({ onConnect: mockOnConnect }),
}));

vi.mock("@/components/QRScanner", () => ({
  QRScanner: ({ onQRScan }: { onQRScan: (data: string) => void }) => (
    <input
      data-testid="qr-scanner"
      onChange={(e) => onQRScan(e.target.value)}
    />
  ),
}));

const wcUri =
  "wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?relay-protocol=irn&symKey=587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303";

describe("Connect Screen", () => {
  beforeEach(() => {
    trackMock.mockClear();
    mockOnConnect.mockReset();
    mockOnConnect.mockResolvedValue(undefined);
  });

  it("Page should appears", async () => {
    await renderWithRouter(() => <Connect />, "/connect");
    const scan = await screen.findByTestId("scan-button");
    const input = await screen.findByTestId("input-uri");
    const connectButton = await screen.findByTestId("connect-button");
    expect(scan).toBeInTheDocument();
    expect(input).toBeInTheDocument();
    expect(connectButton).toBeInTheDocument();
  });

  // TODO update to use router and params to check this
  it("Page should appears with Connect button and on click triggers action", async () => {
    const url = "https://jestjs.io/docs/jest-object";
    await renderWithRouter(() => <Connect />, "/connect");
    const user = userEvent.setup();
    const connect = await screen.findByTestId("connect-button");
    const input = await screen.findByTestId("input-uri");
    await user.type(input, url);

    expect(connect).toBeInTheDocument();
    expect(input).toHaveValue(url);
    await user.click(connect);
  });

  it("disables connect button when input is empty", async () => {
    await renderWithRouter(() => <Connect />, "/connect");
    const connectButton = await screen.findByRole("button", {
      name: /connect.cta/,
    });

    expect(connectButton).toBeDisabled();
  });

  it("tracks the WC-Connect URI button on the Connect page when connecting a valid URI", async () => {
    await renderWithRouter(() => <Connect />, "/connect");
    const user = userEvent.setup();
    const input = await screen.findByTestId("input-uri");
    await user.type(input, "https://jestjs.io/docs/jest-object");
    await user.click(await screen.findByTestId("connect-button"));

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith("button_clicked", {
      button: "WC-Connect URI",
      page: "Connect",
    });
  });

  it("does not track the connect button when the URI is invalid", async () => {
    await renderWithRouter(() => <Connect />, "/connect");
    const user = userEvent.setup();
    const input = await screen.findByTestId("input-uri");
    await user.type(input, "not a uri");
    await user.click(await screen.findByTestId("connect-button"));

    expect(await screen.findByText("error.invalidUri")).toBeInTheDocument();
    expect(trackMock).not.toHaveBeenCalled();
  });

  it("connects with the paste entry when the uri is submitted", async () => {
    await renderWithRouter(() => <Connect />, "/connect");
    const user = userEvent.setup();
    await user.type(await screen.findByTestId("input-uri"), wcUri);

    await user.click(await screen.findByTestId("connect-button"));

    expect(mockOnConnect).toHaveBeenCalledWith(new URL(wcUri), "paste");
  });

  it.each([
    ["a WalletConnect uri", wcUri],
    [
      "a Ledger Wallet wrapped uri",
      `ledgerlive:////wc?uri=${encodeURIComponent(wcUri)}`,
    ],
  ])("connects with the scan entry when scanning %s", async (_, data) => {
    await renderWithRouter(() => <Connect mode="scan" />, "/connect");
    const user = userEvent.setup();
    await user.click(await screen.findByTestId("qr-scanner"));

    await user.paste(data);

    expect(mockOnConnect).toHaveBeenCalledWith(new URL(wcUri), "scan");
  });

  it.each([
    ["an unknown protocol", "https://example.com"],
    ["a Ledger Wallet uri without the wc path", "ledgerlive://other?uri=x"],
    ["an invalid url", "not a url"],
  ])("does not connect when scanning %s", async (_, data) => {
    await renderWithRouter(() => <Connect mode="scan" />, "/connect");
    const user = userEvent.setup();
    await user.click(await screen.findByTestId("qr-scanner"));

    await user.paste(data);

    expect(mockOnConnect).not.toHaveBeenCalled();
  });

  it("tracks the WC-Back button on the Connect page when going back", async () => {
    await renderWithRouter(() => <Connect />, "/connect");
    const user = userEvent.setup();
    const title = await screen.findByText("connect.title");
    const backButton = title.previousElementSibling as HTMLElement;
    await user.click(backButton);

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith("button_clicked", {
      button: "WC-Back",
      page: "Connect",
    });
  });
});
