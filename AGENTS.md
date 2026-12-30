# AGENTS

## Development Workflow

All feature work, bug fixes, and meaningful product changes in this repository should follow this order:

1. Document first.
2. Implement second.
3. Test before handoff.

## Documentation First

- Create or update a document in `docs/` before changing production code.
- The document should describe the problem, scope, design choice, acceptance criteria, and planned tests.
- If the scope changes during development, update the document before or alongside the code change.

## Change Rationale Log

- Before every change, including tests, docs, tooling and configuration, search [the improvement log](PICSEW-IMPROVEMENT-LOG.md) for the issue, paths and past attempts. Follow the [template](docs/templates/picsew-improvement-log.md). Append the reason, alternatives, expected outcome, baseline and evaluation plan before editing. Keep the issue ID and give each attempt a new ID.
- After evaluation, append the actual changes, paths, observed outcomes, evidence and remaining risks with the same attempt ID. Keep failures, rejected approaches and corrections. Mark past work as historical and leave unknown predictions unknown. Preserve existing entries. Keep private inputs and images local.
- Every commit must include its own record. Run `npm run log:check -- --staged` before committing. For review and before merging or enabling auto-merge, run `npm run log:check -- --base origin/main --head HEAD` against the actual target and candidate. Missing coverage or edited history blocks delivery. Check the reasoning and evidence manually as well. Historical notes cannot satisfy a new change.

## Testing Is Required

- Every completed feature or bug fix must be tested before it is considered done.
- Prefer the smallest useful automated test that proves the user-facing behavior.
- When the change affects UI flows, add or update an end-to-end or interaction test.
- When the change affects core logic, add or update unit tests.
- If a test cannot be run, call that out clearly in the final handoff.

## Mandatory Video Regression Gate

- Before every commit, run the browser-free `npm run test:video:gate` (Vitest + Node + FFmpeg + real OpenCV.js WASM) on the exact proposed code. The Husky pre-commit hook runs it automatically. Before merging a PR/MR or enabling auto-merge, verify both `verify-core` (including `npm run test:video:gate` on all committed public videos including HEVC) and the multi-browser CI matrix (`chromium`, `firefox`, `mobile-webkit`) pass on the target/candidate merge result.
- Every retained video must pass, including `demo.MP4`, `demo1`–`demo4`, `test-video`, all local private recordings present on the developer machine (`demo5.mp4` and `fixtures/recordings/*`, enforceable with `PICSEW_REQUIRE_PRIVATE_VIDEOS=1`), both codecs of the synthetic overlay fixtures, and the orientation fixture. Register new videos with content assertions when adding them.
- Exercise the default V1 and explicit Web V2 on every scrolling input. Require independent document coverage for each, exact synthetic source checks, and explicit rejection of ambiguous or missing overlap. Check the static orientation control separately. Use `npm run test:video:gate:browser` / `npm run test:video:compare` for isolated browser timing and peak memory comparisons when evaluating algorithm promotion. Keep V1 as the default until a separate promotion decision.
- Missing fixtures, missing `ffmpeg`/`ffprobe`, skipped tests, errors, and failures block commit, push, and merge. Never bypass the hook, narrow the list, substitute smoke tests, or loosen expected results to pass. Investigate discrepancies against the original video.
- Keep private recordings and output images out of the public repository and workflow artifacts. When `PRIVATE_FIXTURES_DEPLOY_KEY` or `PRIVATE_FIXTURES_TOKEN` is configured in CI, `verify-core` checks out the private fixtures repo with `persist-credentials: false`, enforces `PICSEW_REQUIRE_PRIVATE_VIDEOS=1`, and removes all private files before job exit. Otherwise (for example, external fork PRs), public CI verifies all committed public videos and multi-browser UI flows, and machines holding private recordings must still pass `npm run test:video:gate` with those local files included. Record the command, tested revision, and results in the PR/MR.

## Definition Of Done

- Documentation and the change rationale log are updated.
- Code is implemented.
- Relevant tests are added or updated.
- Relevant tests are run locally.
- Any known limitations or follow-up risks are stated explicitly.

## Git Delivery Workflow

- For follow-up feature work and bug fixes, if the relevant local validation passes, Codex should proactively finish the delivery flow without waiting for an extra prompt.
- The default validation gate is:
  - `lint` has no errors.
  - Relevant tests, the change rationale check and the mandatory video regression gate pass.
  - Any required type checks or builds pass.
- After the validation gate is satisfied, Codex should:
  1. Commit the changes.
  2. Push the working branch.
  3. Open a PR/MR.
  4. Enable auto-merge when the repository settings allow it.
- If validation is not clean, Codex should stop before delivery and report the blocker clearly.

## Branch Scope

- Start new work from the latest `main`.
- Keep each branch focused on one concern only:
  - one feature
  - one bug fix
  - one infra or config cleanup
- Do not mix unrelated UI, native config, analytics, and processing changes in the same delivery branch unless they are directly coupled.

## Web And iOS Product Rule

- Treat Picsew as one product with two surfaces: Web and iOS.
- Shared product decisions should consider the full upload -> processing -> preview journey, not just one screen in isolation.
- When changing shared mobile UI structure, review all three primary screens for consistency before handoff.
- The web surface remains online in maintenance mode, while the long-term product investment shifts to the native iOS app.

## Repository Structure Rule

- The current root-based web app remains the live implementation until a documented migration phase intentionally moves it.
- New native iOS product work should target `apps/ios-native/`.
- Treat `apps/web/`, `apps/ios-native/`, `reference/`, `fixtures/`, and `infra/` as the target-state structure even while the root layout is transitional.
- Do not perform large directory moves that affect build or deploy paths without a dedicated migration document and validation plan.

## iOS Project Rules

- The `ios/` directory is source code and should remain in git.
- Build output, generated artifacts, and machine-local state should stay ignored.
- Do not remove the iOS project from version control just because Capacitor generated the initial shell.
- When changing iOS project configuration or native code, run a simulator build validation before handoff.
- Treat the root `ios/` directory as transitional during the native migration until `apps/ios-native/` becomes the active app path.
- New native foundation code should land in `apps/ios-native/Packages/` or `apps/ios-native/PicsewApp/`, not inside the transitional Capacitor shell unless the task is explicitly maintaining that shell.

## Native iOS Agent Harness Rule

- Native iOS work should start by running `npm run ios:harness:init` from the repository root.
- Native iOS work should use `agent/ios-feature-ledger.json` as the default machine-readable work index unless a newer approved replacement is documented.
- Before handoff, native iOS work should run `npm run ios:harness:smoke`.
- If `npm run ios:harness:smoke` cannot complete because a required local tool is unavailable, call out the exact skipped step and blocker in the final handoff.

## Algorithm Parity Rule

- During the native iOS migration, preserve the logical behavior of the current TypeScript algorithm unless a separate approved design explicitly changes it.
- Use the reference implementation under `src/lib/` as the migration baseline until it is formally relocated into `reference/web-algorithm/`.
- Before accepting a native algorithm rewrite, add or update parity fixtures that cover the relevant pipeline stage.
- Keep performance optimizations and algorithm behavior changes as separate deliveries whenever possible.

## Native Module Rule

- Keep reusable native logic in local Swift packages whenever practical:
  - `PicsewAlgorithm`
  - `PicsewMedia`
  - `PicsewDesignSystem`
  - `PicsewAppCore`
- Keep app-only composition, routing, and feature wiring under `apps/ios-native/PicsewApp/`.
- Keep app-facing native processing orchestration in `PicsewAppCore` instead of rebuilding pipeline order inside SwiftUI features.
- Do not collapse algorithm, media, and design system concerns into one package just for convenience.

## Local Config And Secrets

- Never commit machine-local Apple signing data or other account-specific identifiers directly into shared project settings when a local config override can be used.
- Prefer committed shared config plus ignored local override files.
- Every ignored local config should have a committed example template when practical.
- If Xcode writes local signing metadata back into `project.pbxproj`, move it into local config or revert it before merge.

## Release And App Identity Rules

- Keep iOS app display name, bundle identifier, marketing version, and build number in committed shared `xcconfig`, not as ad hoc Xcode-only edits.
- Keep local signing overrides separate from shared release metadata.
- When preparing an iOS release, update the committed release metadata intentionally and review it as part of the PR diff.
- Follow `docs/ios-release-checklist.md` for iOS release prep and validation.
- For App Store Connect / TestFlight operations, first read `docs/app-store-connect-operations.md` for the existing xcodebuild/npm commands, protected API-key configuration, Node.js REST API recipe, and internal/external testing rules. If release scripts are missing, check the working-copy version before searching for another CLI or MCP.

## UI Design Rules

- Web and native iOS must share the product visual language, information hierarchy, action meanings, and upload -> processing -> preview structure defined in `docs/product-ui-guidelines.md`. Adapt layouts and controls to each platform while preserving this shared design.
- Prefer one main stage card and one primary action area per screen.
- Remove redundant helper cards before adding new ones.
- Keep copy concise and let hierarchy do the work.
- UI redesign work should document the intended shell, stage, and action structure before implementation.

## Validation Additions

- Shared UI changes should include the smallest useful regression test for the affected screen structure.
- iOS project or signing changes should include an `xcodebuild` simulator verification when feasible.
- Native iOS pull requests should keep the repository-owned iOS harness workflow green.
- If validation is skipped because a tool is unavailable, call that out explicitly in the handoff.

## Project Task Management (Feishu Bitable)

- **Migrated on 2026-12-13**: Task tracking has been migrated from Linear (`P-ONI-30`, kept read-only for history) to the Feishu Bitable **[个人项目与任务管理](https://pcnpxvtjfa9d.feishu.cn/base/Y9OvbUBBrahiJosTRBbcDZj7nLe)** (`base_token: Y9OvbUBBrahiJosTRBbcDZj7nLe`).
- **Table & Filter Coordinates**:
  - `任务总表` (`tblcBGx9cEMwCXhu`): filter `所属项目 = Picsew`, linked to `项目总览` (`tbl7hkEeiEj0eMBV`) record `reczz28kztc5N0Ou`.
  - Historical Linear IDs (`ONI-xxx`) are preserved in the `原 Linear 编号` field.
- Use `lark-cli base` (`--as user`, following the `lark` skill; local fallback path `C:/Users/jaysonalbert/AppData/Roaming/npm/lark-cli.ps1`) to read or update tasks. Code, tests, and App Store Connect evidence remain the source of truth for implementation status.
