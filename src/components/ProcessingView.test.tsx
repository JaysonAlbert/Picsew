import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProcessingView } from "./ProcessingView";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe("ProcessingView", () => {
  it("renders the simplified processing stage", () => {
    const markup = renderToStaticMarkup(<ProcessingView progress={64} />);

    expect(markup).toContain('data-testid="processing-stage-card"');
    expect(markup).toContain('role="progressbar"');
    expect(markup).toContain('aria-valuenow="64"');
    expect(markup).toContain("product-progress-stop");
    expect(markup).toContain("product-seg-bar");
    expect(markup.match(/class="product-seg-pill/g)).toHaveLength(4);
    expect(markup).toContain("processing.milestones.select");
    expect(markup).toContain("processing.title");
    expect(markup).toContain("processing.keepOpen");
    expect(markup).not.toContain("processing.cancel");
  });

  it("renders a cancel button when onCancel is provided", () => {
    const markup = renderToStaticMarkup(
      <ProcessingView progress={42} onCancel={() => undefined} />,
    );

    expect(markup).toContain("processing.cancel");
    expect(markup).toContain("product-processing-cancel");
  });
});
