import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
} from "@playwright/test/reporter";
import { retainedVideos } from "./video-fixtures";

export default class VideoGateReporter implements Reporter {
  private suite!: Suite;
  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
  }
  onEnd(result: FullResult) {
    const files = retainedVideos();
    const missing = new Set(
      [...files].flatMap((name) =>
        name === "fixtures/media-orientation/red-top-blue-bottom.mp4"
          ? ["orientation:" + name]
          : ["v1:" + name, "v2:" + name],
      ),
    );
    const tests = this.suite.allTests();
    const count = files.size;
    for (const test of tests) {
      if (test.results.length !== 1 || test.results[0]?.status !== "passed") {
        console.error("Required video test did not pass:", test.title);
        return Promise.resolve({ status: "failed" as const });
      }
      for (const { type, description } of test.annotations) {
        if (description) missing.delete(type + ":" + description);
      }
    }
    if (missing.size || result.status !== "passed") {
      console.error("Video gate failed. Unverified recordings:", [...missing]);
      return Promise.resolve({ status: "failed" as const });
    }
    console.log(
      `Verified all ${count} retained videos across ${tests.length} tests.`,
    );
    return Promise.resolve({ status: "passed" as const });
  }
}
