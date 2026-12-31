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

## 2026-12-24 · web-scroll-05 · 改动前

- 问题与原因 — `web-scroll`。评审 `827bdc2` 发现五类结构性边界缺陷：串行链接缺少开头系统遮罩裁剪与中途瞬态遮挡跨帧桥接，且 `depth >= 3` 对长录屏快滑补帧不足；`selectCoverage` 的 `0.72h` 跳过中点阈值高于 `measureSeam` 首选 `h/3` 模板的可测上限 `0.667h`；V2 在原始全时间轴预取 8 帧悬浮检测样本未剔除末尾遮罩；24 列全宽投影易被桌面静态侧边栏的 `delta=0` 峰压低区分度，固定 `±5` 抑制窗不利于大字/高分屏；跨帧冲突硬编码 `3px`、缺少 iOS 缩放小步和 Canvas 上限保护、`toDataURL` 占用额外 JS 堆，且失败原因被吞成通用错误。保持多条带纵向 NCC + 位姿图轨迹 + 单遍限窗验证的核心范式，升级为活跃列弹性位姿图方案，避免重做为易漂移的 2D 关键点/光流。
- 预期 — 修复上述阈值冲突、侧边栏干扰、开头/瞬态遮挡容错、悬浮检测采样和 iOS/Canvas 边界，导出改为异步 `toBlob()` 并透出结构化失败原因。保持 V1 默认逻辑、现有单测和全部视频断言不变；公开 17 段视频双版本全部通过且跨轮 PNG 一致，并对比耗时与峰值 RSS（目标不显著劣于 `827bdc2`）。
- 环境 — 基于 `origin/codex/web-algorithm-v2`（`827bdc2`）的新分支 `feat/web-algorithm-v2-robust`，Linux 云端 VM（Node、Vitest、Playwright Chromium/WebKit、系统 Google Chrome）。本环境缺少 4 段私有本地录屏，将对全部 17 段公开视频双向运行并明确标注未测私有样本。

## 2026-12-24 · web-scroll-05 · 评估后

- 实际改动 — 基于 `827bdc2` 在 `feat/web-algorithm-v2-robust` 分支更新：`docs/features/web-algorithm-v2.md` 记录活跃列弹性位姿图方案；`src/lib/picsew-utils.ts` 与 `src/lib/picsew-utils.test.ts` 新增 `ProcessingFailureReason`、`ProcessingError` 和 `checkCanvasLimits`（最大边长 32767，面积上限 iOS 16M / 桌面 250M）；`src/lib/scroll-trajectory.ts` 升级为 64 列特征、沿主瓣单调下降边界抑制次优峰、对称前后系统遮罩裁剪、1–4 帧瞬态遮挡跨帧桥接、基于最小间隔（1/60s，深度 5）的自适应二分、按高度缩放且容忍孤立 2 票异常交叉边的位姿图（16 轮 Gauss-Seidel）与对称弹性越界裁剪，并在 `outsideChange` 中缓存 WASM 视图；`src/lib/picsew.ts` 从 `motionMask` 提取活跃水平列（仅在存在静态侧边栏时约束 V2 接缝模板列）、按 `expected` 动态调整 `measureSeam` 首选模板高度、允许 iOS `decodeScale < 1` 下的亚像素零行尾步、增加画布上限校验、将悬浮层控制样本扩至 16 帧并裁剪到洁净区间（不足 6 帧且发生裁剪时按 `plan` 回填）、为 `processVideo` 增加可选第 6 参 `onFailureReason`；`src/App.tsx` 改用异步 `canvas.toBlob()` + ObjectURL 生命周期回收并立即清空画布，将结构化失败原因透传至 `src/components/VideoUpload.tsx` 及 `src/locales/en.json`、`src/locales/zh.json`；`src/lib/native-media.ts` 与 `src/lib/native-media.test.ts` 新增 `resolveDataUrl` 以兼容 `blob:` URL；`e2e/algorithm-recordings.spec.ts` 仅增加读取 `blob:` URL 保存本地 PNG 的兼容逻辑，断言与列表未变；`src/lib/scroll-v2.test.ts` 保留全部 14 项原有测试并新增 9 项边界场景测试。
- 结果与证据 — 初版将 `selectCoverage` 跳过中点阈值收紧至 `0.62h` 时，`demo2.mp4` 多保留两个中点（12.333s、14.416s）导致桌面亚像素舍入多 1 行（880×11843）；结合动态 `measureSeam` 首选模板（`>= h/6`）已支持 `0.70h` 以上且不塌缩，放宽回 `<= 0.70h` 后 `demo2.mp4` 恢复精确 880×11842。单元测试 100/100（18 个文件，含 `scroll-v2.test.ts` 23/23），日志脚本测试 3/3；`npm run check`、`npm run build`、`npx prettier --check` 结果见提交前复核。62 项非合成视频冒烟 E2E 在 Chromium（31/31）与 Mobile WebKit（31/31，含最后 2 项独立重跑）全部通过。Chrome H.264 实录（`demo1.mp4`、`demo2.mp4`、`test-video.mp4`）与静态方向片双向（V1→V2、V2→V1）14/14 通过，6 组动态输出跨轮 SHA-256 逐字节一致，等权均值 V1 29.32s / 1197.7 MiB（增量 570.2 MiB）→ V2 25.95s（−11.5%）/ 1187.4 MiB（增量 559.9 MiB），其中 `demo1.mp4` 30.99→27.78s、`demo2.mp4` 46.65→39.10s、`test-video.mp4` 10.31→10.96s。合成遮挡样本（使用临时 `/tmp/pw-bench.config.mjs` 仅放宽 Linux 软解的 `expect` 超时至 60s，仓库配置未改）：Chromium WebM 双向 20/20 通过且 10 组跨轮逐字节一致（均值 V1 3.16s / 584.4 MiB → V2 4.10s / 592.1 MiB；注 `v1 glass` 在早期 `task-196` 偶发 480×1200 后重跑及两轮正式对照均通过）；Mobile WebKit MP4 首轮 10/10 通过（V1 5.36s / 增量 230.5 MiB → V2 6.04s / 增量 210.3 MiB），次轮 V2 5/5 通过而 `v1 dark` 偶发黑帧（重跑通过）。**剩余验证缺口与风险**：本 Linux VM 无头 Chrome 缺少 HEVC 解码器，3 段已提交 `hvc1` 实录（`demo.MP4`、`demo3.mp4`、`demo4.mp4`）无法在本机解码；另 4 段私有录屏（`demo5.mp4`、`fixtures/recordings/floating-arrow-2026-10-01.mp4`、`fixtures/recordings/scroll-2026-12-24-08-26-48.mp4`、`fixtures/recordings/scroll-2026-12-24-08-28-04.mp4`）仅存于本地 Mac。因此未跳过 pre-commit 钩子强行提交，也未覆盖远端分支；待在 Mac 应用补丁并跑完完整 21 视频 `npm run test:video:gate` 后再提交合并。

## 2026-12-24 · web-scroll-06 · 改动前

- 问题与原因 — `web-scroll`。`web-scroll-05` 暴露出提交门禁强依赖浏览器的两大痛点：Linux 无头 Chrome 缺少 HEVC 解码器，无法验证已提交的 `demo.MP4`、`demo3.mp4`、`demo4.mp4`；逐片起浏览器导致 pre-commit 慢且易受软解抖动影响。同时核心拼接逻辑仅在取帧和输出画布两处依赖 DOM，与 #62 的无头接口方向重合。按新评审方案抽出 `FrameSource` 抽象，将 `npm run test:video:gate` 改为无浏览器的 Node + FFmpeg + OpenCV.js 自动化测试，并将多浏览器（Chromium / Firefox / Mobile WebKit）E2E 放入 PR 与部署前 GitHub Actions 门禁。
- 预期 — `processVideo` 保持 100% 向后兼容；无浏览器门禁在 Linux 上覆盖全部 17 段公开视频（含 3 段 HEVC、10 段 WebM/MP4 合成遮挡与方向片）的 V1/V2 双向验证且精确通过尺寸、独立正文带和像素断言，同时兼容本地私有录屏自动发现；CI 拆分 `verify-core`、`verify-browsers`（三引擎矩阵）与依赖两者的 `deploy`。正常执行 `git commit`（不绕过钩子）并推送独立 Draft PR。
- 环境 — 分支 `feat/web-algorithm-v2-robust`（基于 `827bdc2` 含 `web-scroll-05` 未提交变更），Ubuntu 24.04 VM，Node 22、系统 `ffmpeg`/`ffprobe`、Vitest、Playwright Chromium/Firefox/WebKit。本地缺少 4 段私有录屏，保留自动发现及 `PICSEW_REQUIRE_PRIVATE_VIDEOS=1` 强制模式。

## 2026-12-24 · web-scroll-06 · 评估后

- 实际改动 — 更新 `docs/features/browser-free-video-gate.md` 与 `AGENTS.md` 固化双层回归门禁；新增 `src/lib/frame-source.ts` 抽象 `FrameRgba`、`FrameSource` 与 `StitchedFrame`，并在 `src/lib/picsew.ts` 导出 `createBrowserVideoFrameSource`、`processFrameSource`（`processVideo` 保持向后兼容，内部共用 `stitchFrameSourceToMat`）；将共用基准数据与纯像素比对函数抽至 `e2e/document-tracks.ts`，更新 `e2e/document-coverage.ts` 与 `e2e/algorithm-recordings.spec.ts` 复用同一真源；在 `e2e/video-fixtures.ts` 显式区分 17 段公开视频与本地私有视频自动发现（`PICSEW_REQUIRE_PRIVATE_VIDEOS=1` 强制校验私有样本）；新增 `scripts/video-gate/ffmpeg-frame-source.ts`（`ffprobe` 跳过 `flags` 含 `D` 的编辑列表哨兵包、按 Chromium `ptsUs <= trunc(t * 1e6)` 语义选帧、单遍 `-filter_script:v select` + `-fps_mode passthrough` 预解至临时原始文件供 V1/V2 共享并在 `close()` 回收，未命中回退 `-copyts` + 16 项 LRU）、`scripts/video-gate/video-gate.test.ts` 与 `vitest.video-gate.config.ts`；在 `package.json`、`tsconfig.json`、`eslint.config.js` 切换 `npm run test:video:gate` 为无浏览器门禁并保留 `test:video:gate:browser` / `test:video:compare`；在 `e2e/floating-overlay.spec.ts` 仅将按钮就绪与结果标题显式等待超时调整为 `30_000` / `60_000`（不改任何像素断言）以适配 Linux CI 软解；在 `playwright.config.ts`、`.github/workflows/deploy.yml` 与 `src/lib/deploy-workflow.test.ts` 拆分 `verify-core`、`verify-browsers`（`chromium`、`firefox`、`mobile-webkit` 矩阵）与依赖两者的 `deploy`。
- 结果与证据 — 初版无浏览器门禁使用 `ffmpeg -ss`（`firstGe`）导致 `demo.MP4` 与 `test-video.mp4` 错帧，逐帧起进程超时且 `-fps_mode vfr` 丢帧；改为 `ffprobe` 包 PTS `lastLe` 与单遍 `-fps_mode passthrough` 磁盘预解后，17 段公开视频中 16 段（含 HEVC `demo.MP4`、`demo4.mp4`、10 段 WebM/MP4 遮挡片、方向片与 H.264 `demo1.mp4`、`demo2.mp4`、`test-video.mp4`）在 V1/V2 上 0px 精确通过。唯一差异 `demo3.mp4`（V1/V2 均输出 `1206×7569` 而非 `7568`）经逐帧 ±1 扰动与像素分带证实：其独有 `dts_shift=1160` 跨 2 GOP，严格 `pts <= t` 解码在 `t=8.0s` 命中 `RASL_R` 前导帧 `pts=4791`（`7.9850s`），该帧内部存在真实 iOS `@3x` 1px 布局吸附，过 `4791` 时两段接缝峰值 `898+341=1239`（末帧 `tick 117` 在偏移 `4947` 处 `MAE ≈ 0.01`）；经用户确认，仅在 `scripts/video-gate/video-gate.test.ts` 为 `demo3.mp4` 显式登记 `[1206, 7569]` 与末帧偏移 `4947`，`e2e/document-tracks.ts` 保持 `[1206, 7568]` / `4946` 不变。最终复核：`npm run check` 0 错误（7 条原有警告）；`npm run build` 成功（`10.02s`）；`npm run test:unit` 18/18 文件、101/101 项通过；`check-improvement-log.test.mjs` 3/3 通过；无浏览器 `npm run test:video:gate` 双向全部通过——正向（`V1→V2`）`scroll-v2.test.ts` 23/23（`21.67s`）+ `video-gate.test.ts` 33/33（`198.82s`，17 段视频，`v1` `107.20s` / 峰值 RSS `686.6 MiB`，`v2` `82.75s` / 峰值 RSS `686.7 MiB`），反向（`V2→V1`）`scroll-v2.test.ts` 23/23（`20.96s`）+ `video-gate.test.ts` 33/33（`189.79s`，17 段视频，`v2` `105.14s` / 峰值 RSS `636.4 MiB`，`v1` `76.41s` / 峰值 RSS `684.8 MiB`；每轮先执行版本承担一次性预解码耗时）；三引擎 E2E（`--grep-invert "[video]"`）全部一次通过：`chromium` 41/41（`1.7m`）、`firefox` 41/41（`3.4m`）、`mobile-webkit` 41/41（`3.5m`）。**剩余风险**：本 Linux VM 不含 4 段私有本地录屏（`demo5.mp4`、`fixtures/recordings/*`），合并前仍需在持有私有样本的 macOS 机器运行 `PICSEW_REQUIRE_PRIVATE_VIDEOS=1 npm run test:video:gate`（必要时辅以 `npm run test:video:gate:browser` 跨解码器抽检）。

## 2026-12-30 · web-scroll-07 · 改动前

- 问题与原因 — `video-gate`。虽然无浏览器 FFmpeg 门禁已能在 Linux CI 解码公开 HEVC 录屏，但 4 段含个人隐私的原始 HEVC 录屏（`demo5.mp4` 与 `fixtures/recordings/*`）不能提交到公开仓库，仍需人工在 Mac 补跑 `PICSEW_REQUIRE_PRIVATE_VIDEOS=1 npm run test:video:gate`。直接转码为其他格式会引入 VFR 时间戳漂移与有损压缩扰动，因此改为新建私有仓库 `JaysonAlbert/picsew-private-fixtures` 原字节存放，由 GitHub Actions `verify-core` 在配置了只读凭据时自动拉取、校验并清理。
- 预期 — `.github/workflows/deploy.yml` 同时支持 `PRIVATE_FIXTURES_DEPLOY_KEY`（推荐，只读不过期）与 `PRIVATE_FIXTURES_TOKEN`（只读 Fine-grained PAT），支持 `vars.PRIVATE_FIXTURES_REPO` 覆盖仓库名，以 `persist-credentials: false` 拉取至 `.private-fixtures/` 后拷贝到工作区并启用 `PICSEW_REQUIRE_PRIVATE_VIDEOS=1` 强制跑满全部 21 段视频；无论成败在 `if: always()` 中删除全部私有视频，不上传为 artifact。未配置凭据（如外部 Fork PR）时平滑回退至 17 段公开视频门禁。
- 环境 — 分支 `feat/web-algorithm-v2-robust`（PR #65，已基于 `main` 完成三浏览器与 17 段公开视频全绿验证），新建私有仓 `JaysonAlbert/picsew-private-fixtures`。当前阶段先接入 CI 并在无凭据回退模式下验证通过，待用户在 Mac 上传 4 段原始文件并配置 Secret 后即可触发全量 21 视频云端验证。

## 2026-12-30 · web-scroll-07 · 评估后

- 实际改动 — 新建私有仓库 `JaysonAlbert/picsew-private-fixtures` 并更新其 `README.md` 约定原字节存放路径与 SHA-256。本仓更新 `docs/features/browser-free-video-gate.md`、`fixtures/recordings/README.md` 与 `AGENTS.md` 记录私有素材仓 CI 接入与清理规则；在 `.gitignore` 忽略 `/.private-fixtures/`；在 `.github/workflows/deploy.yml` 的 `verify-core` 增加凭据检测（优先 `PRIVATE_FIXTURES_DEPLOY_KEY` 只读 Deploy Key，回退 `PRIVATE_FIXTURES_TOKEN` 只读 Fine-grained PAT，支持 `vars.PRIVATE_FIXTURES_REPO` 覆盖）、`persist-credentials: false` + `lfs: true` + `fetch-depth: 1` 拉取至 `.private-fixtures/`、兼容目录与扁平布局的拷贝暂存、按凭据存在与否切换 `PICSEW_REQUIRE_PRIVATE_VIDEOS` 以及 `if: always()` 清理步骤；在 `src/lib/deploy-workflow.test.ts` 新增私有素材仓契约单测。
- 结果与证据 — `npx prettier --write` 已通过（同步格式化了 `docs/features/browser-free-video-gate.md`）；`npm run check` 0 错误（7 条原有警告）；`npm run build` 成功（`10.82s`）；`npm run test:unit` 18/18 文件、102/102 项通过（含 `deploy-workflow.test.ts` 6/6）；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过。环境未安装 PyYAML，`.github/workflows/deploy.yml` 的完整 YAML 解析与无凭据回退路径将在推送 PR #65 后由 GitHub Actions 直接验证。**剩余待办与风险**：4 段原始 HEVC 录屏尚未上传至 `JaysonAlbert/picsew-private-fixtures`，且 `JaysonAlbert/Picsew` 尚未配置 `PRIVATE_FIXTURES_DEPLOY_KEY` / `PRIVATE_FIXTURES_TOKEN`；在用户完成上传与 Secret 配置并复跑 `Core Checks & Browser-Free Video Gate` 确认 21/21 全绿前，PR #65 保持 Draft 不合并。

## 2026-12-30 · static-screenshot-stitching-03 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 已合入 #65（`cbf8df1`，包含 V2 活跃列弹性位姿图、`toBlob()` ObjectURL 导出、结构化失败原因与无浏览器视频门禁），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md`、`src/App.tsx`、`src/components/VideoUpload.tsx`、`src/lib/native-media.test.ts`、`src/locales/en.json` 和 `src/locales/zh.json` 产生合并冲突。拟按合并方式合入最新 `origin/main` 并完整保留双方改动。
- 预期 — 冲突全部解决后，静态截图拼接与 V2 结构化失败原因、ObjectURL 导出和 `resolveDataUrl` 共同生效；`typecheck`、`lint`、`test:unit`、`build`、非视频 Playwright E2E 与 `log:check` 全部通过。
- 环境 — 基于 `0b6b900` 合并 `origin/main`（`cbf8df1`），Linux 沙箱 Node 22 + Vitest + Playwright Chrome；沙箱未安装 `ffmpeg`/`ffprobe` 与 Xcode/Swift，浏览器无头视频门禁与原生 iOS 测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-03 · 评估后

- 实际改动 — 合并 `origin/main`（`cbf8df1`），解决 `PICSEW-IMPROVEMENT-LOG.md`、`src/App.tsx`、`src/components/VideoUpload.tsx`、`src/lib/native-media.test.ts`、`src/locales/en.json`、`src/locales/zh.json` 的合并冲突，并在 `src/App.tsx` 的静态截图输出分支统一使用 `exportCanvasToImageUrl` 与 `replaceGeneratedImage` 回收 ObjectURL。
- 结果与证据 — `npm run typecheck`、`npm run lint`（0 错误，7 条原有警告）、`npm run test:unit`（20 个测试文件 117/117 项通过）、`npm run build`、`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"`（42/42 通过）、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）与 `npm run log:check` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，`npm run test:video:gate`、多浏览器矩阵与 Native iOS Swift 测试将由 GitHub Actions CI 验证。

## 2026-12-29 · web-defer-opencv-01 · 改动前

- 问题与原因 — `web-defer-opencv`。`src/App.tsx` 在组件挂载时的 `useEffect` 无条件动态导入 `./lib/opencv` 并等待 `getOpenCV()`，绕过了 `vite.config.ts` 中的 `opencv` 懒加载分块，导致每个访问者在首屏即下载并编译约 3.84 MB gzip（11.33 MB 原始）的 OpenCV.js。拟在 `src/App.tsx` 与 `src/components/VideoUpload.tsx` 引入 `"idle"` 引擎状态，改为在用户选择视频（文件选择、拖拽、粘贴或原生导入）时触发且去重加载 OpenCV，保留现有分块配置、UI 文案与拼接逻辑。不采用移除懒分块或迁移 Web Worker 的方案，以控制改动面并直接消除首屏传输与编译开销。详见 [设计文档](docs/features/web-defer-opencv-loading.md)。
- 预期 — 首屏访问 `/` 不发出任何 `opencv` 模块或分块请求，生产构建首屏资源保持约 169 kB gzip；选择视频后并发加载 OpenCV 与视频元数据并仅触发一次加载；清除或替换视频不重复下载也不将已就绪状态重置为加载中；加载失败时展示刷新提示并可恢复。所有既有单元测试与冒烟 E2E 保持通过。
- 环境 — 基线 `977a462`，Linux 沙箱 Node 20、Vitest、Playwright Chromium/WebKit 与 Vite 生产构建。计划验证类型检查、lint、单元测试、冒烟 E2E、生产构建包体积审计与日志校验。

## 2026-12-29 · web-defer-opencv-01 · 评估后

- 实际改动 — 基于 `977a462` 分支工作区。新增 `docs/features/web-defer-opencv-loading.md` 记录设计与验收标准。`src/App.tsx` 将 `engineStatus` 初始状态改为 `"idle"`，移除挂载期无条件导入 OpenCV 的 `useEffect`，新增去重加载函数 `ensureOpenCVLoaded` 并在 `handleVideoSelect` 选择非空文件时触发，失败时重置 Promise 引用以支持重试或刷新恢复。`src/components/VideoUpload.tsx` 扩展 `engineStatus` 类型支持 `"idle"`。`src/components/VideoUpload.test.tsx` 增加 `"idle"`、`"loading"` 与 `"failed"` 状态单测。`e2e/web-ui.spec.ts` 更新 OpenCV 加载失败恢复用例（先选择视频再断言刷新提示），并新增首屏零 OpenCV 请求及清除/替换不重复加载的回归用例。
- 结果与证据 — `npm run check`（`eslint . && tsc --noEmit`）0 错误（7 条既有警告）；`npm run test:unit` 18 文件 89/89 通过；`npm run build` 成功，生产构建 `build/index.html` 仅引用核心资源（合计约 169.83 kB gzip），`opencv-C-dJGMTv.js`（11,327.95 kB raw / 3,837.21 kB gzip）保留为按需分块；在 `vite preview` 实测首屏 OpenCV 请求数为 0，选择 `clean.webm` 后加载 `opencv` 分块并完成端到端拼接，清除重选后不产生重复请求；Playwright Chromium 冒烟 E2E 42/42 通过（`v2 white` 首次出现一次 1397 vs 1400 偶发抖动，单独复跑通过）。沙箱预装 `webkit-2388` 与 `@playwright/test@1.51.0` 存在协议版本不匹配（`Emulation.setAuthCredentials`），未在本地跑通 `mobile-webkit` 及私有视频全量门禁，需由 CI 的 Chromium + WebKit 及本地全量视频门禁补足验证。

## 2026-12-30 · static-screenshot-stitching-04 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 已合入 #71（`8a70c11`，延迟加载 OpenCV 直到用户选择媒体，引入 `engineStatus: "idle"` 与 `ensureOpenCVLoaded`），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 与 `src/components/VideoUpload.test.tsx` 产生合并冲突；同时 `src/App.tsx` 的静态截图选择/追加入口（`handleImagesSelect`、`handleImagesAdd`）也需调用 `ensureOpenCVLoaded`，且 `e2e/web-ui.spec.ts` 新增用例中的按钮文案需对齐 `Choose files`。
- 预期 — 合并 `origin/main`（`8a70c11`）并解决冲突后，首屏保持零 OpenCV 请求，选择视频或静态截图均触发且仅触发一次 OpenCV 加载；`npm run check`、`npm run test:unit`、`npm run build`、非视频 Playwright E2E 与 `npm run log:check` 全部通过。
- 环境 — 基于 `6d0cd79` 合并 `origin/main`（`8a70c11`），Linux 沙箱 Node 22 + Vitest + Playwright Chrome；无头 FFmpeg 视频门禁、多浏览器矩阵与原生 iOS 测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-04 · 评估后

- 实际改动 — 合并 `origin/main`（`8a70c11`，含 `docs/features/web-defer-opencv-loading.md` 与 `src/components/VideoUpload.tsx`），解决 `PICSEW-IMPROVEMENT-LOG.md` 与 `src/components/VideoUpload.test.tsx` 的合并冲突，在 `src/App.tsx` 的 `handleImagesSelect` 和 `handleImagesAdd` 中补充调用 `ensureOpenCVLoaded()`，并将 `e2e/web-ui.spec.ts` 新增延迟加载用例的按钮断言更新为 `Choose files`。
- 结果与证据 — `npm run check`（0 错误，7 条原有警告）、`npm run test:unit`（20 个测试文件 120/120 项通过）、`npm run build`、`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"`（43/43 项通过，含首屏零 OpenCV 请求与静态截图拼接用例）及 `node --test scripts/agent/check-improvement-log.test.mjs`（3/3）均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，`npm run test:video:gate`、多浏览器矩阵与 Native iOS Swift 测试由 GitHub Actions CI 验证。

## 2026-12-29 · ios-media-decode-01 · 改动前

- 问题与原因 — `ios-media-decode`。原生 iOS 视频导入在帧提取阶段卡顿：`PicsewMediaAnalyzer` 在 Swift 并发协作线程上直接执行同步零容差 `AVAssetImageGenerator.copyCGImage` 循环，低分辨率提取未设置 `maximumSize` 而先按原分辨率解码最多 480 帧再 CPU 缩放，且 `PicsewNativeAppPipeline.run` 重复加载元数据并对 `filtered.cleanIndices` 分别解码灰度与彩色两遍。拟改为低分辨率单遍 `AVAssetReader` 顺序解码并应用 `preferredTransform`，所有同步解码移至专用后台队列并支持任务取消，全分辨率关键帧合并为单遍解码在内存同时产出彩色与灰度帧。设计见 [native-media-sequential-decode.md](docs/features/native-media-sequential-decode.md)。
- 预期 — 低分辨率提取单遍顺序解码无随机寻帧；全分辨率关键帧每个索引仅解码一次；不阻塞 Swift 协作线程池且取消能及时中断；保持现有输出尺寸、像素方向、`PicsewAppPipelineStage.allCases` 进度顺序和公共接口兼容，不改动 `PicsewAlgorithm`。
- 环境 — 基线提交 `977a462`（`main`），目标平台 iOS 18 / macOS 15（Swift 6.0）。当前沙盒为 Linux x86_64，本地运行日志与账本校验脚本，原生 Swift 包测试与 Xcode 模拟器构建由 GitHub Actions `macos-latest` 的 `ios-native-harness.yml` 执行验证。

## 2026-12-29 · ios-media-decode-01 · 评估后

- 实际改动 — 基于 `977a462`。新增设计文档 `docs/features/native-media-sequential-decode.md`。`apps/ios-native/Packages/PicsewMedia/Sources/PicsewMedia/PicsewMedia.swift` 将 `extractLowResolutionGrayFrames` 改为单遍顺序 `AVAssetReader` + `AVAssetReaderTrackOutput`（`32BGRA`）按 `frameIntervalSeconds` 采样并用归一化 `preferredTransform` CTM 直接缩放绘制灰度图；引入专用后台 `DispatchQueue` 与 `withTaskCancellationHandler` 取消标志桥接所有同步解码；新增 `PicsewFullResolutionCombinedKeyframeBatch` 与 `extractFullResolutionKeyframes` 单遍解码同时派生彩色和灰度帧，并保留旧公共方法委托至非阻塞实现。`apps/ios-native/Packages/PicsewAppCore/Sources/PicsewAppCore/PicsewAppCore.swift` 复用已加载元数据并调用合并关键帧接口，保持原阶段发射顺序。`apps/ios-native/Packages/PicsewMedia/Tests/PicsewMediaTests/PicsewMediaTests.swift` 新增合并关键帧单次解码、90° 旋转视频方向、任务取消及基线与优化提取耗时对比测试。`apps/ios-native/Packages/PicsewAppCore/Tests/PicsewAppCoreTests/PicsewAppCoreTests.swift` 新增管线关键帧单次解码断言测试。
- 结果与证据 — 本地 Linux 沙盒通过 `node --test scripts/agent/check-improvement-log.test.mjs`、`npm run log:check -- --staged`、`node scripts/agent/check-ios-ledger.mjs` 和 `node --test scripts/agent/check-ios-ledger.test.mjs`。由于 Linux 沙盒缺少 Swift/Xcode/AVFoundation，`swift test`（`PicsewMedia`、`PicsewAlgorithm`、`PicsewAppCore`、`PicsewApp`）与 `xcodebuild` 模拟器构建未在本地执行，需通过 PR 的 `ios-native-harness.yml`（`macos-latest`）及真机实录复测验证最终吞吐与视觉一致性。

## 2026-12-29 · ci-workflow-permissions-01 · 改动前

- 问题与原因 — `ci-workflow-permissions`。`.github/workflows/deploy.yml` 与 `.github/workflows/ios-native-harness.yml` 均未声明 `permissions`，导致作业默认继承仓库级的 `GITHUB_TOKEN` 权限而非最小权限（CWE-250）。拟在两个工作流顶层显式声明 `permissions: { contents: read }`，避免后续新增作业意外继承写权限，同时不改变现有构建、测试、产物上传、SSH/SCP 部署及 iOS harness 流程。
- 预期 — `.github/workflows/` 下全部工作流顶层仅授予 `contents: read`，不包含任何写权限；YAML 语法校验、`npm run log:check` 与 GitHub Actions 中的 `pull_request`/`push` 流水线均保持通过。
- 环境 — 基线 `977a462`，本地沙箱静态 YAML/权限校验与 `scripts/agent/check-improvement-log.test.mjs`；运行时 `GITHUB_TOKEN` 权限生效需由 GitHub Actions CI 验证。

## 2026-12-29 · ci-workflow-permissions-01 · 评估后

- 实际改动 — 基于 `977a462`，为 `.github/workflows/deploy.yml` 和 `.github/workflows/ios-native-harness.yml` 在顶层 `on:` 与 `env:` 之间添加 `permissions:`（仅 `contents: read`），保留原有触发条件、步骤与部署逻辑不变。
- 结果与证据 — Ruby `YAML.safe_load` 静态校验通过，确认 `.github/workflows/` 下两个文件顶层均为 `{"contents"=>"read"}` 且无作业级写权限；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过，`npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 验证通过。沙箱无法本地执行 GitHub Actions 令牌签发与远端 SSH 部署，剩余验证依赖 PR 与主分支 CI 运行。

## 2026-12-30 · static-screenshot-stitching-05 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #68（`cc44e8a`，原生 iOS `AVAssetReader` 顺序解码与单遍全分辨率关键帧提取）与 #66（`4c9831d`，为 GitHub Actions 工作流显式声明只读 `permissions`），导致与特性分支在 `PICSEW-IMPROVEMENT-LOG.md`、`apps/ios-native/Packages/PicsewMedia/Sources/PicsewMedia/PicsewMedia.swift` 和 `apps/ios-native/Packages/PicsewAppCore/Tests/PicsewAppCoreTests/PicsewAppCoreTests.swift` 发生合并冲突；同时 `origin/main` 将 `PicsewMediaAnalyzer` 的帧转换辅助方法改为 `private static func` 并移除了原 `makeGrayFrame`，需补充静态 `makeLowResolutionGrayFrame` 并在静态截图提取方法中以 `Self.` 调用。
- 预期 — 合并 `origin/main`（`4c9831d`）并解决冲突后，保留 `origin/main` 的顺序解码优化、单遍关键帧提取与工作流最小权限配置，同时保持 Web 与 Native iOS 静态截图拼接功能完整；`npm run check`、`npm run test:unit`、`npm run build`、`npm run ios:harness:check`、YAML 校验、日志校验脚本与非视频 Playwright E2E 全部通过。
- 环境 — 基于 `f916e6b` 合并 `origin/main`（`4c9831d`），Linux 沙箱 Node 22 + Vitest + Playwright Chrome + Ruby YAML 校验；无头 FFmpeg 视频门禁、多浏览器矩阵与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-05 · 评估后

- 实际改动 — 合并 `origin/main`（`4c9831d`，引入 `.github/workflows/deploy.yml`、`.github/workflows/ios-native-harness.yml`、`docs/features/native-media-sequential-decode.md`、`apps/ios-native/Packages/PicsewAppCore/Sources/PicsewAppCore/PicsewAppCore.swift` 与 `apps/ios-native/Packages/PicsewMedia/Tests/PicsewMediaTests/PicsewMediaTests.swift` 的变更），解决 `PICSEW-IMPROVEMENT-LOG.md`、`apps/ios-native/Packages/PicsewMedia/Sources/PicsewMedia/PicsewMedia.swift` 与 `apps/ios-native/Packages/PicsewAppCore/Tests/PicsewAppCoreTests/PicsewAppCoreTests.swift` 的合并冲突；在 `apps/ios-native/Packages/PicsewMedia/Sources/PicsewMedia/PicsewMedia.swift` 中保留 `maxStaticImageCount` 与 `origin/main` 的 `decodeQueue`/`onFullResolutionKeyframeDecode` 初始化器，新增 `private static func makeLowResolutionGrayFrame`，并将静态截图提取方法对帧转换辅助方法的调用更新为 `Self.makeLowResolutionGrayFrame`、`Self.makeFullResolutionGrayFrame` 与 `Self.makeFullResolutionColorFrame`。
- 结果与证据 — `npm run check`（0 错误，7 条原有警告）、`npm run test:unit`（20 个测试文件 120/120 项通过）、`npm run build`、`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）、`node --test scripts/agent/check-ios-ledger.test.mjs`（2/2）、Ruby `YAML.safe_load` 工作流权限校验（两个工作流顶层均为 `{"contents"=>"read"}`）以及非视频 Playwright E2E（42/43 首次通过，`v2 fixed control` 偶发超时复跑 5.3s 通过）均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，`npm run test:video:gate`、多浏览器矩阵与 Native iOS Swift/Xcode 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · workflow-concurrency-01 · 改动前

- 问题与原因 — `workflow-concurrency`。`.github/workflows/deploy.yml` 与 `.github/workflows/ios-native-harness.yml` 均缺少顶层 `concurrency` 配置，PR 连续推送时旧运行与新运行在 `ubuntu-24.04` 和 `macos-latest` 上并行执行直至结束（最近 100 次运行中存在 3 组同分支 PR 重叠，最长重叠 8m 22s）。拟在两个工作流 `on:` 之后增加顶层 `concurrency`，按 `${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}` 分组并仅在 `pull_request` 事件启用 `cancel-in-progress`，避免中断 `push` 部署。
- 预期 — PR 连续提交时自动取消同一 PR 的过期运行；`main`/`master` 的 `push` 事件保持 `cancel-in-progress: false`，排队执行以免中断 `/var/www/picsew/.staging` 原子发布；工作流契约单测与原有校验全部通过。
- 环境 — 基线 `977a462`，本地 Node 22 / Vitest / ESLint / TypeScript / Vite / YAML 解析校验。

## 2026-12-30 · workflow-concurrency-01 · 评估后

- 实际改动 — 基于 `977a462`。`.github/workflows/deploy.yml` 与 `.github/workflows/ios-native-harness.yml` 在 `on:` 后添加顶层 `concurrency` 配置，使用 `group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}` 与 `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`。`src/lib/deploy-workflow.test.ts` 新增工作流并发契约断言，校验两个工作流的顶层 `concurrency` 块位置及表达式。
- 结果与证据 — YAML 解析校验两个工作流均通过。`npm run test:unit` 18 文件 88/88 通过（含 `src/lib/deploy-workflow.test.ts` 6/6）。`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过。`npm run typecheck`、`npm run lint`（0 错误，7 条既有警告）与 `npm run build` 均通过。实际 GitHub Actions 取消行为需在 PR 推送后由 CI 运行时确认。

## 2026-12-30 · static-screenshot-stitching-06 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #79（`7aac234`，为 GitHub Actions 工作流添加顶层 `concurrency` 配置及契约单测），导致与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突。
- 预期 — 合并 `origin/main`（`7aac234`）并解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突，完整保留 `origin/main` 的工作流并发配置与契约单测及本分支的静态截图拼接改动；`npm run check`、`npm run test:unit`、`npm run build`、`npm run ios:harness:check`、YAML 校验及 `npm run log:check` 均通过。
- 环境 — 基于 `a57d83e` 合并 `origin/main`（`7aac234`），Linux 沙箱 Node 22 + Vitest + Ruby YAML 校验；无头 FFmpeg 视频门禁、多浏览器 E2E 矩阵与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-06 · 评估后

- 实际改动 — 合并 `origin/main`（`7aac234`，引入 `.github/workflows/deploy.yml`、`.github/workflows/ios-native-harness.yml` 与 `src/lib/deploy-workflow.test.ts` 的工作流顶层 `concurrency` 配置及契约单测），并在 `PICSEW-IMPROVEMENT-LOG.md` 中保留当前分支既有记录前缀后按序追加 `origin/main` 的 `workflow-concurrency-01` 记录及本次合并记录。
- 结果与证据 — Ruby `YAML.safe_load` 校验 `.github/workflows/deploy.yml` 与 `.github/workflows/ios-native-harness.yml` 均同时保留顶层 `permissions` 与 `concurrency`；`npm run check`（0 错误，7 条既有警告）、`npm run test:unit`（20 个测试文件 122/122 项通过，含 `src/lib/deploy-workflow.test.ts` 8/8）、`npm run build`、`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，相关视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · ci-playwright-cache-01 · 改动前

- 问题与原因 — `ci-playwright-cache`。`.github/workflows/deploy.yml` 每次 PR 和 push 都无缓存执行 `npx playwright install --with-deps chromium webkit`，即使 `package-lock.json` 已锁定 `@playwright/test` `1.51.0`；近 4 次运行每次耗费 43s–61s（占总耗时 16.5%–25.7%）重复下载相同浏览器二进制文件。拟在 `npm ci` 后读取锁定的 Playwright 版本，通过 `actions/cache@v4` 精确缓存 `~/.cache/ms-playwright`（不配置宽泛 `restore-keys`），命中缓存时仅执行 `npx playwright install-deps chromium webkit` 安装系统依赖，未命中时回退完整下载安装。
- 预期 — 缓存键随 `runner.os`、`chromium-webkit` 和锁定版本号精确变化，升级 Playwright 时不会误用旧浏览器；缓存命中时跳过二进制下载但仍补齐 Ubuntu 系统库；不改变 typecheck、lint、单测、E2E 与原子发布步骤。
- 环境 — 基线 `977a462`，本地 Node 20 与 GitHub Actions `ubuntu-24.04` 工作流配置，通过 `deploy-workflow.test.ts` 契约测试、项目检查与构建验证。

## 2026-12-30 · ci-playwright-cache-01 · 评估后

- 实际改动 — 基于 `977a462`。`.github/workflows/deploy.yml` 在 `Install dependencies` 后新增 `Read Playwright version` 步骤读取 `package-lock.json` 中 `packages["node_modules/@playwright/test"].version` 并写入 `$GITHUB_OUTPUT`，新增 `Cache Playwright browsers`（`actions/cache@v4` 缓存 `~/.cache/ms-playwright`，无 `restore-keys`），并将安装拆分为缓存未命中时的 `npx playwright install --with-deps chromium webkit` 与缓存命中时的 `npx playwright install-deps chromium webkit`。`src/lib/deploy-workflow.test.ts` 增加 Playwright 缓存契约测试，校验版本读取、缓存配置、步骤顺序和命中/未命中分支。
- 结果与证据 — 本地执行版本提取命令输出 `version=1.51.0`；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过；`npm run typecheck` 零错误；`npm run lint` 零错误、7 条既有警告；`npm run test:unit` 18 文件 89/89 通过（含 `deploy-workflow.test.ts` 7/7）；`npm run build` 成功。GitHub Actions 真实缓存命中耗时收益需在 PR 合入后的连续 CI 运行中观测；沙箱环境无本地私有录屏，未运行私有录屏视频门禁。

## 2026-12-30 · ci-playwright-cache-02 · 改动前

- 问题与原因 — `ci-playwright-cache`。合入最新 `origin/main`（`cbf8df1`，PR #65）后，`.github/workflows/deploy.yml` 已拆分为无浏览器的 `verify-core`、三引擎矩阵 `verify-browsers`（`chromium`、`firefox`、`mobile-webkit`）与 `deploy`。原 `ci-playwright-cache-01` 的缓存步骤留在 `verify-core` 冲突位置将不再服务于实际浏览器安装；拟将 Playwright 版本读取、精确缓存与缓存命中/未命中安装拆分迁移至 `verify-browsers`，按 `${{ matrix.install }}` 独立分键，并同步更新 `src/lib/deploy-workflow.test.ts` 契约测试。
- 预期 — `verify-core` 保持无浏览器；`verify-browsers` 三个矩阵任务各自按 `playwright-${{ runner.os }}-${{ matrix.install }}-${{ steps.playwright-version.outputs.version }}` 精确缓存 `~/.cache/ms-playwright`（无 `restore-keys`），缓存命中时仅运行 `npx playwright install-deps ${{ matrix.install }}`，未命中时运行 `npx playwright install --with-deps ${{ matrix.install }}`；所有单测、类型检查、lint、构建与日志检查通过。
- 环境 — 合并基线 `cbf8df1`（`origin/main`）与 PR #75 `f8421ef`，本地 Node 20 与 `ubuntu-24.04` 工作流配置，通过 YAML 解析、契约单测、项目检查与构建验证。

## 2026-12-30 · ci-playwright-cache-02 · 评估后

- 实际改动 — 合并 `origin/main`（`cbf8df1`）并解决冲突：在 `.github/workflows/deploy.yml` 中移除 `verify-core` 的冲突 Playwright 缓存步骤，在 `verify-browsers` 的 `Install dependencies` 后新增 `Read Playwright version`、`Cache Playwright browser (${{ matrix.install }})`（`actions/cache@v4` 精确缓存 `~/.cache/ms-playwright`，键为 `playwright-${{ runner.os }}-${{ matrix.install }}-${{ steps.playwright-version.outputs.version }}`，无 `restore-keys`）以及按 `cache-hit` 分支的 `Install Playwright browser (${{ matrix.install }})` 与 `Install Playwright OS dependencies (${{ matrix.install }})`；在 `src/lib/deploy-workflow.test.ts` 中将 Playwright 缓存契约测试范围限定到 `verify-browsers` 作业并校验矩阵键与步骤顺序。
- 结果与证据 — `js-yaml` 解析 `.github/workflows/deploy.yml` 通过（`verify-core`、`verify-browsers`、`deploy`）；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过；`npm run typecheck` 零错误；`npm run lint` 零错误（7 条既有警告）；`npm run test:unit` 18 文件 105/105 通过（含 `deploy-workflow.test.ts` 9/9）；`npm run build` 成功（`10.69s`）。沙箱环境未安装 `ffmpeg`/`ffprobe` 且无私有录屏，未在本地运行 `npm run test:video:gate`，将由 GitHub Actions `verify-core` 与 `verify-browsers` 矩阵验证。

## 2026-12-30 · build-config-cleanup-01 · 改动前

- 问题与原因 — `build-config-cleanup`。`vite.config.ts` 保留了 38 条固定版本的 Figma Make 别名以及在 ESM 包中使用 CommonJS `__dirname` 的未使用 `@` 别名；`tsconfig.json` 定义了与 Vite 冲突且未被 `src/` 或 `e2e/` 引用的 `baseUrl` 和 `~/*` 映射；`vite.config.ts` 还保留了自提交 `d3834eb` 引入但未验证必要性的 `define.global: 'globalThis'` 垫片。拟删除所有未使用的别名与路径映射，并在真实浏览器运行生产构建验证 `@techstark/opencv-js` 是否仍需 `define.global`。
- 预期 — Vite、TypeScript 和 Vitest 直接解析标准相对路径与 `node_modules` 依赖，保留 `manualChunks` 与 `server` 配置不变；`npm run check`、`npm run test:unit`、`npm run build` 及浏览器加载 `@techstark/opencv-js` 均无报错且无 `global` 运行时异常。
- 环境 — 基线 `977a462`，Linux 沙箱 Node 22、Playwright Chromium/WebKit 与本机 Chrome，分别验证静态检查、单元测试、生产构建及预览页真机浏览器 OpenCV 拼接。

## 2026-12-30 · build-config-cleanup-01 · 评估后

- 实际改动 — 基于 `977a462`。`vite.config.ts` 移除未使用的 `path` 导入、38 条固定版本别名、`@` 别名及空的 `alias` 块，并在真机浏览器验证无 `global` 报错后移除 `define.global: 'globalThis'`，完整保留 `resolve.extensions`、`build.rollupOptions.output.manualChunks` 与 `server` 配置。`tsconfig.json` 移除未使用的 `baseUrl` 与 `paths`（`~/*`）。
- 结果与证据 — `npm run check` 零错误、7 条原有警告；`npm run test:unit` 18 文件 86/86 通过；`npm run build` 成功；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过；生产构建通过 `vite preview` 在无头 Chrome 中加载 `@techstark/opencv-js` 并完成 `test-video.mp4` 拼接，零 `console.error` 与 `pageerror`；`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"` 41/41 通过（含 10 项 V1/V2 OpenCV 悬浮层拼接）。沙箱缺少本地私有样本 `demo5.mp4` 与 `fixtures/recordings/`，未执行完整本地视频门禁 `npm run test:video:gate`。

## 2026-12-30 · static-screenshot-stitching-07 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #75（`bbecd4d`，在 `deploy.yml` 的 `verify-browsers` 矩阵作业中缓存 Playwright 浏览器二进制文件并补充契约单测）与 #77（`5444d1c`，移除 `vite.config.ts` 过时别名与 `define.global` 垫片及 `tsconfig.json` 未使用路径映射），导致与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突。
- 预期 — 合并 `origin/main`（`5444d1c`）并解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突，完整保留 `origin/main` 的 Playwright 缓存配置、构建配置清理及本分支静态截图拼接改动；`npm run check`、`npm run test:unit`、`npm run build`、Chrome `e2e/web-ui.spec.ts`、`npm run ios:harness:check`、YAML 校验及 `npm run log:check` 均通过。
- 环境 — 基于 `b67eecc` 合并 `origin/main`（`5444d1c`），Linux 沙箱 Node 22 + Vitest + Playwright Chrome + Ruby YAML 校验；无头 FFmpeg 视频门禁、多浏览器 E2E 矩阵与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-07 · 评估后

- 实际改动 — 合并 `origin/main`（`5444d1c`，引入 `.github/workflows/deploy.yml` 与 `src/lib/deploy-workflow.test.ts` 的 Playwright 浏览器缓存配置及契约单测，以及 `vite.config.ts` 与 `tsconfig.json` 的过时别名与全局垫片清理），并在 `PICSEW-IMPROVEMENT-LOG.md` 中保留当前分支既有记录前缀后按序追加 `origin/main` 的 `ci-playwright-cache-01`、`ci-playwright-cache-02`、`build-config-cleanup-01` 记录及本次合并记录。
- 结果与证据 — Ruby `YAML.safe_load` 校验 `.github/workflows/deploy.yml` 通过；`npm run check`（0 错误，7 条既有警告）、`npm run test:unit`（20 个测试文件 125/125 项通过，含 `src/lib/deploy-workflow.test.ts` 11/11）、`npm run build`、`PICSEW_VIDEO_E2E=1 npx playwright test e2e/web-ui.spec.ts --project=chrome-video`（18/18 通过，含静态截图端到端拼接）、`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，相关视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · react-18-types-01 · 改动前

- 问题与原因 — `react-18-types`。`package.json` 将 `react` 和 `react-dom` 固定在 `^18.3.1`（锁文件解析为 `18.3.1`），但 `@types/react` 与 `@types/react-dom` 声明为 `^19.0.0`（解析为 `19.2.2`），导致 TypeScript 按 React 19 类型而非实际 React 18.3 运行时校验代码。Web 端处于维护模式，不升级 React 19 运行时，拟将两个类型包对齐至 `^18.3.0` 并重新生成锁文件，仅在发现 React 19 类型假设时修正受影响的类型标注。
- 预期 — `@types/react` 与 `@types/react-dom` 在 `package.json` 与 `package-lock.json` 中全部解析为 React 18.3 系列且无嵌套 React 19 类型包；`npm run typecheck`、`npm run lint`、`npm run check`、`npm run build` 与 `npm run test:unit` 全部通过；浏览器和原生 iOS 运行时行为保持不变。
- 环境 — 基线 `977a462`，Linux 沙箱（Node v22.23.5 / npm 10.9.9），执行 `npm install`、锁文件核查、`npm run check`、`npm run build`、`npm run test:unit`、日志检查及 E2E 验证。

## 2026-12-30 · react-18-types-01 · 评估后

- 实际改动 — 基于 `977a462`。`package.json` 将 `devDependencies` 中的 `@types/react` 与 `@types/react-dom` 从 `^19.0.0` 调整为 `^18.3.0`，保持 `react` 与 `react-dom` 为 `^18.3.1`。`package-lock.json` 通过 `npm install` 重新生成，解析为 `@types/react@18.3.33` 与 `@types/react-dom@18.3.7` 且无嵌套 React 19 类型包。`src/` 下未发现 React 19 类型不兼容，未修改业务代码。
- 结果与证据 — `npm ci` 成功；`npm run typecheck` 通过；`npm run lint` 与 `npm run check` 零错误（7 条既有 Playwright 规则警告）；`npm run build` 成功（含既有包体积提示）；`npm run test:unit` 18 个测试文件 86/86 通过；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过。受沙箱预装 Playwright 浏览器版本（chromium-1255）与项目 `@playwright/test@1.51.0` 预期（chromium_headless_shell-1161）不一致及缺少本地私有录屏样本限制，未能在此沙箱运行 `npm run test:e2e:smoke` 与 `npm run test:video:gate`；该变更仅涉及开发期类型依赖，不改变运行时行为，完整 E2E 与视频回归由 CI 及本地有完整样本的环境复核。

## 2026-12-30 · static-screenshot-stitching-08 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #78（`cb4b4dd`，将 `package.json` 与 `package-lock.json` 中的 `@types/react` 与 `@types/react-dom` 对齐至 React 18.3），导致与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突。
- 预期 — 合并 `origin/main`（`cb4b4dd`）并解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突，同步安装对齐后的 React 18.3 类型依赖，确保本分支静态截图拼接代码在 `@types/react@18.3.33` / `@types/react-dom@18.3.7` 下通过 `npm run check`、`npm run test:unit`、`npm run build`、`npm run ios:harness:check` 及 `npm run log:check`。
- 环境 — 基于 `befc408` 合并 `origin/main`（`cb4b4dd`），Linux 沙箱 Node 22 + `npm ci` + Vitest + TypeScript + ESLint；无头 FFmpeg 视频门禁、多浏览器 E2E 矩阵与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-08 · 评估后

- 实际改动 — 合并 `origin/main`（`cb4b4dd`，引入 `package.json` 与 `package-lock.json` 的 `@types/react` / `@types/react-dom` React 18.3 对齐改动），并在 `PICSEW-IMPROVEMENT-LOG.md` 中保留当前分支既有记录前缀后按序追加 `origin/main` 的 `react-18-types-01` 记录及本次合并记录；`src/` 下静态截图拼接代码未出现 React 18 类型不兼容。
- 结果与证据 — `npm ci` 安装 `@types/react@18.3.33` 与 `@types/react-dom@18.3.7` 成功；`npm run check`（0 错误，7 条既有警告）、`npm run test:unit`（20 个测试文件 125/125 项通过）、`npm run build`、`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，相关视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · dead-ui-cleanup-01 · 改动前

- 问题与原因 — `dead-ui-cleanup`。`src/components/ui/` 中 48 个模块有 41 个在生产入口和测试中不可达（其中 40 个严格无引用，`dialog.tsx` 仅被未引用的 `src/components/FeedbackDialog.tsx` 导入），连带在 `package.json` 保留了 31 个无生产调用方的 UI 运行时依赖，并在 `vite.config.ts` 的 `manualChunks['ui-components']` 中列出了 22 个未使用的 `@radix-ui/*` 包。拟删除 40 个严格无引用的 UI 模块、移除 31 个未用依赖并同步锁文件、精简 `manualChunks['ui-components']` 仅保留 4 个活跃 Radix 包；暂保留 `src/components/ui/dialog.tsx` 直至 `FeedbackDialog.tsx` 另行清理，且不改动单独跟踪的 `resolve.alias`。
- 预期 — 删除后零悬空导入，保留的 7 个可达 UI 模块及 `dialog.tsx` 行为和导出签名不变，`vite build` 正常产出 `vendor`、`ui-components` 和 `opencv` 分块，`npm run check`、`npm run test:unit`、`npm run build` 和 E2E 冒烟测试全部通过，页面视觉与交互无回归。
- 环境 — 基线 `977a462`，Linux 沙箱 Node v22 / npm 10，运行 `npm run check`、`npm run test:unit`、`npm run build`、`npm run test:e2e:smoke` 和 `npm run log:check`。

## 2026-12-30 · dead-ui-cleanup-01 · 评估后

- 实际改动 — 基于 `977a462`，删除 40 个严格无引用 UI 模块：`src/components/ui/accordion.tsx`、`src/components/ui/alert-dialog.tsx`、`src/components/ui/alert.tsx`、`src/components/ui/aspect-ratio.tsx`、`src/components/ui/avatar.tsx`、`src/components/ui/badge.tsx`、`src/components/ui/breadcrumb.tsx`、`src/components/ui/calendar.tsx`、`src/components/ui/carousel.tsx`、`src/components/ui/chart.tsx`、`src/components/ui/checkbox.tsx`、`src/components/ui/collapsible.tsx`、`src/components/ui/command.tsx`、`src/components/ui/context-menu.tsx`、`src/components/ui/drawer.tsx`、`src/components/ui/dropdown-menu.tsx`、`src/components/ui/form.tsx`、`src/components/ui/hover-card.tsx`、`src/components/ui/input-otp.tsx`、`src/components/ui/menubar.tsx`、`src/components/ui/navigation-menu.tsx`、`src/components/ui/pagination.tsx`、`src/components/ui/popover.tsx`、`src/components/ui/progress.tsx`、`src/components/ui/radio-group.tsx`、`src/components/ui/resizable.tsx`、`src/components/ui/scroll-area.tsx`、`src/components/ui/separator.tsx`、`src/components/ui/sheet.tsx`、`src/components/ui/sidebar.tsx`、`src/components/ui/skeleton.tsx`、`src/components/ui/slider.tsx`、`src/components/ui/sonner.tsx`、`src/components/ui/switch.tsx`、`src/components/ui/table.tsx`、`src/components/ui/tabs.tsx`、`src/components/ui/toggle-group.tsx`、`src/components/ui/toggle.tsx`、`src/components/ui/tooltip.tsx`、`src/components/ui/use-mobile.ts`；在 `package.json` 移除 31 个未用 UI 依赖并重新生成 `package-lock.json`；在 `vite.config.ts` 将 `manualChunks['ui-components']` 精简为 `@radix-ui/react-dialog`、`@radix-ui/react-label`、`@radix-ui/react-select` 和 `@radix-ui/react-slot`。
- 结果与证据 — `npm run check` 零错误（7 条原有 e2e 警告）；`npm run test:unit` 18 文件 86/86 通过；`npm run build` 成功产出 `vendor`、`ui-components`（79.95 kB）和 `opencv` 分块；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过；`npm run test:e2e:smoke` 中 Chromium 41/41 通过（沙箱预装 WebKit 2388 与 Playwright 1.51.0 存在 `Emulation.setAuthCredentials` 协议不匹配，未能在本地运行 WebKit 套件，待 CI 验证）；已通过无头 Chrome 截图验证首页与引导弹窗渲染无异常。剩余风险：`src/components/ui/dialog.tsx` 仍因 `FeedbackDialog.tsx` 存在而暂留，需随其清理一同删除；本地沙箱未执行含 WebKit 的全量 `test:video:gate`，需依赖 CI/本地完整环境复核。

## 2026-12-30 · static-screenshot-stitching-09 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #80（`14a0661`，删除 40 个未使用的 `src/components/ui/*` 模块、31 个未用 UI 运行时依赖以及 `vite.config.ts` 中 22 个未用 chunk 配置项），导致与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突。
- 预期 — 合并 `origin/main`（`14a0661`）并解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突，同步 `npm ci` 依赖并确认本分支静态截图拼接代码不依赖任何已删除的 UI 模块或包，全部检查、单元测试、构建与非视频 E2E 回归均通过。
- 环境 — 基于 `007da6d` 合并 `origin/main`（`14a0661`），Linux 沙箱 Node 22 + `npm ci` + Vitest + TypeScript + ESLint + Chromium Playwright；无头 FFmpeg 视频门禁、WebKit E2E 与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-09 · 评估后

- 实际改动 — 合并 `origin/main`（`14a0661`，引入 #80 对 40 个未使用 `src/components/ui/*` 模块的删除、`package.json` 与 `package-lock.json` 依赖精简以及 `vite.config.ts` 分块清理），并在 `PICSEW-IMPROVEMENT-LOG.md` 中保留当前分支既有记录前缀后按序追加 `origin/main` 的 `dead-ui-cleanup-01` 记录及本次合并记录；本分支静态截图拼接实现未引用已删除模块。
- 结果与证据 — `npm ci` 成功；`npm run check`（0 错误，7 条既有警告）、`npm run test:unit`（20 个测试文件 125/125 项通过）、`npm run build`（成功产出 `vendor`、`ui-components`、`opencv` 分块）、`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"`（43/43 项通过，含静态截图端到端用例）、`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，且预装 WebKit 存在协议不匹配，相关视频门禁、WebKit E2E 与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · typed-failure-codes-01 · 改动前

- 问题与原因 — `typed-failure-codes`。Web 端拼接失败将不同原因（帧数不足、无滚动运动、无可用关键帧、重叠不可靠、解码失败等）合并为 `empty_output` 或 `processing_failed`，只展示单行通用提示且无直接反馈入口；原生 iOS 端直接展示包含底层视觉术语的 `error.localizedDescription`，且 `PicsewPalette` 缺少语义错误色。拟在 Web 与原生 iOS 建立共享的类型化失败码，映射为通俗的原因说明与恢复建议，在 Web 内联错误横幅中提供一键附带日志反馈入口，并为原生 iOS 补充亮暗自适应 `error` / `errorSubtle` 语义色令牌。不改动核心拼接阈值，不新增后端接口。
- 预期 — Web 端各类失败均显示对应本地化原因与操作指引，点击“Report issue / 反馈问题”可直接打开 `FeedbackPage` 并保留 `lastProcessingError` 与 `processingLogs`，清除或更换视频时自动清除错误状态；原生 iOS 端所有 `PicsewAlgorithm` 与 `PicsewMedia` 错误均映射为通俗指引并使用语义错误色渲染，保持现有上传卡片与正常拼接路径不变。
- 环境 — 基线 `main`，Linux 沙箱运行 `npm run check`、`npm run test:unit`、`npm run build`、Playwright E2E 冒烟与视觉截图检查；原生 iOS Swift 单测随 macOS CI（`ios-native-harness.yml`）验证。

## 2026-12-30 · typed-failure-codes-01 · 评估后

- 实际改动 — 基于 `main`，先在 `docs/features/typed-failure-codes-error-banners.md` 记录设计与验收。Web 端新增 `src/lib/stitching-errors.ts` 定义 6 类类型化失败码与 `StitchingError`，在 `src/lib/picsew.ts`、`src/lib/scroll-trajectory.ts` 与 `src/lib/analytics-events.ts` 保留具体失败分类并接入埋点白名单；在 `src/App.tsx`、`src/components/VideoUpload.tsx`、`src/components/FeedbackForm.tsx`、`src/styles/product.css`、`src/locales/en.json` 与 `src/locales/zh.json` 实现按原因本地化的内联语义错误横幅、亮暗高对比样式和一键带日志跳转反馈页。原生 iOS 端在 `apps/ios-native/Packages/PicsewDesignSystem/Sources/PicsewDesignSystem/PicsewDesignSystem.swift` 新增自适应 `error` / `errorSubtle` 令牌，新增 `apps/ios-native/PicsewApp/Core/PicsewFailurePresentation.swift` 并在 `apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift` 映射所有 `PicsewAlgorithm` 与 `PicsewMedia` 错误为通俗指引，在 `apps/ios-native/PicsewApp/Features/Upload/UploadFeature.swift` 使用语义错误色渲染错误横幅。测试更新覆盖 `src/lib/picsew-result.test.ts`、`src/lib/scroll-v2.test.ts`、`src/lib/analytics-events.test.ts`、`src/components/VideoUpload.test.tsx`、`e2e/analytics.spec.ts`、`e2e/web-ui.spec.ts`、`apps/ios-native/Packages/PicsewDesignSystem/Tests/PicsewDesignSystemTests/PicsewDesignSystemTests.swift` 与 `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`。
- 结果与证据 — `npm run check` 零错误（7 条既有 Playwright 警告），`npm run test:unit` 18 文件 91/91 通过，`npm run build` 成功，`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过，`npm run ios:harness:check` 通过。使用系统 Chrome 运行 `PICSEW_VIDEO_E2E=1 npx playwright test e2e/analytics.spec.ts e2e/web-ui.spec.ts` 28/28 通过、`e2e/picsew.spec.ts --grep-invert "\[video\]"` 4/4 通过，并目检亮/暗模式错误横幅截图无遮挡与对比度问题。剩余风险：Linux 沙箱未安装 Swift/Xcode 且缺少私有录屏样本，未在本地运行 `xcodebuild`/Swift 单测与全量 `npm run test:video:gate`，需由 macOS CI（`ios-native-harness.yml`）与 GitHub Actions `deploy.yml` 补充验证。

## 2026-12-30 · typed-failure-codes-02 · 改动前

- 问题与原因 — `typed-failure-codes`。将最新的 `origin/main`（含 V2 位姿图优化、`FrameSource` 抽象与 `ProcessingFailureReason`）合并到特性分支时，在错误处理、文案与上传组件存在合并冲突。需在保留主分支全部 V2 改进与 `ProcessingError` / `onFailureReason` 契约的前提下，将 `ProcessingFailureReason` 映射到共享 `StitchingFailureCode`，保持内联语义错误横幅与“反馈问题”入口正常工作。
- 预期 — 合并后所有单元测试、类型检查、构建、E2E 冒烟与日志门禁均通过，不丢失主分支的 `FrameSource` / `processFrameSource` / `ProcessingFailureReason` 能力，也不回退本 PR 的类型化错误横幅与反馈跳转体验。
- 环境 — 特性分支合并 `origin/main`（`cbf8df1`），Linux 沙箱验证 `npm run check`、`npm run test:unit`、`npm run build`、Playwright E2E 与 `npm run log:check`。

## 2026-12-30 · typed-failure-codes-02 · 评估后

- 实际改动 — 在 `src/lib/stitching-errors.ts` 新增 `mapProcessingFailureReasonToCode` 映射 `ProcessingFailureReason` 到 `StitchingFailureCode`；在 `src/lib/scroll-trajectory.ts` 保留主分支 V2 位姿图改进与 `ProcessingError`；在 `src/lib/picsew.ts` 融合 `FrameSource`、`createBrowserVideoFrameSource`、`stitchFrameSourceToMat`、`processFrameSource` 与 `processVideo` 的类型化返回值及 `onFailureReason` 回调；在 `src/App.tsx`、`src/components/VideoUpload.tsx`、`src/locales/en.json`、`src/locales/zh.json` 保留内联错误横幅与 `Report issue` 入口并兼容 `output_too_large` 提示；更新 `src/lib/scroll-v2.test.ts` 中 `processVideo` 返回状态断言。
- 结果与证据 — `npm run check` 零错误（7 条既有 Playwright 警告），`npm run test:unit` 18 文件 107/107 通过，`npm run build` 成功，`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过，`npm run ios:harness:check` 通过，`PICSEW_VIDEO_E2E=1 npx playwright test e2e/analytics.spec.ts e2e/web-ui.spec.ts` 28/28 通过。

## 2026-12-30 · processing-cancellation-01 · 改动前

- 问题与原因 — `processing-cancellation`。Web 和原生 iOS 在拼接处理期间均未提供取消按钮，也未向流水线传递取消信号；同时处理页仍允许打开反馈/指南导航，导致用户选错视频或处理变慢时只能强退或刷新，或跳转反馈页后后台继续运行并令上传页按钮长期禁用。拟在 Web 使用 `AbortController`/`AbortSignal`、在 iOS 使用可取消 `Task` 与 `Task.checkCancellation()` 实现一键协作取消，释放中间内存并在处理期间锁定次级导航。详见 `docs/features/cooperative-processing-cancellation.md`。
- 预期 — Web 和 iOS 处理中点击“取消”可在单帧/单阶段边界内中止任务，清理 OpenCV `Mat` 与画布/结果缓存，抑制迟到回调，回到上传页并保留已选视频与可用状态，显示中性取消提示而非错误告警；处理中无法进入反馈或引导页；既有拼接输出与基线测试保持不变。
- 环境 — 基线 `main`，Linux 沙箱 Node 22 + Vitest + Playwright + ESLint/TypeScript 验证 Web 端，并补充原生 iOS 取消、过时回调抑制与导航锁定的 Swift 单元测试（沙盒无 Xcode，Swift 编测由 macOS CI 校验）。

## 2026-12-30 · processing-cancellation-01 · 评估后

- 实际改动 — 基于 `main` 完成文档 `docs/features/cooperative-processing-cancellation.md`。Web 端在 `src/lib/picsew.ts` 为 `processVideo`、`extractFrames`、`seekTo`、`readVideoFrame` 及各拼接阶段接入 `AbortSignal` 协作取消并确保 `finally` 释放全部 OpenCV `Mat`；`src/App.tsx` 按次创建 `AbortController`、抑制过期回调、清理画布并在取消时弹出中性提示返回上传页同时锁定导航；`src/components/ProcessingView.tsx` 渲染次级取消按钮；`src/components/AppUtilityMenu.tsx` 支持禁用态；`src/styles/product.css`、`src/locales/en.json` 和 `src/locales/zh.json` 补齐样式与中英文文案；`src/lib/picsew-result.test.ts`、`src/components/ProcessingView.test.tsx`、`src/components/AppUtilityMenu.test.tsx` 和 `e2e/web-ui.spec.ts` 增加取消、资源释放、过时回调抑制与锁定导航测试。原生 iOS 端在 `apps/ios-native/Packages/PicsewMedia/Sources/PicsewMedia/PicsewMedia.swift` 与 `apps/ios-native/Packages/PicsewAppCore/Sources/PicsewAppCore/PicsewAppCore.swift` 各阶段及帧提取循环加入 `Task.checkCancellation()`；`apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift` 持有可取消 `Task` 并提供 `cancelProcessing()`、过时回调过滤及中性状态提示；`apps/ios-native/PicsewApp/Core/PicsewAppShell.swift` 和 `apps/ios-native/PicsewApp/App/PicsewRootView.swift` 在 `.processing` 隐藏反馈按钮；`apps/ios-native/PicsewApp/Features/Processing/ProcessingFeature.swift` 与 `apps/ios-native/PicsewApp/Features/Upload/UploadFeature.swift` 呈现取消按钮与中性状态提示；`apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift` 和 `apps/ios-native/Packages/PicsewAppCore/Tests/PicsewAppCoreTests/PicsewAppCoreTests.swift` 增加单元测试。
- 结果与证据 — `npm run test:unit` 90/90 通过（含新增单帧中止与 `Mat` 释放单测）；`npm run check` 零错误（7 条既有警告）；`npm run build` 成功；`PICSEW_VIDEO_E2E=1 npx playwright test e2e/web-ui.spec.ts e2e/analytics.spec.ts e2e/picsew.spec.ts --grep-invert "\[video\]" --project=chrome-video` 32/32 通过（含新增取消与锁定导航端到端用例，并微调桌面处理卡片间距以维持 <=360px 高度约束）；真实视频 `test-video.mp4` 端到端拼接通过；`node --test scripts/agent/check-improvement-log.test.mjs`、`npm run ios:harness:check` 和 `npm run ios:harness:test` 均通过。剩余风险：Linux 沙箱未安装 Xcode/Swift 工具链且缺少私有录屏样本，原生 Swift 编译/测试与完整双浏览器视频回归门禁需在 macOS CI 与完整本地环境中复验。

## 2026-12-30 · processing-cancellation-02 · 改动前

- 问题与原因 — `processing-cancellation`。合并 `main` 最新提交（`FrameSource` 抽象、`onFailureReason` 与无浏览器 FFmpeg 视频门禁）时，与本分支的协作取消改动在 `PICSEW-IMPROVEMENT-LOG.md`、`src/App.tsx` 与 `src/lib/picsew.ts` 产生冲突，同时 `processVideo` 第 6 参改为 `onFailureReason`，需将 `signal` 顺延至第 7 参并同步适配 `createBrowserVideoFrameSource`、`processFrameSource` 与取消测试。
- 预期 — 完整保留 `main` 的 `FrameSource` 与失败原因透传能力，以及本分支的 `AbortSignal` 协作取消与导航锁定行为；合并后 `npm run check`、`npm run test:unit`、`npm run build`、取消端到端用例与 `npm run log:check` 全部通过。
- 环境 — 分支 `stitch/cancel-stitching-and-lock-navigation-jm0-af5b4fae-9848-4f99-959f-4384ec268286` 合并 `origin/main`（`cbf8df1`），Linux 沙箱 Node 22 + Vitest + Playwright Chrome。

## 2026-12-30 · processing-cancellation-02 · 评估后

- 实际改动 — 合并 `origin/main` 并解决冲突：在 `src/lib/picsew.ts` 将 `AbortSignal` 接入 `createBrowserVideoFrameSource`、`stitchFrameSourceToMat`、`processFrameSource` 及 `processVideo`（置于 `onFailureReason` 之后）并在各解码与补帧循环检查取消；在 `src/App.tsx` 同时传入 `onFailureReason` 与 `controller.signal`，取消时一并清理 `processingFailureReason` 并在 `exportCanvasToImageUrl` 后拦截过期运行；更新 `src/lib/picsew-result.test.ts` 与 `e2e/web-ui.spec.ts` 的 `processVideo` 签名调用。
- 结果与证据 — `npm run check` 0 错误（7 条既有警告）；`npm run test:unit` 18/18 文件、106/106 项通过；`npm run build` 成功；Playwright Chrome 取消与锁定导航端到端用例通过（1/1）；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过，`npm run log:check` 通过。

## 2026-12-30 · static-screenshot-stitching-10 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #82（`1c2b9c7`，类型化拼接失败码与内联恢复横幅）和 #86（`0fb1089`，拼接过程协作取消与导航锁定），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md`、`src/App.tsx`、`src/components/VideoUpload.tsx`、`src/components/VideoUpload.test.tsx`、`src/locales/en.json`、`src/locales/zh.json`、`e2e/analytics.spec.ts`、`e2e/web-ui.spec.ts`、`apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift` 及 `apps/ios-native/PicsewApp/Features/Upload/UploadFeature.swift` 发生合并冲突，且 `apps/ios-native/PicsewApp/Core/PicsewFailurePresentation.swift` 中对 `PicsewMediaError` 的 `switch` 需穷举覆盖新增的静态截图错误分支。
- 预期 — 在不改写提交历史的前提下合并 `origin/main`（`0fb1089`），完整保留静态截图拼接、类型化错误横幅和协作取消/导航锁定能力，并为静态截图拼接接入 `AbortSignal` 与 `Task.checkCancellation()` 协作取消；全部检查、单元测试、构建、非视频 E2E 与日志门禁均通过。
- 环境 — 基于 `8d2fe86` 合并 `origin/main`（`0fb1089`），Linux 沙箱 Node 22 + Vitest + TypeScript + ESLint + Chromium Playwright；无头 FFmpeg 视频门禁、WebKit E2E 与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-10 · 评估后

- 实际改动 — 合并 `origin/main`（`0fb1089`，合入 `docs/features/typed-failure-codes-error-banners.md`、`docs/features/cooperative-processing-cancellation.md`、`src/lib/stitching-errors.ts`、`src/lib/analytics-events.ts`、`src/lib/analytics-events.test.ts`、`src/lib/picsew-result.test.ts`、`src/lib/scroll-v2.test.ts`、`src/components/AppUtilityMenu.tsx`、`src/components/AppUtilityMenu.test.tsx`、`src/components/FeedbackForm.tsx`、`src/components/ProcessingView.tsx`、`src/components/ProcessingView.test.tsx`、`src/styles/product.css`、`apps/ios-native/Packages/PicsewDesignSystem/Sources/PicsewDesignSystem/PicsewDesignSystem.swift`、`apps/ios-native/Packages/PicsewDesignSystem/Tests/PicsewDesignSystemTests/PicsewDesignSystemTests.swift`、`apps/ios-native/Packages/PicsewMedia/Sources/PicsewMedia/PicsewMedia.swift`、`apps/ios-native/Packages/PicsewAppCore/Tests/PicsewAppCoreTests/PicsewAppCoreTests.swift`、`apps/ios-native/PicsewApp/App/PicsewRootView.swift`、`apps/ios-native/PicsewApp/Core/PicsewAppShell.swift`、`apps/ios-native/PicsewApp/Features/Processing/ProcessingFeature.swift`、`apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`）；在 `src/lib/picsew.ts` 为 `processImages` 增加可选 `AbortSignal` 支持，在 `src/App.tsx` 为静态截图处理接入取消控制与 `lastFailureCode` 清理，在 `src/components/VideoUpload.tsx`、`src/components/VideoUpload.test.tsx`、`src/locales/en.json`、`src/locales/zh.json`、`e2e/analytics.spec.ts`、`e2e/web-ui.spec.ts` 融合静态截图校验提示与类型化错误横幅及取消用例；在 `apps/ios-native/PicsewApp/Core/PicsewFailurePresentation.swift` 穷举映射新增 `PicsewMediaError` 分支，在 `apps/ios-native/Packages/PicsewAppCore/Sources/PicsewAppCore/PicsewAppCore.swift`、`apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift` 与 `apps/ios-native/PicsewApp/Features/Upload/UploadFeature.swift` 融合静态截图导入/拼接、协作取消与错误状态清理；更新 `PICSEW-IMPROVEMENT-LOG.md` 保留分支既有记录前缀并追加合入与本次合并记录。
- 结果与证据 — `npm run check` 0 错误（7 条既有警告）；`npm run test:unit` 20 个测试文件 134/134 项通过；`npm run build` 成功；`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"` 45/45 项通过（含静态截图、类型化错误横幅与取消处理端到端用例）；`npx prettier --check`（改动 Web 文件）、`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，相关视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · feedback-validation-01 · 改动前

- 问题与原因 — `feedback-validation`。Web 反馈表单在输入过短或格式非法时直接把原始 `ZodError` JSON 数组渲染到错误提示条；功能建议硬编码 `willingToTestBeta: true`；未上传视频或提交功能建议时仍显示空的诊断信息卡片；未配置 `VITE_FEEDBACK_ENDPOINT` 时展示面向开发者的后端接入文案；原生 iOS 的 `Send feedback` 链接指向空白 GitHub Issues 地址，丢弃用户已输入文本。拟在不新增后端服务的前提下改为 `safeParse` 结构化字段校验、内联本地化提示、显式测试同意勾选、按需展示诊断信息，并为 Web 和 iOS 增加预填 GitHub Issue 与复制回退。
- 预期 — 短文本或非法邮箱在对应字段下方显示本地化纯文本错误与字数计数，不出现 `ZodError` 或 JSON；未上传视频时不展示空诊断块；功能建议默认 `willingToTestBeta: false` 且可手动勾选；未配置远程接口时展示面向用户的 GitHub 预填链接与复制按钮（长日志截断在 6000 字符内），同时保持 `VITE_FEEDBACK_ENDPOINT` 远程提交兼容；iOS 点击 `Send feedback` 携带用户输入到 GitHub `title` 与 `body` 参数并提供复制按钮。
- 环境 — 基线 `977a462`，Linux 沙箱 Node 22 + Vitest + Playwright (Chrome) + Vite；iOS Swift 测试将在 macOS CI (`ios-native-harness.yml`) 执行。

## 2026-12-30 · feedback-validation-01 · 评估后

- 实际改动 — 基于 `977a462`，新增 `docs/features/feedback-validation-and-github-fallback.md` 记录设计。`src/lib/feedback.ts` 增加面向用户的校验文案与 `validateFeedbackSubmission` (`safeParse`)；`src/lib/feedback-client.ts` 抛出结构化 `FeedbackValidationError` 并新增 `buildGitHubFeedbackUrl`（长日志二分截断至 5800 字符以内，保留 `VITE_FEEDBACK_ENDPOINT` 兼容）。`src/locales/en.json` 和 `src/locales/zh.json` 补全双语内联校验、测试同意、GitHub 预填与复制文案并移除开发者本地队列提示。`src/components/FeedbackForm.tsx`、`src/components/FeedbackPage.tsx` 和 `src/styles/product.css` 实现并排 Stage/Severity、内联红字校验与字数统计、默认未勾选的测试版同意框、按需诊断摘要和本地回退操作。`apps/ios-native/PicsewApp/Features/Feedback/FeedbackFeature.swift` 新增 `FeedbackGitHubIssueBuilder`、字数引导与 `Copy feedback`。`src/lib/feedback-client.test.ts`、`e2e/picsew.spec.ts` 和 `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift` 补充单测与端到端测试。
- 结果与证据 — `npm run check`（ESLint + `tsc --noEmit`）0 错误（7 条既有测试文件警告）；`npm run test:unit` 18 文件 90/90 通过；Playwright Chrome 反馈与布局测试 4/4 通过并截图核对布局与内联校验样式；`npm run build` 成功；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过。剩余风险：Linux 沙箱缺少 Xcode/Swift 工具链，未在本地运行 `swift test` / `xcodebuild` 与全量视频回归门禁，将由 GitHub Actions 的 `ios-native-harness.yml` 与 `deploy.yml` 验证。

## 2026-12-30 · feedback-validation-02 · 改动前

- 问题与原因 — `feedback-validation`。PR #83 在 GitHub Actions `Test and Build` (`deploy.yml`) 中失败。`deploy.yml` 在 workflow 级 `env` 注入了 `VITE_FEEDBACK_ENDPOINT` 与 `VITE_FEEDBACK_ANON_KEY`，导致 `playwright.config.ts` 启动的 Vite dev server 继承了远程反馈接口；`e2e/picsew.spec.ts` 新增的本地队列与 GitHub 回退端到端测试在点击 Submit 后走远程 `fetch` 路径而非 `local_queue`，既导致断言失败，也会在 CI 中向生产反馈接口发送测试数据。拟在 `playwright.config.ts` 的 `webServer.env` 中显式清空 `VITE_FEEDBACK_ENDPOINT` 和 `VITE_FEEDBACK_ANON_KEY`，确保 E2E 测试环境确定且隔离，同时不影响 `npm run build` 打包时读取 CI 环境变量。
- 预期 — 即使外层 shell 或 CI workflow 设置了 `VITE_FEEDBACK_ENDPOINT` 与 `VITE_FEEDBACK_ANON_KEY`，Playwright E2E 测试也能稳定命中 `local_queue` 与预填 GitHub 回退路径并通过全部测试，且 `npm run build` 行为不变。
- 环境 — 基线 `b0b3108`，Linux 沙箱 Node 22 + Vitest + Playwright (Chrome) + Vite，显式注入 `VITE_FEEDBACK_ENDPOINT` 复现失败与验证修复。

## 2026-12-30 · feedback-validation-02 · 评估后

- 实际改动 — 基于 `b0b3108`，在 `playwright.config.ts` 构造 `webServerEnv` 并显式将 `VITE_FEEDBACK_ENDPOINT` 与 `VITE_FEEDBACK_ANON_KEY` 置空后传入 `webServer.env`，避免 Playwright 启动的 Vite dev server 继承 CI workflow 中的生产反馈接口。
- 结果与证据 — 修复前在注入 `VITE_FEEDBACK_ENDPOINT=https://example.invalid/feedback` 时，`e2e/picsew.spec.ts` 反馈用例 2/2 失败（超时等待 `role="status"`）；修复后在相同环境变量注入下复测 `e2e/picsew.spec.ts` 反馈用例 6/6 通过（桌面与移动端），且 `npm run check`、`npm run test:unit`、`npm run build` 与 `npm run log:check` 均通过。剩余风险：本地沙箱未安装与 Playwright 1.51.0 协议匹配的 WebKit 二进制，WebKit 项目将在 GitHub Actions `deploy.yml` 中运行验证。

## 2026-12-30 · static-screenshot-stitching-11 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #83（`b84e1be`，反馈表单内联校验、显式测试同意与预填 GitHub Issue 回退），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突。
- 预期 — 在不改写提交历史的前提下合并 `origin/main`（`b84e1be`），保留分支既有日志前缀并合入反馈校验与 GitHub 回退改动；全部代码检查、单元测试、构建、非视频 E2E 与日志门禁均通过。
- 环境 — 基于 `feedeeb` 合并 `origin/main`（`b84e1be`），Linux 沙箱 Node 22 + Vitest + TypeScript + ESLint + Chromium Playwright；无头 FFmpeg 视频门禁、WebKit E2E 与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-11 · 评估后

- 实际改动 — 合并 `origin/main`（`b84e1be`，自动合入 `docs/features/feedback-validation-and-github-fallback.md`、`playwright.config.ts`、`src/lib/feedback.ts`、`src/lib/feedback-client.ts`、`src/lib/feedback-client.test.ts`、`src/components/FeedbackForm.tsx`、`src/components/FeedbackPage.tsx`、`src/locales/en.json`、`src/locales/zh.json`、`src/styles/product.css`、`e2e/picsew.spec.ts`、`apps/ios-native/PicsewApp/Features/Feedback/FeedbackFeature.swift` 与 `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`）；解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突，保留分支既有记录前缀并追加合入与本次合并记录。
- 结果与证据 — `npm run check` 0 错误（7 条既有警告）；`npm run test:unit` 20 个测试文件 138/138 项通过；`npm run build` 成功；`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"` 46/46 项通过（含静态截图、类型化错误横幅、取消处理及反馈内联校验/GitHub 回退端到端用例）；`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，相关视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · unified-export-sheet-01 · 改动前

- 问题与原因 — `unified-export-sheet`。Web 与原生 iOS 当前仅导出单张原高度 PNG 并硬编码文件名（`long-screenshot.png` / `picsew-<uuid>.png`），超长截图在聊天应用中易被压缩模糊，也缺少 PDF 归档与自动切片能力。拟保留现有单次点击保存原图 PNG 路径，在 Web 与原生 iOS 预览页新增统一导出面板，本地实现 PNG、JPG（60%–95% 质量与体积估算）、PDF（单页与 A4 分页）以及按比例切片（Web 打包 ZIP 与多文件分享，iOS 批量写入相册与多文件 ShareLink），不引入第三方运行时依赖，详见 `docs/features/unified-export-sheet.md`。
- 预期 — 默认一键保存原图 PNG 的点击步数与行为保持不变；自定义导出可在 3 步内完成，输出文件名与所选格式匹配（`.png`/`.jpg`/`.pdf`/`.zip`）；切片按顺序编码并释放临时画布缓冲以控制内存；导出失败时保留预览页并展示清晰错误提示；单测覆盖 JPG 质量编码/估算、PDF 头与分页、ZIP 结构及切片边界，UI 端到端测试验证导出面板交互与多视口布局无溢出。
- 环境 — 基线 `977a462`，Linux 沙箱执行 `npm run check`、`npm run test:unit`、`npm run test:e2e:smoke`、`npm run build`、`npm run log:check` 与截图核验；原生 iOS Swift 代码与单测按 Apple 原生框架实现，待 macOS GitHub Actions 工作流验证。

## 2026-12-30 · unified-export-sheet-01 · 评估后

- 实际改动 — 基于 `977a462` 实现统一导出面板。文档位于 `docs/features/unified-export-sheet.md`。Web 导出引擎新增零依赖本地打包与编码模块 `src/lib/export-zip.ts`、`src/lib/export-pdf.ts` 与 `src/lib/export-engine.ts`，扩展 `src/lib/native-media.ts` 支持多文件 `navigator.share` 及 ZIP 回退；`src/App.tsx` 在预览期间保留拼接画布并处理自定义导出/分享，`src/components/PreviewView.tsx`、`src/components/ExportOptionsSheet.tsx` 与 `src/styles/product.css` 实现保留一键原图保存的统一导出面板，`src/locales/en.json` 与 `src/locales/zh.json` 补全中英文文案。原生 iOS 以 `apps/ios-native/PicsewApp/Core/PicsewStitchedImage+Export.swift` 替换 `apps/ios-native/PicsewApp/Core/PicsewStitchedImage+PNG.swift`（使用 `ImageIO`、`CGPDFContext` 与 `CGImage.cropping(to:)`），扩展 `apps/ios-native/PicsewApp/Core/PicsewSystemClient.swift`、`apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift`、`apps/ios-native/PicsewApp/Core/PicsewAutomationSupport.swift`、`apps/ios-native/HostApp/App/PicsewHostApp.swift` 与 `apps/ios-native/PicsewApp/Features/Preview/PreviewFeature.swift` 支持单次 `PHPhotoLibrary` 批量保存与多文件 `ShareLink`。测试新增或更新 `src/lib/export-engine.test.ts`、`src/lib/native-media.test.ts`、`src/components/PreviewView.test.tsx`、`e2e/web-ui.spec.ts` 与 `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`。
- 结果与证据 — `npm run check` 零错误（7 条原有警告），`npm run test:unit` 19 个文件 99/99 通过，`npm run build` 成功；基于本机预装 Google Chrome 运行 Playwright 非视频 E2E（`e2e/web-ui.spec.ts` 17/17、`e2e/analytics.spec.ts` + `e2e/picsew.spec.ts` 15/15 全部通过），验证了 JPG 切片 ZIP 魔数 `PK\x03\x04`、A4 分页 PDF `%PDF-1.4` 头与分页及移动端/暗色/大字号无溢出，并人工检查了导出面板截图。限制：当前 Linux 沙箱无 Xcode/Swift 工具链，原生 iOS `swift test` 与 `npm run ios:harness:smoke` 需在 macOS CI 工作流中验证；全量视频回归门禁未在无私有录屏的沙箱中运行，本次未修改视频拼接算法。

## 2026-12-30 · static-screenshot-stitching-12 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #84（`c4f5bbc`，Web 与原生 iOS 统一导出面板，支持 PNG/JPG/PDF 与切片导出），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md`、`apps/ios-native/HostApp/App/PicsewHostApp.swift`、`apps/ios-native/PicsewApp/Core/PicsewSystemClient.swift`、`e2e/web-ui.spec.ts` 与 `src/lib/native-media.test.ts` 发生合并冲突，且自动合入的 `apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift` 残留对只读计算属性 `shareURL` 的赋值、`src/App.tsx` 的静态截图导出路径未写入 `imageDimensions`。
- 预期 — 在不改写提交历史的前提下合并 `origin/main`（`c4f5bbc`），解决全部 5 处冲突并修复静态截图路径与统一导出面板的状态衔接（`shareURLs`/`customShareURLs` 与 `imageDimensions`）；全部代码检查、单元测试、构建、非视频 E2E 与日志门禁均通过。
- 环境 — 基于 `bde8aa3` 合并 `origin/main`（`c4f5bbc`），Linux 沙箱 Node 22 + Vitest + TypeScript + ESLint + Chromium Playwright；无头 FFmpeg 视频门禁、WebKit E2E 与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-12 · 评估后

- 实际改动 — 合并 `origin/main`（`c4f5bbc`，合入 `docs/features/unified-export-sheet.md`、`src/components/ExportOptionsSheet.tsx`、`src/components/PreviewView.tsx`、`src/components/PreviewView.test.tsx`、`src/lib/export-engine.ts`、`src/lib/export-engine.test.ts`、`src/lib/export-pdf.ts`、`src/lib/export-zip.ts`、`src/lib/native-media.ts`、`src/locales/en.json`、`src/locales/zh.json`、`src/styles/product.css`、`apps/ios-native/PicsewApp/Core/PicsewAutomationSupport.swift`、`apps/ios-native/PicsewApp/Core/PicsewStitchedImage+Export.swift`、移除 `apps/ios-native/PicsewApp/Core/PicsewStitchedImage+PNG.swift`、`apps/ios-native/PicsewApp/Features/Preview/PreviewFeature.swift` 与 `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`）；解决 `apps/ios-native/HostApp/App/PicsewHostApp.swift`、`apps/ios-native/PicsewApp/Core/PicsewSystemClient.swift`、`src/lib/native-media.test.ts` 与 `e2e/web-ui.spec.ts` 的合并冲突，同时在 `apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift` 中将 `selectImages`/`appendImages` 内的 `shareURL = nil` 更新为清空 `shareURLs` 与 `customShareURLs`，并在 `src/App.tsx` 的静态截图完成路径补充 `setImageDimensions` 以供导出面板直接读取尺寸；解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突，保留分支既有记录前缀并追加合入与本次合并记录。
- 结果与证据 — `npm run check` 0 错误（7 条既有警告）；`npm run test:unit` 21 个测试文件 151/151 项通过；`npm run build` 成功；`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"` 47/47 项通过（含静态截图拼接与统一导出面板 ZIP/PDF 端到端用例）；`npx prettier --check` 校验修改的 TypeScript 文件通过；`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，相关视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · toast-header-clearance-01 · 改动前

- 问题与原因 — `toast-header-clearance`。`src/App.tsx` 中的 `<Toaster position="top-center" theme={theme} />` 使用 Sonner 默认顶部偏移，在移动端直接覆盖 `.product-preview-header`（`New capture`、标题与 `1×` 缩放按钮）。CI `mobile-webkit` 执行 `e2e/analytics.spec.ts` 的 `download_error` 用例时，错误 toast 拦截点击，Playwright 重试点击悬停导致 toast 展开并暂停自动消失，拖满 900s 超时后 retry #1 才秒过（PR #78 `52754893723` 与 PR #84 `52781584584` 均耗时 ~19m）。不选择移至底部（可能遮挡主操作栏），也不选择在测试中 force click 或手动关 toast（会掩盖真实遮挡）。拟在 `src/App.tsx` 为 `Toaster` 设置 `offset={{ top: 76 }}` 与 `mobileOffset={{ top: 76 }}`（`sonner@2.0.3` 原生支持），并在 `e2e/analytics.spec.ts` 为 `New capture` 点击加 `{ timeout: 15_000 }`。详见 `docs/fixes/toast-header-clearance.md`。
- 预期 — 错误/提示 toast 显示在顶部导航栏下方，不遮挡 `New capture` 与缩放按钮；`mobile-webkit` `download_error` 首次点击即成功，CI 时长回到 ~3–4m；即使未来出现回归也在 15s 内快速失败而非卡满 15m；其余页面、构建与视频门禁不受影响。
- 环境 — 基线 `c4f5bbc`，Linux 沙箱执行 `npm run check`、`npm run test:unit`、`npm run build`、`npm run test:video:gate`；三端浏览器 E2E（含 `mobile-webkit`）由 GitHub Actions `deploy.yml` 复测验证。

## 2026-12-30 · toast-header-clearance-01 · 评估后

- 实际改动 — 基于 `c4f5bbc`，新增 `docs/fixes/toast-header-clearance.md` 记录根因、方案取舍与验证计划；在 `src/App.tsx` 为 `<Toaster>` 增加 `offset={{ top: 76 }}` 与 `mobileOffset={{ top: 76 }}`，使顶部 toast 落在导航栏下方而不遮挡 `New capture` 与缩放按钮；在 `e2e/analytics.spec.ts` 为 `download_error` 用例中的 `New capture` 点击设置 `{ timeout: 15_000 }` 避免未来遮挡再次拖满 900s 超时。
- 结果与证据 — `npm run check` 0 错误（7 条既有 Playwright 警告）；`npm run test:unit` 19 文件 136/136 通过；`npm run build` 成功（8.74s）；随后由 Husky pre-commit 执行 `npm run test:video:gate` 并由 GitHub Actions `deploy.yml` 复测 `chromium`、`firefox` 与 `mobile-webkit`（重点确认 `download_error` 首次点击通过且不再出现 ~19m 重试超时）。剩余风险：若后续顶部导航栏高度随大字号显著增加，76px 偏移可能需要进一步动态测量或改用 CSS 变量。

## 2026-12-30 · static-screenshot-stitching-13 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #87（`13ea3b5`，顶部 toast 避让导航栏修复），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突。
- 预期 — 在不改写提交历史的前提下合并 `origin/main`（`13ea3b5`），保留分支既有日志前缀并解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突；全部代码检查、单元测试、构建、非视频 E2E 与日志门禁均通过。
- 环境 — 基于 `fc121c6` 合并 `origin/main`（`13ea3b5`），Linux 沙箱 Node 22 + Vitest + TypeScript + ESLint + Chromium Playwright；无头 FFmpeg 视频门禁、WebKit E2E 与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-13 · 评估后

- 实际改动 — 合并 `origin/main`（`13ea3b5`，合入 `docs/fixes/toast-header-clearance.md`、`src/App.tsx` 的 `<Toaster>` `offset`/`mobileOffset` 顶部偏移与 `e2e/analytics.spec.ts` 的 `New capture` 超时设置）；解决 `PICSEW-IMPROVEMENT-LOG.md` 合并冲突，保留分支既有记录前缀并追加合入与本次合并记录。
- 结果与证据 — `npm run check` 0 错误（7 条既有警告）；`npm run test:unit` 21 个测试文件 151/151 项通过；`npm run build` 成功（8.37s）；`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"` 47/47 项通过（含 `e2e/analytics.spec.ts` 的 `download_error` 与静态截图拼接用例）；`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，相关视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-29 · preview-label-in-name-01 · 改动前

- 问题与原因 — `preview-label-in-name`。Playwright 与 axe-core 审计发现 `src/components/PreviewView.tsx` 顶部按钮违反 WCAG 2.2 SC 2.5.3（Label in Name / F96）：`.product-zoom-toggle` 可见文本为 `1×` / `2×`，但中英文 `aria-label`（`preview.actions.zoomIn`、`preview.actions.zoomOut`）未包含 `1×` / `2×`；中文 `.product-new-capture` 可见文本为 `新建`，但 `aria-label`（`preview.actions.startOver`）为 `重新创建`，未包含 `新建`。相比修改可见布局，按 WCAG Technique G208 调整多语言 `aria-label` 文案使其以可见文本开头可零视觉改动修复语音控制与屏幕阅读器一致性。详见 `docs/features/preview-accessible-names.md`。
- 预期 — 中英文环境下 `.product-new-capture` 和 `.product-zoom-toggle`（`1×` 与 `2×` 两种状态）的可访问名称均以各自可见文本开头（使用 U+00D7 `×`）；保持英文 `preview.actions.startOver` 为 `New capture`、保持 `aria-pressed`、缩放行为、样式与既有分析/UI 测试兼容。
- 环境 — 基线 `977a462`，本地 Node 22、Vitest、ESLint、TypeScript、Vite 构建与 Playwright 浏览器验证（覆盖中英文及 1×/2× 缩放状态）。

## 2026-12-29 · preview-label-in-name-01 · 评估后

- 实际改动 — 基于 `977a462`。新增 `docs/features/preview-accessible-names.md` 记录无障碍问题与方案。更新 `src/locales/en.json` 中 `preview.actions.zoomIn` 为 `1×, zoom to 2×`、`preview.actions.zoomOut` 为 `2×, fit width`（保留 `startOver` 为 `New capture`）。更新 `src/locales/zh.json` 中 `preview.actions.startOver` 为 `新建长截图`、`preview.actions.zoomIn` 为 `1×，放大到 2×`、`preview.actions.zoomOut` 为 `2×，适应宽度`。在 `src/components/PreviewView.test.tsx` 增加中英文可见标签与可访问名称一致性单测。在 `e2e/web-ui.spec.ts` 更新缩放按钮精确可访问名称选择器。确认 `src/components/PreviewView.tsx` 绑定与 `aria-pressed` 保持不变。
- 结果与证据 — `npm run check` 零错误（7 条原有警告），`npm run test:unit` 18 文件 87 项通过，`npm run build` 成功，`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过。使用本机预装 Chrome 运行 `e2e/web-ui.spec.ts` 与 `e2e/analytics.spec.ts` 27/27 通过；实机浏览器脚本验证 `en-US` 与 `zh-CN` 下 `.product-new-capture` 与 `.product-zoom-toggle`（`1×`/`2×` 状态及 `aria-pressed`）均以可见文本开头且视觉布局无变化。沙盒缺少 Playwright 默认 `chromium_headless_shell-1161` 与 WebKit 对应版本及本地私有视频样本，故未在沙盒执行 `npm run test:video:gate`，需依赖 CI/本地完整视频门禁验证（本次改动仅涉及多语言文案与测试，未触及拼接算法）。

## 2026-12-29 · web-doc-lang-sync-01 · 改动前

- 问题与原因 — `web-doc-lang-sync`。`index.html` 固定 `lang="en"`，`src/i18n.ts` 初始化 `i18next` 与 `LanguageDetector` 后未在启动或 `languageChanged` 时同步 `document.documentElement.lang`（WCAG 2.2 SC 3.1.1 / H57）；`src/components/LanguageSwitcher.tsx` 渲染的异语言文案（`"中文"`、`"English"`、`"切换到中文"`、`"Switch to English"`）缺少 `lang` 属性（WCAG 2.2 SC 3.1.2 / H58）。详见 `docs/features/web-document-lang-sync.md`。拟在 `src/i18n.ts` 归一化语言并安全同步 `<html lang>`，在 `LanguageSwitcher` 为可见与 `sr-only` 标签添加 `lang={targetLang}`，避免修改 `SEO.tsx` 的 `Helmet` `htmlAttributes` 以免互相覆盖。
- 预期 — 启动及切换 `en`/`zh`、区域标签（`zh-CN`/`en-US`）和不支持语言（`fr-FR` 回退 `en`）时，`document.documentElement.lang` 始终与渲染文案一致；无 DOM 环境下不抛错；`LanguageSwitcher` 在 `showLabel` 两种模式下均正确标注 `lang` 与 `title`；视觉布局与翻译文案保持不变。
- 环境 — 基线 `977a462`，Node/Vitest 单元测试、TypeScript 类型检查、ESLint、Vite 构建与无头浏览器验证。

## 2026-12-29 · web-doc-lang-sync-01 · 评估后

- 实际改动 — 基于 `977a462`。新增设计文档 `docs/features/web-document-lang-sync.md`。在 `src/i18n.ts` 新增并导出 `resolveDocumentLanguage` 与 `syncDocumentLanguage`（带 `typeof document !== "undefined"` 防护），在 `i18n.on("languageChanged", ...)` 与 `i18n.init(...).then(...)` 中同步 `document.documentElement.lang`。在 `src/components/LanguageSwitcher.tsx` 基于 `resolvedLanguage ?? language` 计算 `targetLang`，为可见标签与 `sr-only` `<span>` 添加 `lang={targetLang}` 并保持 `title` 一致。新增单测 `src/i18n.test.ts` 与 `src/components/LanguageSwitcher.test.tsx`。
- 结果与证据 — `npm run test:unit` 20 个文件 94/94 通过；`npm run check` 零错误、7 条原有 `e2e/` 警告；`npm run build` 成功；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过；本地 `vite preview` + 无头 Chrome 实测验证英文/中文切换及 `zh-CN`/`fr-FR` 启动均同步 `<html lang>` 且 `LanguageSwitcher` 输出正确 `lang` 属性与视觉布局。沙盒缺少匹配 Playwright 1.51.0 版本的内置浏览器二进制，本地未执行 `npm run test:e2e:smoke` 与 `npm run test:video:gate`，需由 CI 补全 E2E 验证。

## 2026-12-30 · static-screenshot-stitching-14 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #67（`e3465b7`，预览页顶部按钮无障碍名称与可见标签对齐）与 #70（`95472aa`，同步 `<html lang>` 与语言切换器 `lang` 标注），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突。
- 预期 — 在不改写提交历史的前提下合并 `origin/main`（`95472aa`），保留分支既有日志前缀并解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突；全部代码检查、单元测试、构建、非视频 E2E 与日志门禁均通过。
- 环境 — 基于 `e277de0` 合并 `origin/main`（`95472aa`），Linux 沙箱 Node 22 + Vitest + TypeScript + ESLint + Chromium Playwright；无头 FFmpeg 视频门禁、WebKit E2E 与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-14 · 评估后

- 实际改动 — 合并 `origin/main`（`95472aa`，合入 PR #67 的 `docs/features/preview-accessible-names.md`、`src/locales/en.json`、`src/locales/zh.json`、`src/components/PreviewView.test.tsx`、`e2e/web-ui.spec.ts` 与 PR #70 的 `docs/features/web-document-lang-sync.md`、`src/i18n.ts`、`src/i18n.test.ts`、`src/components/LanguageSwitcher.tsx`、`src/components/LanguageSwitcher.test.tsx`）；解决 `PICSEW-IMPROVEMENT-LOG.md` 合并冲突，保留分支既有记录前缀并追加合入与本次合并记录。
- 结果与证据 — `npm run check` 0 错误（7 条既有警告）；`npm run test:unit` 23 个测试文件 160/160 项通过；`npm run build` 成功（14.74s）；`PICSEW_VIDEO_E2E=1 npx playwright test --grep-invert "\[video\]"` 47/47 项通过；`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，相关视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。

## 2026-12-30 · web-release-integrity-01 · 改动前

- 问题与原因 — `web-release-integrity`。`.github/workflows/deploy.yml` 在单一 job 中同时执行 PR 检查与生产部署，未声明最小权限，且远端晋升前仅检查 `index.html` 与 `assets/` 是否存在，未校验多 chunk 构建产物完整性，也没有 GitHub 构建溯源证明（build provenance attestation）。拟将工作流默认权限收紧为 `contents: read`，将仅限 push 到 `main`/`master` 的发布与溯源隔离到独立 `publish` job（仅授予 `contents: read`、`id-token: write`、`attestations: write`），在 `npm run build` 后生成按 `LC_ALL=C sort` 排序的确定性 `SHA256SUMS`，通过 `actions/attest-build-provenance@v2` 出具溯源证明，并在远端原子切换符号链接前执行 `sha256sum -c --strict` 与精确文件集合校验。
- 预期 — PR 构建与测试仍仅具只读权限且保留全部既有门禁（日志检查、typecheck、lint、单测、E2E）；任何缺失、损坏或多余文件都会在远端校验阶段非零退出并阻止切换 `/var/www/picsew/build`；`src/lib/deploy-workflow.test.ts` 覆盖上述契约且不削弱既有断言。
- 环境 — 基线 `977a462`，Linux 沙箱 Node v22.23.5 / npm 10.9.9，运行 `npm run typecheck`、`npm run lint`、`npm run test:unit`、`npm run build`、日志测试以及本地隔离暂存目录脚本验证（正常、截断损坏、缺失、多余文件四类场景）。

## 2026-12-30 · web-release-integrity-01 · 评估后

- 实际改动 — 基于 `977a462`：`docs/web-release-integrity.md` 记录发布完整性与最小权限设计；`.github/workflows/deploy.yml` 设置顶层 `permissions: contents: read`，在 `test-and-build` 构建后生成确定性 `SHA256SUMS` 并在 push 时上传 `web-release` 产物，新增仅限 `main`/`master` push 的 `publish` job（`contents: read`、`id-token: write`、`attestations: write`）执行本地校验、`actions/attest-build-provenance@v2`、上传 `build/*,SHA256SUMS` 到 `/var/www/picsew/.staging`，并在 `Validate and atomically promote release` 切换符号链接前执行 `sha256sum -c --strict` 与精确文件集合比对；`src/lib/deploy-workflow.test.ts` 保留全部既有断言并新增权限隔离、确定性清单、溯源证明与远端校验顺序契约测试。
- 结果与证据 — `npm run typecheck` 通过；`npm run lint` 0 错误（7 条既有 E2E 警告）；`npm run test:unit` 18 文件 90/90 通过（含 `deploy-workflow.test.ts` 8/8）；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过；`npm run build` 成功生成 11 个产物文件。本地复现远端脚本：两次生成的 `SHA256SUMS` 逐字节一致，干净暂存目录通过校验，截断 `vendor-*.js`、删除 `vendor-*.js`、新增 `assets/extra.js` 三类异常均以非零退出被拒绝。远端 SSH/SCP 传输与 GitHub OIDC 溯源签发需在合并至 `main` 后由真实 Actions 运行验证。

## 2026-12-29 · feedback-validation-03 · 改动前

- 问题与原因 — `feedback-validation`（PR #73 原编号 `feedback-validation-01`，因 PR #83 已占用 `-01`/`-02`，合入时顺延为 `-03`）。公开 Edge Function `supabase/functions/feedback/index.ts` 使用 `SUPABASE_SERVICE_ROLE_KEY` 直接写入 `public.feedback_submissions`，既无请求体大小限制也无服务端 schema 校验和 metadata 白名单，任意客户端可伪造 `id`、`created_at`、`status`、`source`、注入未知键或提交超大负载；表结构也缺少文本长度与 JSONB 体积约束。拟拆分纯 Web API 处理器并增加 32 KiB 流式体长限制、分类白名单校验、服务端系统字段赋值和数据库 `CHECK` 约束，忽略客户端传入的旧系统字段以兼容已部署前端。
- 预期 — 合法 `bug_report`、`feature_request`、`processing_failure`（含最大长度 12000 字符 `logExcerpt`）返回 `201` 且由服务端写入 `status: "new"`、新 UUID、服务端 `created_at` 和按 `platform` 推导的 `source`；伪造字段、未知键、非法邮箱/参数返回 `400`；超过 32 KiB（含无 `Content-Length` 分块请求）返回 `413` 且不写库。既有前端单测与构建保持通过。
- 环境 — 基线 `977a462`（合入基线 `9607a80`），Linux 沙箱 Node v22.23.5 + Vitest，验证 `npm run test:unit`、`npm run check`、`npm run build` 和 `npm run log:check`。

## 2026-12-29 · feedback-validation-03 · 评估后

- 实际改动 — 基于 `977a462` 并扁平化至 `9607a80`：更新 `docs/feedback-backend-contract.md` 与 `docs/supabase-feedback-setup.md` 记录 32 KiB 限制、白名单校验与服务端系统字段；新增 `supabase/functions/feedback/handler.ts` 实现 `Content-Length` 与流式 32 KiB 字节上限（`413`）、按类别白名单校验（`400`）、24 KiB metadata 限制、忽略旧客户端 `id`/`createdAt`/`status`/`source` 并由服务端生成 `id`/`created_at`/`status: "new"`/`source`；更新 `supabase/functions/feedback/index.ts` 接入新处理器；新增 `supabase/migrations/20261229000000_add_feedback_submissions_constraints.sql` 为 `message`、`app_version`、`locale`、`email`、`source`、`metadata` 添加 `CHECK` 约束；新增 `src/lib/feedback-function.test.ts` 覆盖合法提交、伪造字段、未知键、分块超限与迁移约束检查。
- 结果与证据 — `npm run test:unit` 19 个文件 98/98 通过（含新增 12 项 Edge Function 与迁移测试），`npm run check` 零错误（7 条既有 e2e 警告），`npm run build` 成功，`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过，`npm run log:check -- --staged` 通过。沙箱未安装 Deno CLI 与 PostgreSQL 实例，Supabase Edge Function 真实部署与数据库迁移需在目标 Supabase 项目推送时复核。

## 2026-12-29 · feedback-cors-rate-limit-01 · 改动前

- 问题与原因 — `feedback-cors-rate-limit`。`supabase/functions/feedback/index.ts` 在所有响应硬编码 `Access-Control-Allow-Origin: *`，且在 `--no-verify-jwt` 公开部署下未校验 `Origin` 或限制单客户端频率，直接使用 `SUPABASE_SERVICE_ROLE_KEY` 写入 `public.feedback_submissions`，任何第三方网页或自动化脚本均可刷库耗尽配额。旧方案缺乏数据库级持久限流与可信来源白名单。拟新增可配置来源白名单 `FEEDBACK_ALLOWED_ORIGINS`（默认 `https://picsew.ibotcloud.top`、`capacitor://localhost`），新增 PostgreSQL 限流表与原子 RPC `public.check_feedback_rate_limit`，抽离纯 Web API 处理器并补充 Deno 与 Vitest 单元测试；不采用仅内存限流（Edge 实例冷启动/多实例下不持久）。
- 预期 — 允许来源的 `OPTIONS`/`POST` 返回匹配 `Origin` 与 `Vary: Origin` 并成功返回 `201`；未授权 `Origin` 返回 `403` 且不返回 `Access-Control-Allow-Origin`；无 `Origin` 的原生客户端可正常返回 `201` 且不返回 `Access-Control-Allow-Origin`；超出滚动窗口的同一 IP 哈希返回 `429` 与 `Retry-After`；限流 RPC 异常时 fail-closed 返回 `503` 不写库。现有前端反馈客户端与视频算法行为保持不变。
- 环境 — 基线提交 `977a462`，Linux 沙箱 Node v22.23.5（无 Deno 运行时），计划通过 Vitest 单元测试验证抽离后的处理器、提供 Deno 单测文件，并运行 `npm run check`、`npm run test:unit`、`npm run build` 与 `npm run log:check`。

## 2026-12-29 · feedback-cors-rate-limit-01 · 评估后

- 实际改动 — 基于 `977a462`。`docs/supabase-feedback-setup.md` 补充 `FEEDBACK_ALLOWED_ORIGINS`、`FEEDBACK_RATE_LIMIT_SALT`、`FEEDBACK_RATE_LIMIT_MAX_REQUESTS`、`FEEDBACK_RATE_LIMIT_WINDOW_SECONDS` 及 `403`/`429`/`503` 行为说明。`supabase/migrations/20261229000000_add_feedback_rate_limiting.sql` 新增带 RLS 拒绝策略的 `public.feedback_rate_limits` 表与使用事务级咨询锁的原子 RPC `public.check_feedback_rate_limit`（仅授权 `service_role` 执行）。`supabase/functions/feedback/handler.ts` 抽离可信来源白名单校验、代理 IP 提取（优先 `cf-connecting-ip` 与最右侧 `x-forwarded-for`）、加盐 SHA-256 哈希及限流后写库流程。`supabase/functions/feedback/index.ts` 改为薄入口对接 Deno 环境与 Supabase RPC。`supabase/functions/feedback/handler.test.ts` 与 `src/lib/feedback-handler.test.ts` 覆盖允许来源、未授权 `403`、原生无 `Origin`、`429` + `Retry-After` 与 RPC 异常 fail-closed `503`。
- 结果与证据 — `npm run test:unit` 19 个文件 96/96 通过（含新增 10 项反馈安全单测）；`npm run check` 0 错误、7 条原有 `e2e/` 警告；`npm run build` 成功；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过；`npm run log:check -- --staged` 与 `--base origin/main --head HEAD` 通过。因沙箱未安装 Deno 与 PostgreSQL 实例，`supabase/functions/feedback/handler.test.ts` 与 SQL 迁移未在本地 Deno/Postgres 中直接执行，需在部署 `supabase db push` 及 `supabase functions deploy` 时复核线上 RPC 权限与环境变量。

## 2026-12-30 · feedback-cors-rate-limit-02 · 改动前

- 问题与原因 — `feedback-cors-rate-limit`。PR #73（`4caf775`）先合入 `main`，新增 `supabase/migrations/20261229000000_add_feedback_submissions_constraints.sql` 与带 32 KiB 限制和严格白名单校验的 `supabase/functions/feedback/handler.ts`，若直接合入 PR #72 会产生迁移时间戳冲突并覆盖服务端校验逻辑。拟将 PR #72 的迁移顺延为 `supabase/migrations/20261229000100_add_feedback_rate_limiting.sql`，在 `supabase/functions/feedback/handler.ts` 与 `supabase/functions/feedback/index.ts` 合并「来源白名单 `403` → 流式体长 `413` → schema 校验 `400` → 持久限流 `503`/`429` → 写库 `201`」完整管线，并更新 `src/lib/feedback-function.test.ts`、`src/lib/feedback-handler.test.ts`、`supabase/functions/feedback/handler.test.ts`、`docs/supabase-feedback-setup.md` 与 `docs/feedback-backend-contract.md`。
- 预期 — 同时保留 PR #73 的 32 KiB/24 KiB 上限、严格字段白名单与服务端系统字段赋值，以及 PR #72 的可信 `Origin` 校验、加盐 IP 哈希滚动限流与 fail-closed `503`；迁移文件名无时间戳冲突；`npm run check`、`npm run test:unit`、`npm run build`、`npm run test:video:gate` 与 CI 全部通过。
- 环境 — 基线 `4caf775`，Linux 沙箱 Node 22 + Vitest + ESLint + tsc + Vite + `npm run test:video:gate`。

## 2026-12-30 · feedback-cors-rate-limit-02 · 评估后

- 实际改动 — 基于 `4caf775` 完成 PR #72 与 PR #73 的整合：新增迁移 `supabase/migrations/20261229000100_add_feedback_rate_limiting.sql`（顺延时间戳避免与 `20261229000000_add_feedback_submissions_constraints.sql` 冲突）；在 `supabase/functions/feedback/handler.ts` 保留 PR #73 的 `MAX_FEEDBACK_BODY_BYTES`、`MAX_FEEDBACK_METADATA_BYTES`、`readBoundedJsonBody`、`validateFeedbackPayload` 与系统字段赋值，合并 PR #72 的 `parseAllowedOrigins`、`parsePositiveInt`、`resolveCors`、`extractClientIp`、`hashClientIp` 与 `FeedbackStore` 接口，移除通配 `corsHeaders` 并串起「来源白名单 `403` → 流式体长 `413` → schema 校验 `400` → 持久限流 `503`/`429` → 写库 `201`」完整管线；更新 `supabase/functions/feedback/index.ts` 对接 Supabase RPC 与统一处理器；更新 `src/lib/feedback-function.test.ts` 适配 `getStore`/`rateLimitSalt` 并断言 `Access-Control-Allow-Origin` 与 `Vary: Origin`；新增 `src/lib/feedback-handler.test.ts` 与 `supabase/functions/feedback/handler.test.ts`（测试夹具 `severity` 从 `high` 对齐为 `#73` 枚举 `major`）；更新 `docs/supabase-feedback-setup.md` 与 `docs/feedback-backend-contract.md` 补充双迁移列表及 `403`/`429`/`503` 说明。
- 结果与证据 — `npm run check` 0 错误（7 条既有 Playwright 警告）；`npm run test:unit` 23 文件 171/171 通过（含 `feedback-handler.test.ts` 10/10 与 `feedback-function.test.ts` 12/12）；`npm run build` 成功（9.07s）；随后由 Husky pre-commit 执行 `npm run test:video:gate` 与 `npm run log:check`。剩余风险：沙箱未安装 Deno 与 PostgreSQL，`supabase/functions/feedback/handler.test.ts` 与两条 SQL 迁移需在目标 Supabase 项目 `supabase db push` / `supabase functions deploy` 时复核。

## 2026-12-30 · static-screenshot-stitching-15 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 #76（`9607a80`，Web 发布产物 SHA-256 校验与 GitHub 构建溯源）、#73（`4caf775`，反馈接口服务端负载校验与体积上限）与 #72（`619ff82`，反馈接口 CORS 来源白名单与持久限流），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突。
- 预期 — 在不改写提交历史的前提下合并 `origin/main`（`619ff82`），保留分支既有日志前缀并解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突；全部代码检查、单元测试、构建、工作流 YAML 校验与日志门禁均通过。
- 环境 — 基于 `b7df2d4` 合并 `origin/main`（`619ff82`），Linux 沙箱 Node 22 + Vitest + TypeScript + ESLint + Vite；Deno/PostgreSQL、无头 FFmpeg 视频门禁、WebKit E2E 与原生 iOS Swift/Xcode 编译测试由目标环境与 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-15 · 评估后

- 实际改动 — 合并 `origin/main`（`619ff82`，合入 PR #76 的 `.github/workflows/deploy.yml`、`docs/web-release-integrity.md`、`src/lib/deploy-workflow.test.ts`，PR #73 的 `docs/feedback-backend-contract.md`、`docs/supabase-feedback-setup.md`、`supabase/functions/feedback/handler.ts`、`supabase/functions/feedback/index.ts`、`supabase/migrations/20261229000000_add_feedback_submissions_constraints.sql`、`src/lib/feedback-function.test.ts`，以及 PR #72 的 `supabase/migrations/20261229000100_add_feedback_rate_limiting.sql`、`supabase/functions/feedback/handler.test.ts`、`src/lib/feedback-handler.test.ts`）；解决 `PICSEW-IMPROVEMENT-LOG.md` 合并冲突，保留分支既有记录前缀并追加合入与本次合并记录。
- 结果与证据 — `npm run check` 0 错误（7 条既有警告）；`npm run test:unit` 25 个测试文件 186/186 项通过；`npm run build` 成功（8.43s）；Ruby `YAML.safe_load` 校验 `.github/workflows/deploy.yml` 通过；`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe`、Deno/PostgreSQL 与 `swift`/`xcodebuild`，相关视频门禁、Supabase 迁移部署与原生 iOS 编译测试由 GitHub Actions CI 与目标环境验证。

## 2026-12-30 · web-opencv-worker-01 · 改动前

- 问题与原因 — `web-opencv-worker`。Web 端在主线程直接初始化 `@techstark/opencv-js` 并同步运行窗口检测、关键帧选择、过滤、悬浮层识别、两遍原图拼接（含 V2 轨迹估计）以及同步 `canvas.toDataURL("image/png")`，导致 Chrome 处理 `demo1.mp4` 时主线程长任务达 39 次、TBT 5772 ms、最大单次阻塞 1404 ms，进度环与交互明显卡顿。仅在主线程切分 `setTimeout` 仍无法消除单次 OpenCV WASM 调用和同步 PNG 编码阻塞；改为专用 ES Module Web Worker 承载 OpenCV WASM 与算法流水线，主线程仅保留 `HTMLVideoElement` 寻帧与 2D Canvas 抓帧并通过可转移 `ArrayBuffer` 零拷贝传输，并在 Worker 内优先使用 `OffscreenCanvas.convertToBlob` 编码 PNG（回退异步 `canvas.toBlob`）。设计文档见 `docs/features/web-opencv-worker.md`。
- 预期 — 主线程不再加载或执行 OpenCV WASM；OpenCV 分析与拼接阶段主线程 TBT 大幅下降、无 OpenCV 长任务阻塞；`ProcessingView` 进度与日志持续更新；V1/V2 拼接几何、关键帧、悬浮层恢复和像素输出与改动前完全一致；`processVideo` 返回契约与现有单测/E2E 保持兼容。
- 环境 — 基线提交 `977a462`，Linux 沙箱 Chrome / Playwright、Vitest、Vite 构建。改动前在 `demo1.mp4` 测得 V1 耗时 31895 ms / TBT 5772 ms / max long task 1404 ms，V2 耗时 27520 ms / TBT 3565 ms / max long task 1446 ms，`fixtures/floating-overlay/fixed.webm` V1 耗时 2152 ms / TBT 272 ms。计划改动后运行 `npm run check`、`npm run build`、`npm run test:unit`、Playwright 冒烟/悬浮层/可用实录视频 E2E 及同口径前后基准对比。

## 2026-12-30 · web-opencv-worker-01 · 评估后

- 实际改动 — 基于 `977a462` 的本地候选分支，新增设计文档 `docs/features/web-opencv-worker.md`。新增 `src/lib/opencv-runtime.ts` 仅在 Worker 内加载 `@techstark/opencv-js`；提取无 DOM 依赖的算法引擎 `src/lib/picsew-engine.ts`，在 `finally` 中释放全部 `cv.Mat` 与 `cv.MatVector`；新增 `src/lib/picsew-worker-protocol.ts`、`src/lib/picsew.worker.ts` 与 `src/lib/picsew-worker-client.ts`，通过可转移 `ArrayBuffer` 零拷贝传输帧像素、实时回传进度与日志并在 Worker 内使用 `OffscreenCanvas.convertToBlob` 编码 PNG（回退传输 RGBA 缓冲区）；新增 `src/lib/canvas-export.ts` 消费预编码 PNG 或异步 `canvas.toBlob`；更新 `src/lib/opencv.ts`、`src/lib/picsew.ts`、`src/App.tsx` 和 `vite.config.ts` 将 OpenCV 初始化与计算迁移到 ES Module Worker 且主线程不再打包 OpenCV WASM；新增单测 `src/lib/picsew-worker-client.test.ts` 与 `src/lib/canvas-export.test.ts`。
- 结果与证据 — `npm run check` 零错误（7 条原有 Playwright 警告）；`npm run build` 成功，生产产物仅在 `picsew.worker-*.js` 包含 OpenCV，`opencv-*.js` 主线程入口仅 0.25 kB 且生产预览实测主线程未加载 OpenCV WASM；`npm run test:unit` 20 文件 94/94 通过；Chrome Playwright E2E 非视频套组（含 analytics、web-ui、10 项 V1/V2 floating-overlay）41/41 通过；可用 H.264/MP4 实录与方向 E2E（`demo1.mp4`、`demo2.mp4`、`test-video.mp4` V1/V2 及统计稳定性与方向片）10/10 通过。同口径 Chrome 基准对比：`demo1.mp4` V1 TBT 5772 → 432 ms（-92.5%）、最大长任务 1404 → 254 ms、总耗时 31895 → 31078 ms；V2 TBT 3565 → 78 ms（-97.8%）、最大长任务 1446 → 94 ms、总耗时 27520 → 24337 ms；`fixtures/floating-overlay/fixed.webm` V1 TBT 272 → 0 ms、总耗时 2152 → 1917 ms。剩余风险：当前 Linux 沙箱无硬件 HEVC 解码器和本地忽略私有录屏（`demo.MP4`/`demo3`/`demo4`/`demo5` 与私有样本及 WebKit 完整门禁需在具备 HEVC 与完整本地样本的环境复核）。

## 2026-12-30 · web-opencv-worker-02 · 改动前

- 问题与原因 — `web-opencv-worker`。主分支 `main` 合入 PR #65（`cbf8df1`），引入了 V2 活跃列弹性位姿图优化、画布上限校验、结构化失败原因透传、`FrameSource`/`processFrameSource` 无浏览器视频门禁接口与 ObjectURL 异步导出，与本分支的 Web Worker 架构产生冲突。需要将上游 `main` 的全部改进无损集成到 Web Worker 引擎与协议中。
- 预期 — 合入 `origin/main` 后无冲突；`src/lib/picsew-engine.ts` 完整保留上游活跃列、动态模板高度、16 帧控制样本裁剪/回填、画布上限与结构化失败原因；Worker 协议透传 `failureReason`；`src/lib/picsew.ts` 同时支持浏览器 Web Worker 路径与 `processFrameSource` 无浏览器门禁路径；所有单测、构建、静态检查和 Chrome E2E 全部通过。
- 环境 — 分支 `stitch/move-opencv-to-web-worker-jm0-f9fa1049-ef54-4447-9e78-0f75e7c1da85` 合并 `origin/main`（`cbf8df1`），Linux 沙箱 Node / Vitest / Vite / Playwright Chrome（无本地 `ffmpeg`，无浏览器 FFmpeg 门禁由 CI `verify-core` 执行）。

## 2026-12-30 · web-opencv-worker-02 · 评估后

- 实际改动 — 合并 `origin/main`（`cbf8df1`）并解决冲突：在 `src/lib/picsew-engine.ts` 移植上游 `motionWindow` 活跃列提取、`stitchKeyframes` 活跃列接缝约束/动态首选模板高度/`checkCanvasLimits`/亚像素零行尾步、`processTrajectory` 16 帧控制样本与洁净区间裁剪回填及 `onFailureReason` 回调；在 `src/lib/picsew-worker-protocol.ts`、`src/lib/picsew.worker.ts` 与 `src/lib/picsew-worker-client.ts` 透传 `failureReason`；在 `src/lib/picsew.ts` 统一导出 `createBrowserVideoFrameSource`、`processFrameSource` 与 `processVideo`（浏览器走 Web Worker，Node/无 Worker 环境直调 `runOpenCVPipeline`）；在 `src/lib/canvas-export.ts` 新增 `exportOutputCanvasToImageUrl` 并在 `src/App.tsx` 结合 ObjectURL 生命周期复用预编码 PNG 与异步 `toBlob`。
- 结果与证据 — `npm run check` 0 错误（7 条原有警告）；`npm run build` 成功（`picsew.worker-*.js` 承载 OpenCV，主线程 `opencv-*.js` 为 0.25 kB）；`npm run test:unit` 20/20 文件 110/110 通过；`npx prettier --check` 与 `check-improvement-log.test.mjs` 3/3 通过；Chrome Playwright E2E（`--project=chrome-video --grep-invert "[video]"`）41/41 通过（含全部 10 项 V1/V2 悬浮遮挡实测）。剩余风险：沙箱未安装 `ffmpeg`，无浏览器 FFmpeg 视频门禁需由 GitHub Actions `verify-core` 复核。

## 2026-12-30 · web-opencv-worker-03 · 改动前

- 问题与原因 — `web-opencv-worker`。将最新的 `origin/main`（`1c2b9c7`，含 PR #82 类型化失败码 `StitchingFailureCode` / `StitchingError` 与内联恢复横幅、PR #80 依赖精简与 PR #78 React 18 类型对齐）合并到特性分支时，`src/lib/picsew.ts` 存在合并冲突，且 Web Worker 协议与引擎仍返回旧版 `empty_output` / `processing_failed`。需在保留 Web Worker 离屏 OpenCV 管线与离线 PNG 编码的同时，通过 Worker 协议完整透传 `StitchingFailureCode` 与 `StitchingError`。
- 预期 — 合并冲突解决后，主线程与 Web Worker 均返回精确的 `ProcessVideoResult`（`"success" | StitchingFailureCode`），`frame-error` 保留 `StitchingError.code`，原有内联错误横幅、单元测试、构建与 Chrome E2E 全部通过。
- 环境 — 特性分支合并 `origin/main`（`1c2b9c7`），Linux 沙箱验证 `npm run check`、`npm run test:unit`、`npm run build`、Playwright Chrome E2E 与 `npm run log:check`。

## 2026-12-30 · web-opencv-worker-03 · 评估后

- 实际改动 — 在 `src/lib/picsew-worker-protocol.ts` 复用并重导出 `stitching-errors.ts` 的 `ProcessVideoResult` / `StitchingFailureCode`，为 `frame-error` 增加可选 `failureCode`；在 `src/lib/picsew-engine.ts`、`src/lib/picsew.worker.ts` 与 `src/lib/picsew-worker-client.ts` 全链路传播 `StitchingError` 与类型化失败码；解决 `src/lib/picsew.ts` 合并冲突，保留 `createBrowserVideoFrameSource` 的 `StitchingError("media_decode_failed")` 与懒加载上下文，同时由 `runWorkerPipeline` / `runOpenCVPipeline` 驱动处理；更新 `src/lib/picsew-worker-client.test.ts` 并补充 `frame-error` 透传 `StitchingError.code` 的单元测试。
- 结果与证据 — `npm run check` 零错误（7 条既有 Playwright 警告），`npm run test:unit` 20 文件 124/124 通过，`npm run build` 成功（`opencv-*.js` 保持 0.25 kB，OpenCV WASM 仅在 `picsew.worker-*.js` 内），`PICSEW_VIDEO_E2E=1 npx playwright test --project=chrome-video e2e/analytics.spec.ts e2e/web-ui.spec.ts` 29/29 通过、`e2e/picsew.spec.ts --grep-invert "\[video\]"` 4/4 通过、`e2e/floating-overlay.spec.ts --grep "fixed"` 2/2 通过。剩余风险：Linux 沙箱未安装 `ffmpeg`，无法在本地执行浏览器无关的 `npm run test:video:gate`，需由 CI 的 `verify-core` 补充验证。

## 2026-12-30 · web-opencv-worker-04 · 改动前

- 问题与原因 — `web-opencv-worker`。合并最新 `origin/main`（`0fb1089`，含 PR #86 协作取消 `AbortSignal` 与拼接期间导航锁定）时，在 `src/App.tsx`、`src/lib/picsew.ts` 与 `PICSEW-IMPROVEMENT-LOG.md` 产生合并冲突；同时需要将 `AbortSignal` 协作取消完整透传至 Web Worker 客户端、Worker 内部 `AbortController` 与 `picsew-engine.ts` 各阶段，确保在 Worker 路径与直连回退路径下取消均能及时释放全部 OpenCV `Mat` 并抛出 `AbortError`。
- 预期 — 冲突解决后，`processVideo`、`processFrameSource`、`runWorkerPipeline` 与 `runOpenCVPipeline` 均支持 `AbortSignal` 协作取消，取消时清理 `Mat` 与事件监听并返回上传页；`npm run check`、`npm run test:unit`、`npm run build`、Playwright Chrome E2E 与 `npm run log:check` 全部通过。
- 环境 — 特性分支合并 `origin/main`（`0fb1089`），Linux 沙箱验证 `npm run check`、`npm run test:unit`、`npm run build`、Playwright Chrome E2E 与 `npm run log:check`。

## 2026-12-30 · web-opencv-worker-04 · 评估后

- 实际改动 — 在 `src/lib/picsew-utils.ts` 提取共享的 `createAbortError`、`isAbortError` 与 `throwIfAborted` 辅助函数并在 `src/lib/picsew.ts` 重导出；在 `src/lib/picsew-engine.ts` 各阶段与循环接入 `AbortSignal` 协作取消并保证异常与取消路径释放全部 `cv.Mat`；在 `src/lib/picsew.worker.ts` 按运行维护 `AbortController` 并在收到 `cancel` 时中止管线；在 `src/lib/picsew-worker-client.ts` 为 `runWorkerPipeline` 增加 `signal?: AbortSignal` 监听并在中止时发送 `cancel` 与抛出 `AbortError`；解决 `src/lib/picsew.ts`、`src/App.tsx` 与 `PICSEW-IMPROVEMENT-LOG.md` 合并冲突，并在 `src/lib/picsew-worker-client.test.ts` 新增 `AbortSignal` 取消单元测试。
- 结果与证据 — `npm run check` 零错误（7 条既有 Playwright 警告），`npm run test:unit` 20 文件 129/129 通过（含单帧中止与 `Mat` 清理测试及 Worker `AbortSignal` 取消测试），`npm run build` 成功（`opencv-*.js` 保持 0.25 kB，OpenCV WASM 仅在 `picsew.worker-*.js` 内），`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过，`PICSEW_VIDEO_E2E=1 npx playwright test --project=chrome-video e2e/analytics.spec.ts e2e/web-ui.spec.ts` 30/30 通过（含取消与锁定导航测试），`e2e/floating-overlay.spec.ts --grep "fixed"` 2/2 通过。剩余风险：Linux 沙箱未安装 `ffmpeg` 且无 Xcode/Swift 工具链，无浏览器视频门禁 `npm run test:video:gate` 与原生 iOS 测试由 CI 补充验证。

## 2026-12-30 · web-opencv-worker-05 · 改动前

- 问题与原因 — `web-opencv-worker`。合并最新 `origin/main`（`c4f5bbc`，PR #84 统一导出面板）时，`src/App.tsx` 导出路径发生冲突；上游在预览页引入 `imageDimensions`（从 `canvas.width`/`canvas.height` 读取），而 Web Worker 离屏 PNG 路径下主线程 `outputCanvas` 不会分配像素缓冲（尺寸保持 `0x0`）。若直接从 `canvas` 读取尺寸，会导致 `PreviewView` 收到 `{ width: 0, height: 0 }` 并影响统一导出面板的体积与切片估算。拟在 `src/lib/canvas-export.ts` 与 `src/lib/picsew.ts` 中将 Worker 返回的 `width`/`height` 随预编码 PNG 一并传递并在 `exportOutputCanvasToImageUrl` 返回 `dimensions`，在 `src/App.tsx` 使用 `exported.dimensions`，并在 `src/lib/canvas-export.test.ts` 补充单测。
- 预期 — Web Worker 离屏编码 PNG 与主线程回退路径均可正确向 `PreviewView` 与统一导出面板传递真实拼接尺寸（且不额外在主线程分配输出画布内存）；`npm run check`、`npm run test:unit`、`npm run build`、`npm run log:check` 及 Playwright 导出与 Worker 拼接用例全部通过。
- 环境 — 基线 `105f212` 合并 `origin/main` (`c4f5bbc`)，Linux 沙箱 Node 22 + Vitest + Playwright (Chrome) + Vite。

## 2026-12-30 · web-opencv-worker-05 · 评估后

- 实际改动 — 基于 `105f212` 合并 `origin/main`（`c4f5bbc`），解决 `src/App.tsx` 合并冲突并在 `src/lib/canvas-export.ts`、`src/lib/picsew.ts` 中扩展 `setPreEncodedPng` 与 `exportOutputCanvasToImageUrl` 以传递 Worker 返回的输出宽高 `dimensions`；在 `src/App.tsx` 写入 `setImageDimensions(exported.dimensions)`；在 `src/lib/canvas-export.test.ts` 新增单测验证预编码 PNG 路径返回 Worker 尺寸。
- 结果与证据 — `npm run check` 0 错误（7 条既有测试文件警告）；`npm run test:unit` 21 文件 147/147 通过；`npm run build` 成功（`picsew.worker-*.js` 打包 OpenCV，主线程 `opencv-*.js` 为 `0.25 kB`）；`node --test scripts/agent/check-improvement-log.test.mjs` 3/3 通过；`npx prettier --check` 通过；Playwright Chrome `e2e/web-ui.spec.ts` 统一导出面板用例与 `e2e/floating-overlay.spec.ts` V1/V2 固定悬浮控件用例 3/3 全部通过。限制：Linux 沙箱无 Xcode/Swift 工具链与 HEVC 硬件解码器，iOS 与全量 HEVC 视频门禁待对应环境验证。

## 2026-12-30 · static-screenshot-stitching-16 · 改动前

- 问题与原因 — `static-screenshot-stitching`。PR #85 的基线分支 `origin/main` 新增合入 PR #74（`e42e278`，将 Web 端 OpenCV 分析与拼接迁移至 ES Module Web Worker），与特性分支在 `PICSEW-IMPROVEMENT-LOG.md` 发生合并冲突，且 `src/lib/opencv.ts` 在浏览器主线程不再直接返回 OpenCV 实例、算法内核已迁移至 `src/lib/picsew-engine.ts`、导出辅助函数已替换为 `exportOutputCanvasToImageUrl`。需将静态截图拼接管线 `stitchStaticImageFrames` 无缝集成到 Web Worker 架构与 `exportOutputCanvasToImageUrl` 中，同时保持 Node/Vitest 无 Worker 回退路径和主线程极小 OpenCV 入口体积。
- 预期 — 在不改写提交历史的前提下合并 `origin/main`（`e42e278`），解决 `PICSEW-IMPROVEMENT-LOG.md` 冲突；静态截图拼接在浏览器端复用已初始化的 Web Worker OpenCV 与离屏 PNG 编码（支持 `AbortSignal` 取消并向 `PreviewView` 传递真实尺寸），主线程 `opencv-*.js` 保持 0.25 kB；`npm run check`、`npm run test:unit`、`npm run build`、Chrome Playwright E2E 与 `npm run log:check` 全部通过。
- 环境 — 基于 `ecd3898` 合并 `origin/main`（`e42e278`），Linux 沙箱 Node 22 + Vitest + TypeScript + ESLint + Vite + Playwright Chrome；无头 FFmpeg 视频门禁、WebKit E2E 与原生 iOS Swift/Xcode 编译测试由 GitHub Actions CI 执行。

## 2026-12-30 · static-screenshot-stitching-16 · 评估后

- 实际改动 — 合并 `origin/main`（`e42e278`，合入 PR #74 的 `docs/features/web-opencv-worker.md`、`src/lib/canvas-export.ts`、`src/lib/canvas-export.test.ts`、`src/lib/opencv-runtime.ts`、`src/lib/opencv.ts`、`src/lib/picsew-utils.ts`、`src/lib/picsew-worker-client.test.ts`、`vite.config.ts`）；将 `stitchStaticImageFrames` 迁入 `src/lib/picsew-engine.ts`（接入 `AbortSignal` 与严格 `Mat` 类型），在 `src/lib/picsew-worker-protocol.ts`、`src/lib/picsew.worker.ts` 与 `src/lib/picsew-worker-client.ts` 新增 `start-images` / `request-image-frame` / `done-images` 与 `runWorkerImagePipeline` 协议支持；更新 `src/lib/picsew.ts` 重导出 `stitchStaticImageFrames` / `ProcessImagesResult`，并在 `processImages` 中先清理预编码 PNG 缓存再在浏览器环境走 Web Worker（Node/Vitest 回退直调）；更新 `src/App.tsx` 静态截图分支使用 `exportOutputCanvasToImageUrl` 与 `exported.dimensions`；在 `src/lib/picsew-images.test.ts` 对齐 `Mat | null` 严格空值检查；解决 `PICSEW-IMPROVEMENT-LOG.md` 合并冲突并追加本次记录。
- 结果与证据 — `npm run check` 0 错误（7 条既有 Playwright 警告）；`npm run test:unit` 27 个测试文件 197/197 项通过（含 `src/lib/picsew-images.test.ts` 5/5、`src/lib/picsew-worker-client.test.ts` 7/7、`src/lib/canvas-export.test.ts` 4/4）；`npm run build` 成功（`picsew.worker-*.js` 承载 OpenCV，主线程 `opencv-*.js` 保持 0.25 kB）；Chrome Playwright E2E（`PICSEW_VIDEO_E2E=1 npx playwright test e2e/web-ui.spec.ts e2e/analytics.spec.ts --project=chrome-video`）32/32 项通过（含多张静态截图选择、重排、宽度不一致恢复与 Web Worker 拼接预览，以及统一导出与取消流程）；`npm run ios:harness:check`、`node --test scripts/agent/check-improvement-log.test.mjs`（3/3）以及 `npm run log:check -- --staged` 与 `npm run log:check -- --base origin/main --head HEAD` 均通过。当前 Linux 沙箱未安装 `ffmpeg`/`ffprobe` 与 `swift`/`xcodebuild`，无浏览器视频门禁与原生 iOS 编译测试由 GitHub Actions CI 验证。
