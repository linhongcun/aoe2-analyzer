# 发行版本

本项目已获 hongcun 的[持续发布授权](../CONTRIBUTING.md#维护者的持续发布授权2026-10-24)：已授权更新完成适用审查和必要验证后直接部署并完成正式 Release，无需逐次确认。按 [流水线提速与交付规范](../CONTRIBUTING.md#pipeline-speedup-2026-12-05)，纯领域零 UI 底座单合入 `main` 且远端 CI（静态检查、单测与构建）绿灯后即达交付标准、免等线上浏览器验收；同批多单可成批串行合入 `main`、统一发 1 版并做 1 次单 SPA 全量线上验收后统一关单。独立复核、实现范围、Hold、数据来源和受保护产品验收规则继续有效。

#431 的一次适用验证原则继续有效。当前 CI 与验证规则见 [TESTING 第 6 节](TESTING.md#ci-659-validation)。

## 准备、合并与网站部署

1. 普通网站实现更新从最新 `main` 建实现分支，一个 issue、一个 PR 直接对 `main`；**不再在功能 PR 中手工递增 `package.json`、`package-lock.json` 或修改 `CHANGELOG.md` 顶部**，而是在 `release-notes/<issue>.json`（或 `release-notes/<issue>-<slug>.json`）提交零冲突变更片段（JSON 字段：`issue` 必填正整数且与文件名前缀一致、`summary` 必填单行中文说明且含 `#<issue>`、`bump` 可选默认 `patch`，可选 `patch`/`minor`/`major`；由 `npm run lint:release-notes` 与 PR 防重检查把关）。纯文档 PR、纯流程仓库工程 PR 与无玩家可见更新的纯领域零 UI 底座单不提交片段，不会触发版本号递增；若当前版本已有正式 Release，后续 `Release` 自动幂等跳过（仅在当前版本尚未发布正式 Release 时可用于补全发布）。仅确需多项冻结集成时才建立 `release/vX.Y.Z`。
2. 完成实现者之外的独立只读复核（全新会话、`0 P0 / 0 P1` 准入、审图聚焦 diff 直接相关核心态与关键边界 4–6 张代表图），以及按 TESTING 选择的一次适用验证。
3. 合入 `main`。PR 的 CI / Deploy `check` 必须成功；它每次实跑，不复用其他 run 的结果。**同批多单合并发版验收（2026-12-05）**：同批多单（同主题连续精修小单或项目经理统筹标注为批次合发的独立 PR）逐单过 CI 与独立只读 PR 复核后，可由集成执行者成批串行合入 `main`，由最新尖端的 `prepare` 统一消费该批待发布 `release-notes/*.json` 片段（已被后续合入领先的前置 push 由 `decidePrepareAction` 自动判定 `superseded` 交由最新尖端统一合并），汇总发 1 个版本并做 1 次单 SPA 全量线上验收后统一关单。
4. `main` push 进入 `CI / Deploy` 的 `prepare` 阶段（`scripts/release-workflow.mjs --prepare`）：
   - **有待发布片段（`release-notes/*.json`）时**：由 `scripts/release-notes.mjs --apply` 统一按 `issue` 升序合并片段、按 `major > minor > patch` 递增唯一三段版本号、以 `Asia/Shanghai` 日期调用 `scripts/changelog.mjs` 的 `insertVersionSection` 写入 `CHANGELOG.md`（位于 `[Unreleased]` 正文之后、已有版本之前）并同步更新 `package.json` 与 `package-lock.json`、删除已消费片段；提交 `chore(release): vX.Y.Z` 推送至 `main`（使用内置 `GITHUB_TOKEN`，不触发递归 `on: push`），再通过 `actions: write` 派发 `workflow_dispatch`（`deploy=true`、`expected_sha=<BUMP_SHA>`）触发精确部署提交的 `CI / Deploy`（原 `push` 运行的 `check`/`deploy` 在 job 级跳过，不写假绿）。若未来对 `main` 启用 branch protection，须放行 `github-actions[bot]` 或改为 release PR/GitHub App 令牌。
   - **无待发布片段时**（纯文档 PR、无网站发布的纯流程仓库 PR、无玩家可见更新的纯领域零 UI 底座单、或无片段的手工版本热修）：不递增版本号，直接进入本次运行的 `check` → `deploy`（若当前版本已有正式 Release 则自动幂等跳过；若当前版本尚未发布正式 Release，则本次部署产物会接续完成该版本的正式 Release）。
5. `check` 在最终部署提交（`BUMP_SHA` 或无片段 `main` 尖端）上重新执行同一套 `static`、构建与 7 条窄冒烟（含 `ciBuild659` 核对页脚版本与 7 位构建 SHA 等于本次提交），成功后 `deploy` 用官方 `actions/deploy-pages` 发布同一份 `dist`，并上传 `site` 产物。冒烟失败则不部署。全部单测、`data` 与整站浏览器在 CI full（每日/手动）运行，不作为这次部署的门禁。

普通 UI 更新不重生成未变数据，不默认执行无关计算与整站扫描。核心计算、依赖、共享基础设施和未知范围仍完整验证一次；涉及数据、生成脚本、来源等变化时才做相应数据管线。不要为凑固定周期推迟已就绪的授权更新；已就绪的同批多单（同主题连续精修小单或项目经理统筹标注为批次合发的独立 PR）按上述规则成批串行合入、统一发 1 版并做 1 次单 SPA 全量线上验收。

## 自动接续正式 Release

`.github/workflows/release.yml` 在同仓库 `main` 的成功 `CI / Deploy` 完成后自动接续：`push` 部署由 `on: workflow_run` 自动触发；由 `prepare` 或人工通过 `workflow_dispatch`（`deploy=true`）执行的部署在 `deploy` 成功后显式调用 `gh workflow run release.yml -f ci_run_id=${{ github.run_id }}` 触发（规避 `GITHUB_TOKEN` 派发的运行不触发下游 `workflow_run` 的限制；若该步骤两次派发均因瞬时故障失败，则以 `continue-on-error: true` 输出告警与恢复命令而不把已成功的 Pages 部署标红，以便直接用同一 `ci_run_id` 手工恢复正式 Release）；手动恢复时亦可在 Actions 里填入该次成功部署 run 的 ID。它先在无并发组的前置 `verify` 作业于可信 `main` 上运行 `scripts/release-workflow.mjs --resolve-run`（若上游 `CI / Deploy` 尚在收尾则短时轮询至 `completed`），核对该 run 确为同仓库 `main` 成功完成的 `CI / Deploy` 且 `check` 与 `deploy` 两个 job 均为 `success`（仅做版本汇总、被新提交取代或只读 `deploy=false` 等跳过 `deploy` 的 run 在自动触发时优雅跳过，不进入 `release` 并发组；手动传入无效 run ID 时明确报错），随后在串行 `release` 作业（`queue: max`）精确检出其 `head_sha`（`fetch-depth: 0` + `git fetch origin main --tags`）并从 `git show "${DEPLOYED_SHA}:package.json"` 读取版本。

若 `vX.Y.Z` 已是正式 Release 则幂等跳过；若已有同名 tag 却不指向该提交则失败，不覆盖 tag。否则下载该 run 的 `site` 产物（即部署的那份 `dist`），压成 `aoe2-analyzer-site-vX.Y.Z.zip` 并生成 `SHA256SUMS.txt`，以该提交为 target 创建 tag 与 Release，说明指向该提交的 CHANGELOG；已存在 draft 时补齐附件并转正式。若 `prepare` 推送后派发 `CI / Deploy` 遇瞬时故障，执行 `gh workflow run ci.yml --ref main -f deploy=true -f expected_sha=<BUMP_SHA>` 即可幂等恢复部署与发版且不会二次递增版本。

不从 tag 二次构建 ZIP，也不在 Release 里重跑浏览器验证：产物就是 CI 已验证并部署的字节。缺少产物应明确失败，不能用重新构建另一份网站掩盖来源问题。

## 核验、恢复与环境

`scripts/release.mjs` 保留 `npm run release -- vX.Y.Z`、`--dry-run`、`--site-url` 和 `--footer-timeout`。默认页脚等待600秒，须在 main 检查和部署成功后调用，不靠延长等待代替就绪判断。Release runner 只允许推版本 tag，不代替执行者首次将代码合入 main。

任何真实失败都停止相应发布步骤。修复原因后以同一版本恢复，已完成且一致的步骤幂等跳过。不提高超时、增加重试或放宽断言掩盖问题，不用临时本地站点替代真实线上页脚核对。需要留本地日志时使用 `set -o pipefail`，保留真实退出码。

本机 gh 或网站访问不可用时，检查实际错误和环境配置；GitHub 连接器可读取仓库与 CI，正式 runner 使用自身 token 执行线上核验。不替换注入凭据、不绕网络策略，不把访问受限等同于网站故障。确无执行途径时汇报具体未完成步骤。

收口与关闭按三类交付口径执行（依据 [2026-11-03 持续关闭授权](../CONTRIBUTING.md#已部署-issue-的持续关闭授权2026-11-03) 与 [流水线提速与交付规范](../CONTRIBUTING.md#pipeline-speedup-2026-12-05)）：

- **带 UI 网站单（单发或同批多单合发）**：核对实际页脚版本/构建、本次功能（同批多单做 1 次单 SPA 全量线上验收覆盖该批全部事项）、指向来源 SHA 的 tag、正式 Release、ZIP 和摘要附件，再由执行者回填原单、加 `已部署` + `阶段:已上线` 并以 `COMPLETED` 关闭（同批多单统一关闭），无需另等产品走查或具名人员决定。
- **纯领域零 UI 底座单**：合入 `main` 且远端 CI（静态检查、单测与构建）绿灯后即达交付标准，不再额外等待线上四宽双主题单 SPA 浏览器验收，直接回填原单、加 `已部署` + `阶段:已上线` 并以 `COMPLETED` 关单以尽快放行下游单。
- **纯文档 / 纯流程仓库交付**：合入即完成，正文写明「仓库交付，无网站发布」，不加 `已部署`。

保留 `已部署` 标签及交付证据供追溯；未交付、范围未完成或受阻塞事项保持开放。下载 ZIP 后应解压到静态 HTTP 服务目录，例如运行 `python3 -m http.server 8080`，网站不支持直接双击 HTML 文件运行。

### 正式站线上验收瞬态 HTTP 503 补验与响应头采集

- **首轮单一瞬态 `HTTP 503` 放行与补验口径**：当首轮正式站单文档零刷新验收**仅出现单一资源的 1 次瞬态 `HTTP 503`**，且满足 `0` 次 `HTTP 429`、`0` 次 `HTTP 404`、`0` 条 `pageerror`，其余已核非图片响应正文全部与正式 Release ZIP 逐字节一致时：
  - 必须如实保留首轮异常记录（不得将首轮标为全绿）；
  - 允许执行 **1 次**全新浏览器上下文、禁用缓存、单文档零刷新的独立补验；补验全量 `HTTP 200`、零控制台/页面错误且原 `503` 资源与正式 Release ZIP 逐字节一致即可放行；
  - 若补验第二次再出现 `503`，或出现 `429` 或其他异常，按缺证停验升级，不得放行。
- **非 `200` 响应完整 CDN 响应头采集**：线上验收脚本在捕获任意非 `200` 响应时，须统一记录毫秒级时间戳及完整 CDN/代理响应头：`retry-after`、`x-cache`、`via`、`age`、`server`、`x-served-by`、`x-fastly-request-id`、`etag`、`date`（同时保留 `status` 与 `content-type`），便于后续准确归因。

## 后台完整回归

完整单测、数据检查和整站浏览器由 `.github/workflows/full.yml` 每日及手动执行，详见 [TESTING 第 6 节](TESTING.md#ci-659-validation)；它不部署、不触发 Release。真实失败按 Issue 认领修复，不写成已通过。
