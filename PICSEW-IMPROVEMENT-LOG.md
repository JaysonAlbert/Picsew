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

## 2026-12-24 · web-scroll-02 · 改动前

- 问题与原因 — `web-scroll`。上次修复后仍会把低分跳帧和高分重复列表拼成短图，固定 480 帧还会截断长录屏。单一分数不能证明位置唯一。拟保留现有 Web 默认路径，在显式选用 V2 时先验证整段轨迹，再按文档位置组装。扩充真实录屏内容校验、压力测试和性能对照。
- 预期 — 能恢复的快滑、回看、反向及长录屏逐行还原，证据不足时报错。两版必须通过所有留存视频的正文、首尾和尺寸检查。记录可比的耗时与内存，不预判性能提升，不自动切换。
- 环境 — PR #60 的 `eb2f63d`，本机 Chrome、Chromium、WebKit 和真实 OpenCV.js。先用固定种子文档复现旧版失败。对全部实录、合成和方向视频执行双版本检查，至少两轮本地比较。

## 2026-12-24 · web-scroll-02 · 评估后

- 实际改动 — 基于 `eb2f63d` 的本地评审工作区，见 [#61](https://github.com/JaysonAlbert/Picsew/issues/61)。`docs/features/web-algorithm-v2.md` 和 `src/App.tsx` 定义 Web 显式入口。`src/lib/scroll-trajectory.ts` 与 `src/lib/picsew.ts` 实现轨迹估计、补帧、覆盖排序与接缝复核。`src/lib/scroll-v2.test.ts` 验证合成像素。`e2e/document-coverage.ts`、`e2e/algorithm-recordings.spec.ts`、`e2e/floating-overlay.spec.ts` 和 `e2e/video-gate-reporter.ts` 核对两版留存样本。`e2e/video-comparison.ts` 和 `package.json` 提供独立浏览器对照。
- 结果与证据 — V1 在 12 个压力场景中失败 8 项，V2 通过 12 项。选帧边界试验令 demo3 多一行，取消额外的半屏偏移量后恢复原要求。浏览器关闭卡住和进程识别异常的试验不计入统计。先用 `PICSEW_VIDEO_REVERSE=1 npm run test:video:compare` 完成 20 个动态视频的比较，方向片新增检查因交界混色失败。保留首尾纯色标准，单独验证交界两行的颜色方向与对比度。随后 `npm run test:video:compare` 覆盖 21 个视频，48 项通过、0 跳过。40 组动态输出跨轮逐字节一致。另用 5 个等高缺段反例验证全部被拦截。单元 83 项通过，类型检查和构建通过。Chrome 十段实录平均 7.53 → 7.78 秒，平均峰值 RSS 1786 → 1701 MiB。WebKit 进程树未必包含全部系统进程。保持 V1 默认，待评审。

## 2026-12-24 · web-scroll-03 · 改动前

- 问题与原因 — `web-scroll`。#61 评审版在十段实录上平均慢约 3.3%。对 demo4 分段计时，行特征提取约 877 ms，原分辨率接缝搜索约 4801 ms，组装两遍取帧共 77 次。V2 已有位置预测，仍复用 V1 的全窗搜索和两遍解码。拟按预测约束原图校验并同步复制，保留现有采样密度和置信度要求。
- 预期 — 同一关键帧只在组装时读取一次，输出与评审版一致。若限窗影响接缝可靠性则撤回限窗。默认 V1 不变。
- 环境 — 同一 Web 工作区、OpenCV.js、Chrome。本地记录取帧次数、模板匹配和汇总开销，先验证重复读取测试能失败，再逐行验证压力输入、双向运行全部视频并核对 PNG、时间和进程树 RSS。

## 2026-12-24 · web-scroll-03 · 评估后

- 实际改动 — 在 #61 的本地评审版上更新 `docs/features/web-algorithm-v2.md` 和 `AGENTS.md` 的对照要求。`src/lib/picsew.ts` 在原容差内按轨迹预测限窗，V2 在一遍取帧内验证并复制，提前释放行特征。共用合成器直接复制有效区域，复用末帧页脚并释放临时矩阵。V1 仍按原规则全窗搜索和两遍组装。`src/lib/scroll-v2.test.ts` 检查重复读取和重放冲突。
- 结果与证据 — 优化前同一时间点最多读取 4 次，新增测试失败，改后最多 2 次（分析和组装各一次）。原图重放偏移 30 行时拒绝输出。Chrome 单次分段采样中 demo4 取帧 77 → 38 次，原图匹配 4.80 → 1.45 秒，处理 18.16 → 13.44 秒，demo2 处理 5.42 → 4.26 秒。短合成片未见稳定收益。初次类型检查发现两处 Mat 释放后置空的类型错误，显式标注后 `npm run check` 零错误、7 条原有警告。`npm run test:unit` 85 项和日志测试 3 项通过，`npm run build` 通过并提示包体积。分段试验不能代表整体表现，完整双向比较和候选提交见 PR。真实手机和未知录屏仍需验证。

## 2026-12-24 · web-scroll-04 · 改动前

- 问题与原因 — `web-scroll`。候选 `9bfa091` 两轮全量通过，Chrome 十段实录 V1 / V2 平均 7.66 / 6.89 秒，平均峰值 RSS 1714 / 1626 MiB。两段 V2 始终偏慢，单独复测发现只有 4–5 个关键帧，合成提速有限。两版共用的悬浮层检测逐像素获取 OpenCV 数据视图，占用约 2 秒。临时浏览器试验中复用视图后约 0.1 秒。
- 预期 — 在同一个同步检测调用内每个采样帧只获取一次数据视图，保持相同投票、阈值、输出和默认入口。两版一起优化，避免对照偏差。
- 环境 — 同一台 Mac、同一批视频。先验证数据读取次数与识别结果，再在新候选上双向全量复测，逐个比对评审版 PNG。

## 2026-12-24 · web-scroll-04 · 评估后

- 实际改动 — 基于 `9bfa091`，在 `docs/features/web-algorithm-v2.md` 记录同步访问约束。`src/lib/floating-overlays.ts` 只在同步检测期间持有选中帧的视图，不复制像素，不跨调用保存。`src/lib/floating-overlays.test.ts` 同时验证读取次数和区域结果。
- 结果与证据 — 首次单测每个样本读取 23855 次，优化后 1 次且识别区域相同。`npm run test:unit` 86/86 通过，`npm run check` 零错误、7 条原有警告，`npm run build` 成功并提示包体积。若将来引入异步或 WebAssembly 内存扩容需重新评估视图有效性。新候选的两轮视频及资源数据附在 #63。

## 2026-12-30 · static-screenshot-stitching-01 · 改动前

- 问题与原因 — `static-screenshot-stitching`。Web（`src/components/VideoUpload.tsx`、`src/lib/native-media.ts`、`src/lib/picsew.ts`）和 Native iOS（`apps/ios-native/PicsewApp/Features/Upload/UploadFeature.swift`、`apps/ios-native/Packages/PicsewAppCore/Sources/PicsewAppCore/PicsewAppCore.swift`）当前仅支持导入单个录屏视频，忽略静态截图。拟在 Web 与 Native iOS 上增加多张静态截图（PNG/JPEG/WebP）的本地导入、排序、宽度校验与拼接流程，复用现有偏移计算与拼接能力，并保持单视频一步导入与处理逻辑不变。详见 `docs/features/static-screenshot-stitching.md`。
- 预期 — 用户在 Web（选择/拖拽/粘贴）和 Native iOS（Photos/Files）可导入 2 张及以上静态截图，查看编号缩略图并调整顺序、追加或移除，生成无缝长截图进入现有预览导出页；单视频导入与处理保持零回归；文件格式不支持、数量不足、宽度不一致或相邻重叠不足时展示明确行内提示。
- 环境 — 基线 `977a462`，Linux 沙箱 Node 22 + Vitest（真实 OpenCV.js）+ Playwright Chromium 验证 Web 构建、单测与 E2E；Native iOS Swift 代码按现有包接口静态核对并补充 Swift 单测，由 macOS CI 跑完整 Xcode/Swift 验证。

## 2026-12-30 · static-screenshot-stitching-01 · 评估后

- 实际改动 — 新增功能设计文档 `docs/features/static-screenshot-stitching.md`。Web 侧新增 `src/lib/static-images.ts` 负责媒体分类、排序、50 张上限与宽度一致性校验；在 `src/lib/picsew.ts` 中新增 `processImages` 与 `stitchStaticImageFrames` 实现逐对解码释放、3 张以上自动检测滚动区与 2 张安全回退带（顶部/底部各 12% 留白）以及全分辨率画布拼接；在 `src/lib/native-media.ts` 扩展 `pickNativeMedia` 支持 Capacitor Photos/Files 多图与单视频选择；更新 `src/components/VideoUpload.tsx`、`src/App.tsx`、`src/styles/product.css`、`src/locales/en.json`、`src/locales/zh.json` 实现编号缩略图条、拖拽/按钮排序、移除、追加与行内校验提示，保持单视频一步流程。Native iOS 侧更新 `apps/ios-native/Packages/PicsewMedia/Sources/PicsewMedia/PicsewMedia.swift`、`apps/ios-native/Packages/PicsewAppCore/Sources/PicsewAppCore/PicsewAppCore.swift`、`apps/ios-native/PicsewApp/Core/PicsewSystemClient.swift`、`apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift`、`apps/ios-native/PicsewApp/Features/Upload/UploadFeature.swift`、`apps/ios-native/HostApp/App/PicsewHostApp.swift` 支持多图导入（上限 100 张）、有序缩略图管理与复用 `PicsewOffsetCalculator`/`PicsewStitcher` 的静态截图拼接管线。测试补充覆盖 `src/lib/static-images.test.ts`、`src/lib/picsew-images.test.ts`、`src/components/VideoUpload.test.tsx`、`src/lib/native-media.test.ts`、`e2e/web-ui.spec.ts`、`apps/ios-native/Packages/PicsewAppCore/Tests/PicsewAppCoreTests/PicsewAppCoreTests.swift`、`apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`。
- 结果与证据 — `npm run test:unit` 20 个测试文件 101/101 项通过（含真实 OpenCV.js 2 张/3 张合成截图拼接与 `<2` 张、宽度不匹配、无重叠拒绝场景）；`PICSEW_VIDEO_E2E=1 npx playwright test e2e/web-ui.spec.ts --project=chrome-video` 17/17 项通过（含真实 OpenCV.js 多图选择、排序、宽度不匹配恢复与拼接预览，桌面端与预览截图人工检查无裁剪溢出）；`npm run typecheck`、`npm run lint`（0 错误，7 条原有警告）、`npm run build`、`npm run ios:harness:check` 与 `node --test scripts/agent/check-improvement-log.test.mjs`（3/3）均通过。当前 Linux 沙箱无 `swift`/`xcodebuild`，Native iOS Swift 包构建与单测需由 macOS CI（`ios-native-harness.yml`）验证。

## 2026-12-30 · static-screenshot-stitching-02 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 提交 `d67ec60` 在 GitHub Actions `Test and Build` 中失败。本地运行全量非视频 Playwright E2E（`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"`）精确复现 2 处失败：`e2e/analytics.spec.ts` 仍断言旧中文生成失败文案「无法生成长截图。请重试，或换一段录屏。」，而 `src/locales/zh.json` 已随多图拼接更新为「无法生成长截图。请重试，或更换文件。」；`e2e/picsew.spec.ts` 仍断言旧英文上传标题 `Choose a recording`，而 `src/locales/en.json` 已更新为 `Choose media`。拟同步更新这两处 E2E 文案断言，不回退产品文案。
- 预期 — `e2e/analytics.spec.ts` 与 `e2e/picsew.spec.ts` 全部通过，全量非视频 E2E（42/42）、单元测试、类型检查、lint 与构建保持通过。
- 环境 — 基线 `d67ec60`（相对 `977a462`），Linux 沙箱 Chrome + Vitest + TypeScript + ESLint + Vite，复测全量非视频 Playwright E2E、单测、lint、typecheck、build 与 `log:check`。

## 2026-12-30 · static-screenshot-stitching-02 · 评估后

- 实际改动 — 基于 `d67ec60`，更新 `e2e/analytics.spec.ts` 第 224 行本地化生成失败断言文案为「无法生成长截图。请重试，或更换文件。」，并更新 `e2e/picsew.spec.ts` 第 259 行英文上传标题断言为 `Choose media`，与 `src/locales/zh.json` 和 `src/locales/en.json` 保持一致。
- 结果与证据 — `PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"` 42/42 全部通过（覆盖 `e2e/analytics.spec.ts`、`e2e/floating-overlay.spec.ts`、`e2e/picsew.spec.ts` 与 `e2e/web-ui.spec.ts`）；`npm run typecheck`、`npm run lint`（0 错误，7 条原有警告）、`npm run test:unit`（20 个测试文件 101/101 通过）与 `npm run build` 均通过。当前 Linux 沙箱的 Playwright 缓存未包含 1.51 对应的 WebKit 二进制，`mobile-webkit` 矩阵仍由 GitHub Actions `Test and Build` 执行验证。
