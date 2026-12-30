import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const deployWorkflowPath = resolve(
  process.cwd(),
  ".github/workflows/deploy.yml",
);
const iosHarnessWorkflowPath = resolve(
  process.cwd(),
  ".github/workflows/ios-native-harness.yml",
);

const expectedConcurrencyBlock = [
  "concurrency:",
  "  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}",
  "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
].join("\n");

describe("GitHub Actions workflow concurrency contract", () => {
  const workflowFiles = [
    { name: "deploy.yml", path: deployWorkflowPath },
    { name: "ios-native-harness.yml", path: iosHarnessWorkflowPath },
  ];

  for (const { name, path } of workflowFiles) {
    it(`cancels superseded PR runs while queuing push runs in ${name}`, () => {
      const workflow = readFileSync(path, "utf8");
      const onIdx = workflow.indexOf("on:");
      const concurrencyIdx = workflow.indexOf(expectedConcurrencyBlock);
      const jobsIdx = workflow.indexOf("jobs:");

      expect(onIdx).toBeGreaterThan(-1);
      expect(concurrencyIdx).toBeGreaterThan(onIdx);
      expect(jobsIdx).toBeGreaterThan(concurrencyIdx);
    });
  }
});

describe("Web deploy workflow atomic release contract", () => {
  const workflow = readFileSync(deployWorkflowPath, "utf8");

  it("does not wipe live /var/www/picsew before uploading", () => {
    expect(workflow).not.toContain("rm -rf /var/www/picsew/*");
  });

  it("uploads build artifacts to an isolated staging directory first", () => {
    const prepareIdx = workflow.indexOf("name: Prepare staging directory");
    const uploadIdx = workflow.indexOf("name: Upload build to staging");
    const promoteIdx = workflow.indexOf(
      "name: Validate and atomically promote release",
    );
    const verifyIdx = workflow.indexOf("name: Verify live deployment");

    expect(prepareIdx).toBeGreaterThan(-1);
    expect(uploadIdx).toBeGreaterThan(prepareIdx);
    expect(promoteIdx).toBeGreaterThan(uploadIdx);
    expect(verifyIdx).toBeGreaterThan(promoteIdx);

    expect(workflow).toContain('target: "/var/www/picsew/.staging"');
  });

  it("validates staged artifacts and swaps the live symlink atomically", () => {
    expect(workflow).toContain('test -f "$STAGE/index.html"');
    expect(workflow).toContain('test -d "$STAGE/assets"');
    expect(workflow).toContain('chmod -R a+rX "$RELEASE_DIR"');
    expect(workflow).toContain('mv -Tf "$NEXT_LINK" "$LIVE"');
    expect(workflow).toContain("tail -n +4");
  });

  it("runs a post-deploy smoke check against index.html and its hashed JS asset", () => {
    expect(workflow).toContain(
      'const siteUrl = "https://picsew.ibotcloud.top"',
    );
    expect(workflow).toContain('<div id="root"></div>');
    expect(workflow).toContain('method: "HEAD"');
  });

  it("gates deployment behind browser-free video checks and multi-browser E2E", () => {
    expect(workflow).toContain("verify-core:");
    expect(workflow).toContain("npm run test:video:gate");
    expect(workflow).toContain("ffmpeg");
    expect(workflow).toContain("verify-browsers:");
    expect(workflow).toContain("project: chromium");
    expect(workflow).toContain("project: firefox");
    expect(workflow).toContain("project: mobile-webkit");
    expect(workflow).toContain(
      'npx playwright test --project=${{ matrix.project }} --grep-invert "\\[video\\]"',
    );
    expect(workflow).toContain("needs: [verify-core, verify-browsers]");
  });

  it("supports optional private video fixtures checkout with strict verification and cleanup", () => {
    expect(workflow).toContain("PRIVATE_FIXTURES_DEPLOY_KEY");
    expect(workflow).toContain("PRIVATE_FIXTURES_TOKEN");
    expect(workflow).toContain("vars.PRIVATE_FIXTURES_REPO");
    expect(workflow).toContain("picsew-private-fixtures");
    expect(workflow).toContain("persist-credentials: false");
    expect(workflow).toContain("PICSEW_REQUIRE_PRIVATE_VIDEOS");
    expect(workflow).toContain(
      "if: always() && steps.private-fixtures-config.outputs.auth_mode != 'none'",
    );
    expect(workflow).toContain("rm -rf .private-fixtures demo5.mp4");
  });
});
