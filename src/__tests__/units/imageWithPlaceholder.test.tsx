import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@/tests/test.utils";
import { ImageWithPlaceholder } from "@/components/atoms/images/ImageWithPlaceholder";

describe("ImageWithPlaceholder", () => {
  it("shows the placeholder when the image fails to load, and resets on new icon", () => {
    const { rerender } = render(
      <ImageWithPlaceholder icon="https://example.com/dead.png" />,
    );
    fireEvent.error(screen.getByAltText("Picture of the proposer"));
    expect(screen.queryByAltText("Picture of the proposer")).toBeNull();

    rerender(<ImageWithPlaceholder icon="https://example.com/ok.png" />);
    expect(screen.getByAltText("Picture of the proposer")).toBeTruthy();
  });
});
