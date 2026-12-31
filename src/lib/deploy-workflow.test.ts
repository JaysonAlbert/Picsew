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

  it("defaults workflow permissions to contents: read and scopes write permissions to the push-only publish job", () => {
    const jobsIdx = workflow.indexOf("\njobs:\n");
    expect(jobsIdx).toBeGreaterThan(-1);

    const topLevel = workflow.slice(0, jobsIdx);
    expect(topLevel).toMatch(/permissions:\s*\n\s+contents:\s*read/);
    expect(topLevel).not.toContain("id-token: write");
    expect(topLevel).not.toContain("attestations: write");

    const publishJobIdx = workflow.indexOf("\n  publish:\n");
    expect(publishJobIdx).toBeGreaterThan(jobsIdx);

    const prePublishJobs = workflow.slice(jobsIdx, publishJobIdx);
    const publishJob = workflow.slice(publishJobIdx);

    expect(prePublishJobs).not.toContain("id-token: write");
    expect(prePublishJobs).not.toContain("attestations: write");
    expect(prePublishJobs).not.toContain("actions/attest-build-provenance");

    expect(publishJob).toContain("needs: deploy");
    expect(publishJob).toMatch(
      /if:\s*github\.event_name == 'push' && \(github\.ref == 'refs\/heads\/main' \|\| github\.ref == 'refs\/heads\/master'\)/,
    );
    expect(publishJob).toMatch(
      /permissions:\s*\n\s+contents:\s*read\s*\n\s+id-token:\s*write\s*\n\s+attestations:\s*write/,
    );
  });

  it("generates a deterministic SHA256SUMS manifest immediately after npm run build", () => {
    const buildIdx = workflow.indexOf("run: npm run build");
    const manifestIdx = workflow.indexOf(
      "name: Generate SHA-256 release manifest",
    );
    const uploadArtifactIdx = workflow.indexOf("name: Upload release artifact");

    expect(buildIdx).toBeGreaterThan(-1);
    expect(manifestIdx).toBeGreaterThan(buildIdx);
    expect(uploadArtifactIdx).toBeGreaterThan(manifestIdx);

    const manifestStep = workflow.slice(manifestIdx, uploadArtifactIdx);
    expect(manifestStep).toContain("cd build");
    expect(manifestStep).toContain("LC_ALL=C sort");
    expect(manifestStep).toContain('sha256sum "$file"');
    expect(manifestStep).toContain("> SHA256SUMS");
    expect(manifestStep).toContain("test -s SHA256SUMS");
  });

  it("emits a GitHub build provenance attestation in the push-only publish job", () => {
    const publishJobIdx = workflow.indexOf("\n  publish:\n");
    expect(publishJobIdx).toBeGreaterThan(-1);

    const publishJob = workflow.slice(publishJobIdx);
    const attestIdx = publishJob.indexOf(
      "uses: actions/attest-build-provenance",
    );
    const prepareIdx = publishJob.indexOf("name: Prepare staging directory");

    expect(attestIdx).toBeGreaterThan(-1);
    expect(prepareIdx).toBeGreaterThan(attestIdx);
    expect(publishJob).toContain("subject-path:");
    expect(publishJob).toContain("SHA256SUMS");
    expect(publishJob).toContain("build/**/*");
  });

  it("uploads SHA256SUMS to staging and verifies checksums and exact file set before promoting", () => {
    expect(workflow).toContain('source: "build/*,SHA256SUMS"');

    const promoteIdx = workflow.indexOf(
      "name: Validate and atomically promote release",
    );
    const verifyIdx = workflow.indexOf("name: Verify live deployment");
    expect(promoteIdx).toBeGreaterThan(-1);
    expect(verifyIdx).toBeGreaterThan(promoteIdx);

    const promoteStep = workflow.slice(promoteIdx, verifyIdx);
    const shaCheckIdx = promoteStep.indexOf(
      'sha256sum -c --strict "$MANIFEST"',
    );
    const fileSetCheckIdx = promoteStep.indexOf(
      'if [ "$EXPECTED_FILES" != "$ACTUAL_FILES" ]; then',
    );
    const moveStageIdx = promoteStep.indexOf('mv "$STAGE" "$RELEASE_DIR"');
    const swapLinkIdx = promoteStep.indexOf('mv -Tf "$NEXT_LINK" "$LIVE"');

    expect(shaCheckIdx).toBeGreaterThan(-1);
    expect(fileSetCheckIdx).toBeGreaterThan(shaCheckIdx);
    expect(moveStageIdx).toBeGreaterThan(fileSetCheckIdx);
    expect(swapLinkIdx).toBeGreaterThan(moveStageIdx);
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

describe("Web deploy workflow Playwright browser cache contract", () => {
  const workflow = readFileSync(deployWorkflowPath, "utf8");
  const verifyBrowsersStart = workflow.indexOf("  verify-browsers:");
  const deployStart = workflow.indexOf("  deploy:");
  const verifyBrowsersJob = workflow.slice(verifyBrowsersStart, deployStart);

  it("reads the locked @playwright/test version from package-lock.json into GITHUB_OUTPUT", () => {
    expect(verifyBrowsersStart).toBeGreaterThan(-1);
    expect(deployStart).toBeGreaterThan(verifyBrowsersStart);

    const installDepsIdx = verifyBrowsersJob.indexOf(
      "name: Install dependencies",
    );
    const readVersionIdx = verifyBrowsersJob.indexOf(
      "name: Read Playwright version",
    );
    const cacheIdx = verifyBrowsersJob.indexOf(
      "name: Cache Playwright browser (${{ matrix.install }})",
    );

    expect(installDepsIdx).toBeGreaterThan(-1);
    expect(readVersionIdx).toBeGreaterThan(installDepsIdx);
    expect(cacheIdx).toBeGreaterThan(readVersionIdx);

    expect(verifyBrowsersJob).toContain("id: playwright-version");
    expect(verifyBrowsersJob).toContain("package-lock.json");
    expect(verifyBrowsersJob).toContain("node_modules/@playwright/test");
    expect(verifyBrowsersJob).toContain(
      'echo "version=$VERSION" >> "$GITHUB_OUTPUT"',
    );
  });

  it("caches ~/.cache/ms-playwright with actions/cache@v4 using an exact OS, browser, and Playwright version key", () => {
    expect(verifyBrowsersJob).toContain("id: playwright-cache");
    expect(verifyBrowsersJob).toContain("uses: actions/cache@v4");
    expect(verifyBrowsersJob).toContain("path: ~/.cache/ms-playwright");
    expect(verifyBrowsersJob).toContain(
      "key: playwright-${{ runner.os }}-${{ matrix.install }}-${{ steps.playwright-version.outputs.version }}",
    );
    expect(verifyBrowsersJob).not.toContain("restore-keys:");
  });

  it("splits browser installation between cache miss (install --with-deps) and cache hit (install-deps)", () => {
    const cacheIdx = verifyBrowsersJob.indexOf(
      "name: Cache Playwright browser (${{ matrix.install }})",
    );
    const missIdx = verifyBrowsersJob.indexOf(
      "name: Install Playwright browser (${{ matrix.install }})",
    );
    const hitIdx = verifyBrowsersJob.indexOf(
      "name: Install Playwright OS dependencies (${{ matrix.install }})",
    );
    const e2eIdx = verifyBrowsersJob.indexOf(
      "name: Run browser E2E tests (${{ matrix.project }})",
    );

    expect(missIdx).toBeGreaterThan(cacheIdx);
    expect(hitIdx).toBeGreaterThan(missIdx);
    expect(e2eIdx).toBeGreaterThan(hitIdx);

    expect(verifyBrowsersJob).toContain(
      "if: steps.playwright-cache.outputs.cache-hit != 'true'",
    );
    expect(verifyBrowsersJob).toContain(
      "run: npx playwright install --with-deps ${{ matrix.install }}",
    );
    expect(verifyBrowsersJob).toContain(
      "if: steps.playwright-cache.outputs.cache-hit == 'true'",
    );
    expect(verifyBrowsersJob).toContain(
      "run: npx playwright install-deps ${{ matrix.install }}",
    );
  });
});
