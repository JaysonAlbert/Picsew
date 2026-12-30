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
    expect(markup).not.toContain('data-testid="processing-cancel-button"');
  });

  it("renders a cancel button when onCancel is provided and reflects isCancelling state", () => {
    const idleMarkup = renderToStaticMarkup(
      <ProcessingView progress={42} onCancel={() => undefined} />,
    );
    expect(idleMarkup).toContain('data-testid="processing-cancel-button"');
    expect(idleMarkup).toContain("processing.cancel");
    expect(idleMarkup).not.toContain('disabled=""');

    const cancellingMarkup = renderToStaticMarkup(
      <ProcessingView progress={42} onCancel={() => undefined} isCancelling />,
    );
    expect(cancellingMarkup).toContain("processing.cancelling");
    expect(cancellingMarkup).toContain('disabled=""');
  });
});
