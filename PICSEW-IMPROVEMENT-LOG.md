# Picsew 改进日志

按[记录模板](docs/templates/picsew-improvement-log.md)在末尾追加。检索问题、尝试、文件或 PR 可用 `git grep -n -F '关键词' -- PICSEW-IMPROVEMENT-LOG.md`。

## 2026-12-24 · web-scroll-01 · 历史补记

- 问题与原因 — `web-scroll`。两段停顿录屏的半透明工具栏触发外部变化过滤，五个候选各只留下两个和一个。首尾直接匹配只有 0.134，连续正文匹配均超过 0.91。旧 demo 的段间留白割裂运动区域，demo2 快滑时中心条带失去重叠。放宽全局阈值也会放过切屏，因此选择逐段验证。
- 预期 — 依据[当时的设计与测量](docs/features/web-scroll-continuity.md)恢复正文顺序和末屏，保留对无关尾帧的拒绝。各次尝试的事前数值预测未单独留存。
- 环境 — PR #60，基线 `557e374`，候选 `6bdfa66`，macOS 本地 Chrome、两段 HEVC 和既有样本。
- 实际改动 — `src/lib/picsew.ts` 扩展断裂滚动区，快滑时改用下方条带并保留中间帧。仅当逐段正向重叠可靠时恢复被过滤的中段或尾段。`src/lib/scroll-continuity.test.ts` 覆盖停顿、快滑和切屏。
- 结果与证据 — 两段输出高度 2991 → 5918、2622 → 5878，正文取样和末屏通过。demo 和 demo2 高度分别从 2622、3469 恢复至 5004、11842。右侧滚动指示条仍可能分段。详见上方测量文档。

## 2026-12-24 · web-seek-01 · 历史补记

- 问题与原因 — `web-seek`。首次完整提交检查中 WebKit 的五项文档测试全部失败。同一文件间歇返回透明首帧，外部变化率从 0% 变为 100%。仅等 seeked 事件无法保证画布已有画面。
- 预期 — 按已记录的故障分析，空画布应重读，真实黑帧应保留。原始重复次数预测未知。
- 环境 — PR #60 的中间工作区至 `6bdfa66`，Playwright mobile-webkit。
- 实际改动 — `src/lib/picsew.ts` 检查透明度并有限次重绘、重新定位，耗尽重试则报错。`src/lib/scroll-continuity.test.ts` 增加首帧透明用例。
- 结果与证据 — WebKit 五项各复跑三次，15/15 通过。仅覆盖测试环境，未在所有设备验证。

## 2026-12-24 · video-gate-01 · 历史补记

- 问题与原因 — `video-gate`。旧检查允许有图但缺段的结果通过，选帧数也无法证明正文连续。提交和合并前需要核对全部留存样本。
- 预期 — 根据原验收要求，缺文件、漏跑、跳过、失败都应阻止交付。原始单项预测未留存。
- 环境 — `557e374` 至 `6bdfa66`，PR #60，本地 Chrome、Chromium 和 WebKit，私有样本只在本地使用。
- 实际改动 — `e2e/video-fixtures.ts` 和 `fixtures/recordings/README.md` 登记样本。`e2e/algorithm-recordings.spec.ts`、`e2e/floating-overlay.spec.ts`、`e2e/picsew.spec.ts` 更新验收。`e2e/video-gate-reporter.ts`、`playwright.config.ts`、`package.json`、`.husky/pre-commit` 和 `AGENTS.md` 统一提交与合并检查。
- 结果与证据 — `npm run test:video:gate` 两次各 21 个文件、28 项通过，十张实录输出两轮逐字节一致，故意缩小范围的运行被拒绝。部分旧实录只校验尺寸，仍需加强中段内容检查。

## 2026-12-24 · change-reasons-01 · 改动前

- 问题与原因 — `change-reasons`。PR #60 的诊断、失败尝试和复测分散在设计文档与 PR 中。为让下一次改动能查到选择理由和证据，将追加式日志、模板和校验接入原有提交与 PR 检查。
- 预期 — 暂存内容或 PR 差异缺少本次记录、只补历史、改写旧记录、重复编号、缺字段或遗漏文件均应失败。完整配对记录通过。保留视频检查。
- 环境 — 基线 `6bdfa66`，本地 Node 和隔离 Git 索引测试，再运行项目检查和全量视频回归。

## 2026-12-24 · change-reasons-01 · 评估后

- 实际改动 — 基于 `6bdfa66` 的 PR #60 工作区。`AGENTS.md` 和 `docs/templates/picsew-improvement-log.md` 规定事前记录、事后评估和历史补记。`scripts/agent/check-improvement-log.mjs` 通过 `package.json`、`.husky/pre-commit` 和 `.github/workflows/deploy.yml` 检查暂存区与 PR 提交。`scripts/agent/check-improvement-log.test.mjs` 用隔离 Git 仓库验证。
- 结果与证据 — 只暂存改动前记录时，`npm run log:check -- --staged` 拒绝缺少评估的提交。Node 测试 3/3 通过，覆盖漏记、漏路径、改写、重复、历史补记及真实提交差异。首次 lint 发现测试使用未导入的 URL，修正后 `npm run check` 零错误、7 条警告，`npm run test:unit` 71/71 通过，`npm run build` 成功并有体积警告。提交及合并前的全量视频结果随候选提交附在 PR。结构检查无法判断证据真实性，需人工核对。
