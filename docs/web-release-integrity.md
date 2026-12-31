# Web Release Integrity: SHA-256 Checksums and Build Provenance

## Problem

The web deployment workflow (`.github/workflows/deploy.yml`) previously ran all tests, build, and SSH/SCP deployment steps in a single job without explicit least-privilege `permissions`. After uploading `build/*` to `/var/www/picsew/.staging`, the remote promotion script checked only that `index.html` and `assets/` existed before promoting the release and swapping the live `/var/www/picsew/build` symlink. Corrupted or truncated multi-chunk Vite bundles (`vendor`, `ui-components`, `opencv`) could therefore reach production undetected, and published releases had no cryptographic build provenance attestation.

## Scope

- Web deployment workflow in `.github/workflows/deploy.yml`.
- Workflow contract tests in `src/lib/deploy-workflow.test.ts`.
- iOS release workflows and native app signing are out of scope.

## Design Choices

1. **Least-privilege job isolation**:
   - Set workflow-level default `permissions` to `contents: read`.
   - Keep `Test and Build` (`test-and-build`) running on both `pull_request` and `push` with read-only permissions and all existing checks (`log:check`, `typecheck`, `lint`, `test:unit`, `test:e2e`, `npm run build`).
   - Move push-only publishing and attestation into a dedicated `publish` job (`needs: test-and-build`, gated on `github.event_name == 'push'` and `main`/`master`) that grants only `contents: read`, `id-token: write`, and `attestations: write`.
2. **Deterministic `SHA256SUMS` manifest**:
   - Immediately after `npm run build`, enumerate all files under `build/`, strip the leading `./`, sort with `LC_ALL=C sort`, and compute `sha256sum` into `SHA256SUMS`.
   - Pass `build/` and `SHA256SUMS` to the `publish` job via `actions/upload-artifact@v4` / `actions/download-artifact@v4`.
3. **GitHub build provenance attestation**:
   - In the push-only `publish` job, invoke `actions/attest-build-provenance@v2` over `SHA256SUMS` and `build/**/*`.
4. **Strict remote verification prior to atomic promotion**:
   - Upload `build/*,SHA256SUMS` to `/var/www/picsew/.staging`.
   - Inside `Validate and atomically promote release`, verify `SHA256SUMS` exists and is non-empty, run `sha256sum -c --strict` against `$STAGE`, and compare the sorted manifest file list against the actual staged file list so missing, mismatched, or extra files abort promotion with a non-zero exit code before creating `$RELEASE_DIR` or swapping `$LIVE`.

## Acceptance Criteria

- Default workflow `permissions` is `contents: read`; `id-token: write` and `attestations: write` exist only on the push-only `publish` job.
- `npm run build` is followed by deterministic `SHA256SUMS` generation covering all files under `build/`.
- `publish` invokes `actions/attest-build-provenance` on push to `main` or `master`.
- Remote promotion runs `sha256sum -c --strict` and exact file-set verification before moving `$STAGE` or swapping `$LIVE`.
- `src/lib/deploy-workflow.test.ts` enforces all existing and new workflow contracts.

## Planned Tests

- `npm run test:unit` (including expanded contract tests in `src/lib/deploy-workflow.test.ts`).
- `npm run typecheck`, `npm run lint`, and `npm run build`.
- Local shell verification of deterministic `SHA256SUMS` generation and strict remote check behavior (clean pass, corrupted file fail, missing file fail, extra file fail).
- `node --test scripts/agent/check-improvement-log.test.mjs` and `npm run log:check`.
