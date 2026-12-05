# AGENTS.md — AI 编码代理工作说明

## 编码代理 / 无人值守维护（必读）

开始或继续实现前，先读 [docs/MAINTENANCE.md「授权核验」](docs/MAINTENANCE.md#issue-authorization) 与当前原始 Issue。CONTRIBUTING 与本文件冲突时，以 [CONTRIBUTING.md](CONTRIBUTING.md) 为准。

- 每个 Issue 只有一个实现写者和一个实现 PR；同时在审 PR 不超过 4 个。不同角色在同一 Issue 正文按阶段交接，不另开阶段 Issue。不同 Issue 的并行处理/开发与合并发布顺序见 [MAINTENANCE「按事项并行、合并发布串行」](docs/MAINTENANCE.md#按事项并行合并发布串行)。
- 开工前核验原 Issue 的最新范围、验收标准、非目标、阶段和状态标签、当前认领/负责人、关联 PR 与 Hold/依赖。进入软件开发即获得该 Issue 既定范围内的开发授权，无需维护者另行批准；符合阶段与认领协议的事项允许自动认领，不批量认领或扩大范围。
- 关闭的 Issue 不重开、不重复实施；只有维护者在原 Issue 记录新的明确授权后例外。不得自行解除、绕过或清除 Hold。
- 实际 UX 工作须在同一 Issue 正文直接嵌入覆盖主要界面和重要状态的完成态设计图。只有无实际 UI 改动（纯 docs/data，或经逐组件核实零界面/交互/状态/文案改动的纯逻辑修复）时，产品经理可在同一 Issue 记录 UX 不适用、理由与已核对消费组件；细则见 [Issue 生命周期](CONTRIBUTING.md#issue-lifecycle)。
- Issue 相关设计图、截图和走查图一律通过 [GitHub Issue 原生附件](role/experience-design.md#issue-design-images)上传并嵌入原 Issue 正文。禁止提交到代码仓库或另开纯图片 PR。
- 完成阶段交接后，按 [CONTRIBUTING「经验回写」](CONTRIBUTING.md#experience-writeback) 把跨 Issue 可复用且已核实的经验写回本角色的 [role/](role/README.md) 指南；没有就不写。
- 独立复核、按风险选择的 CI、持续合并/发布/关闭授权与 **2026-12-05 五项流水线提速规范**（TRD 按复杂度分级跳过、编码模型分流与 45 分钟/1 轮返工熔断、纯领域零 UI 底座单免线上浏览器验收与同批多单合并发版验收、契约冻结即并行、PR 复核审图瘦身至 4–6 张代表图），以 [CONTRIBUTING.md](CONTRIBUTING.md#pipeline-speedup-2026-12-05)、[TESTING](docs/TESTING.md) 与 [RELEASING](docs/RELEASING.md) 为准。本文件和维护说明不另授产品范围或发布权限。

### 数字不换行（`.num` / `.nw`）

界面上的数值与「数字+单位」必须不折行：用 **`.num`**（tabular 数字）和/或 **`.nw`**（nowrap）包住；360 宽下「1个村民」一类折行视为 bug。详见 MAINTENANCE「设计硬规则」。

### Hold（勿开）

选择或继续工作前核验原 Issue 的最新 Hold、待确认、阻塞与依赖状态。只有维护者在原 Issue 明确授权后才能解除 Hold；本文件不枚举当前 Hold，也不清除或扩展任何授权。

## 项目是什么

帝国时代 II 决定版（AoE2 DE）的中文资料站和计算工具：文明、单位、科技、建筑、科技树、文明加成百科，加上文明对比、科技模拟器、单位 PK 等工具。

- 线上：https://linhongcun.github.io/aoe2-analyzer/（GitHub Pages，push 到 `main` 才部署）
- 数据版本：DE Update 188329，所有上游固定版本见 `data/sources/data_sources.json`
- 界面文字全部是简体中文

## 技术栈

Vite 6 + React 18 + TypeScript（strict、`noUncheckedIndexedAccess`）+ react-router 6 `HashRouter`（路由都是 `#/...`，例如 `#/unit/:id`、`#/duel`；路由表在 `src/app/routes.tsx`）+ lucide-react。无运行时 CDN。数据脚本用 Python 3.10+。详细分层见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

页面的路由、导航、首页分组和静态标题/说明以 `src/shared/nav/pageRegistry.ts` 为唯一登记表。`src/app/pageRegistry.tsx` 只放对应的 `import()`（`shared/` 不能引用功能页）。`routes.tsx`、导航与首页（`HOME_GROUPS`）、`scripts/page_metadata.mjs` 和分享用 `PageMeta` 都从登记表派生，不要手改平行名单。新增或改动页面先改登记表。详见 [路由、导航与元数据](docs/ARCHITECTURE.md)。

## 目录

| 路径                   | 内容                                                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/`             | 路由 `routes.tsx`、布局 `Layout.tsx`（页眉/导航/页脚）、`nav/`                                                                                                                                                                                                                 |
| `data/`                | 跟踪的数据载荷，只放 `.json`；按游戏数据、内容、schema、参考、证据、来源、测试 fixture、审计记录（`reports/`）和补丁差异记录（`patch-notes/`）分类，归属与校验入口见 [docs/DATA-LAYOUT.md](docs/DATA-LAYOUT.md)                                                                |
| `src/data/`            | TypeScript 数据适配器和别名代码：`index.ts`（`civs` 与异步入口）、`core.ts`（类型化 `CORE`）、`eco.ts`、`hooks.ts`、`raw/*.ts`（核心 JSON 原样转出，仅数据层内部使用）、`aliases.ts`；JSON 载荷位于 `data/`                                                  |
| `src/content/`         | 内容 schema 的策略代码 `schema/policy.mjs` 和预编译校验器 `schema/compiled/`；schema 输入在 `data/schemas/`                                                                                                                                                                    |
| `src/domain/`          | 领域逻辑，纯函数、不依赖 React，必须配 Vitest 单测（`duel.ts` 战斗、`realCost.ts` 等采集时间、`search.ts` 搜索、`simulator.ts`、`buildSim.ts` 等）                                                                                                                             |
| `src/features/<模块>/` | 各页面：`civs` `units` `techs` `buildings` `tree` `bonuses` `compare` `simulator` `duel` `builds` `search` `home` `about` `feedback`                                                                                                                           |
| `src/shared/ui/`       | 通用组件；图标登记在 `Icon.tsx` 的 `ICONS` 表                                                                                                                                                                                                                                  |
| `src/shared/styles/`   | 样式，颜色只用 `tokens.css` 里的设计令牌                                                                                                                                                                                                                                       |
| `scripts/`             | 数据管线（`build_data.py`、`effects_build.py`、`eco_build.py`、`pinyin_build.mjs` 等）、`release.mjs`/`release-notes.mjs`/`release-workflow.mjs` 发版脚本、`check-pr-title.mjs`、`check-colors.mjs`、`check-css.mjs`、`check-layers.mjs` 分层边界检查（`npm run lint:layers`） |
| `release-notes/`       | 待发布的零冲突 JSON 变更片段（`<issue>.json` 或 `<issue>-<slug>.json`），由网站实现 PR 提交、合入 `main` 后自动汇总写入 `CHANGELOG.md` 并递增版本后删除（详见 [docs/RELEASING.md](docs/RELEASING.md)）                                                                         |
| `tests/unit/`          | Vitest（`*.test.ts`，只有这里会被收集）                                                                                                                                                                                                                                        |
| `tests/e2e/`           | Playwright（`*.spec.ts`），默认宽度 1280                                                                                                                                                                                                                                       |
| `tests/py/`            | Python 数据脚本测试                                                                                                                                                                                                                                                            |
| `docs/`                | 当前架构、数据更新与来源、测试/发布流程和维护规则；产品规格留在原 Issue。Markdown 只放这里（另有 `role/`、`.github/` 和根目录 README / AGENTS / CONTRIBUTING / CHANGELOG）；`docs/reports/`、`docs/patch-notes/` 是 `data/` 下 JSON 记录的排版，由生成器重排，不手改           |
| `role/`                | 各角色的接手指南（产品管理、体验设计、软件开发、产品运营、独立的游戏分析师）与文明打法经验（`game-strategy.md`，由游戏分析师维护），索引见 [role/README.md](role/README.md)                                                                                                    |
| `public/img/`          | 游戏图标（生成）                                                                                                                                                                                                                                                               |

分层边界（#281，CI 用 `npm run lint:layers -- --strict` 检查，有任何违规即失败；不带 `--strict` 只报告、总以 0 退出）：`features/X` 不 import `features/Y`（要共享的挪到 `shared/` 或 `domain/`）；`shared/` 不 import `features/`、`app/`；`domain/` 不 import react、`features/`、`app/`、`shared/ui`；核心数据 JSON `data/game/{civs,units,techs,buildings,trees,eco,effects}.json` 只能由 `scripts/check-layers.mjs` 的 `LOADERS` 里逐个登记的 7 个文件直接 import，src 下其他任何文件（含 `shared/`、`app/`、`data/` 其他文件）都要经它们读取：`src/data/index.ts`（civs 随主包；trees 动态 import 拆包；`loadCore()` 动态 import `src/data/core.ts`）、`src/data/raw/civs.ts` `raw/units.ts` `raw/techs.ts` `raw/buildings.ts` `raw/eco.ts`（原样转出，不做转换）、`src/domain/datEffects.ts`（特例：effects.json 的类型与转换）。`src/data/raw/*` 只能由 `src/data/**` import（规则 `raw-direct`，#1029）：其他层同步读单位/科技/建筑用 `src/data/core.ts` 的 `CORE`（与 `loadCore()` / `useCore()` 是同一个对象，带 `dlc`、`type`、`introducedUpdate` 和 `unitById` 等索引），读文明用 `src/data` 导出的 `civs`，读经济数据用 `src/data/eco.ts`；不要再写局部类型或自建索引。静态 import `CORE` 会把目录数据带进所在 chunk，随主包加载的模块只能用 `loadCore()` / `useCore()`。新增入口要登记进 `LOADERS` 并同步更新本段和 `docs/ARCHITECTURE.md`。`import type` 和动态 `import()` 同样计入。

## 数据来源规则（最重要）

专题数据也经类型化入口读取（#1031）：`src/data/garrisonHosts.ts` 导出只读 `GARRISON_HOST_IDS`；`mapCatalog.ts` 导出 `MAP_CATALOG`；`relicIncome.ts` 导出 `RELIC_INCOME_RAW: unknown`，由调用方继续校验。`ui-data-json` 禁止 `features/`、`shared/`、`app/` 静态或动态 import `src/data/**/*.json` 和现位于 `data/game/**/*.json` 的载荷；功能自带 JSON 及已迁出的 `data/content/`、`data/reference/` 内容不受此规则限制。原按需读取地图/圣物的代码仍须动态 import 对应 TS 入口，保留失败重试。

- **游戏数字只从数据里读，不要凭记忆写。** 来源：`data/game/civs.json` 等生成文件（派生自 [SiegeEngineers/aoe2techtree](https://github.com/SiegeEngineers/aoe2techtree) 固定提交）和由 DE 原版 `.dat` 派生的 `effects.json` / `eco.json`。issue、设计稿、测试里写的数字和数据不一致时，以数据为准，并在 issue 里说明。
- **Markdown 只给人看，机器读 JSON（#1077）。** 代码、测试和 CI 不读 Markdown 正文，也不对它跑正则；要用的字段由生成器写进 `data/` 的 JSON，Markdown 是那份记录的排版。例外只有根目录 `CHANGELOG.md`（发版脚本解析）和检查文档本身的脚本。`npm run lint` 里的 `scripts/check-docs-boundary.mjs` 会拦下放错位置的 Markdown、`data/` 里的非 JSON 文件和代码里的 Markdown 读取。详见 [docs/DATA-LAYOUT.md](docs/DATA-LAYOUT.md)。
- 生成的 `data/game/*.json` 和 `public/img/*` **是提交在仓库里的**，但只能由脚本生成（`npm run data`、`npm run effects`、`npm run eco`），不要手改；CI 会校验 `effects.json`、`eco.json` 可由固定 `.dat` 原样复现。
- **`.dat`（© Microsoft）和下载缓存 `scripts/.cache/` 绝不提交**（已 gitignore），只在构建时下载。
- 开局模拟来源证据使用 `scripts/build_sim_source.py` 的有界摘要，完整中间输出留在忽略缓存；`data/evidence/*197*source*.json` 每份限 64 KiB，历史原件仅按固定指纹保留，不追加豁免。命令、固定来源与审阅边界见 [来源证据流程](docs/BUILD-SIM-SOURCES.md)。
- 文明类型与参考开局改 `data/sources/civ_meta.json`。社区来源（攻略、别名、俗称）只收 2020 年以后的；没能核对的标「未核实」。

## 命令（均已在仓库核对）

```bash
npm ci                     # .npmrc 已设 legacy-peer-deps
npx playwright install chromium   # 首次跑 e2e 前
npm run dev                # http://localhost:5173
npm run lint               # ESLint + 颜色令牌检查 + CSS 检查 + 文档与数据边界检查
npx tsc -p . --noEmit      # 类型检查（与 CI 一致）
npx prettier --check .     # 格式检查（CI 不跑；改格式用 npm run format）
npx vitest run             # 完整单测；仅在需要完整范围时运行，等同 npm test
npm run build              # tsc + vite build → dist/
npm run pinyin:check       # 拼音索引 search-py.json 是否最新（改了名称/别名/加成文本后跑）
npm run test:py            # Python 测试
npm run content:check      # 全部内容/数据 JSON 的结构与公开来源检查；默认告警
npm run content:check -- --strict # CI：全部原始内容与数据结构严格检查
node scripts/check-source-presentation.mjs # 开局与一局入门实际公开来源的严格检查
npm run content:validators -- --check # 五处读取边界的预编译校验器与 schema 一致
python3 scripts/contrast.py       # 设计令牌对比度（WCAG AA，CI 会跑）
```

以下 e2e 全量命令用于手动完整检查；普通更新按相关测试计划执行，不默认跑整站。Playwright 默认自己起 `vite preview --port 4173 --strictPort`（先 `npm run build`）。端口被旧进程占用时先释放：

```bash
fuser -k 4173/tcp; npm run build && npx playwright test --reporter=line
```

或者自己托管 `dist/` 再用 `BASE_URL` 指过去（设了 `BASE_URL` 就不会自动起服务器）：

```bash
npm run build
(cd dist && python3 -m http.server 4173) &   # 站点用相对路径，可直接托管 dist
BASE_URL=http://localhost:4173/ npx playwright test --reporter=line
```

多个代理并行时每个用自己的 `git worktree` 和端口，不在共享目录切分支，不用 `git stash`。测试范围、命令和报告要求见 [docs/TESTING.md](docs/TESTING.md)。

## 合并前必须通过

按 [CONTRIBUTING「验证投入」](CONTRIBUTING.md#按改动风险控制验证投入2026-10-25) 为每份代码做一次适用验证。默认 CI（static、构建、7 条窄冒烟）、CI full 与部署范围见 [TESTING 第 6 节](docs/TESTING.md#ci-659-validation)和 `.github/workflows/`。

CI full（每日/手动）不是普通 PR 的合并条件；默认窄冒烟失败或错构建不得部署。CI 每次实跑，不复用其他 run 的结果；main 始终重建真实 SHA 并用同一份 `dist` 部署。

## 测试规则

2026-11-10，以 [TESTING](docs/TESTING.md) 文首为准，取代旧的受保护验收、先红用例和四宽门禁。

- Kent 只确认这次改动的功能是否正常。每 PR：必要冒烟，加与 diff 直接相关的测试。纯布局不重跑无关计算或数据。全站全尺寸主题矩阵不是门禁。PR 独立只读复核审图聚焦 diff 直接相关的核心态与关键边界（**4–6 张代表图**替代每单必审 15–19 张全矩阵图），保持真实验证与 `0 P0 / 0 P1` 标准不降。
- 旧布局、旧入口、旧链接协议、重复功能不必兼容。有意合并、替代或删除不算 bug，相关旧断言可改成新行为或删除。计算或数据改动要核对该结果，不能靠删断言掩盖错误。
- 报告分开写实际执行、CI 范围（默认是 static、构建身份和 7 条窄冒烟）和未验证项。`Relates` / `Fixes` 仍见 [TESTING](docs/TESTING.md#编码代理交接)。

## 界面约定

- 中文界面，用语和已有页面一致；新增文案参照相邻页面的写法。
- **数字不换行**：数值、「数字+单位」不能被折到两行（例如「1个村民」在 360 宽折行就是 bug）。
- 图标只用 Lucide（在 `src/shared/ui/Icon.tsx` 登记后 `<Icon name="..." />`），禁止 emoji 和 Unicode 符号当图标（ESLint 会拦）；游戏美术图标除外。
- 文字不小于 12px；可点区域不小于 44×44；颜色只用设计令牌，对比度满足 WCAG AA。
- 当前体验设计原则与交接规范：[role/experience-design.md](role/experience-design.md)；新 UI 令牌、共享原语与新功能接入清单以 [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md) 为准（机器证据与边界见 [docs/DATA-LAYOUT.md](docs/DATA-LAYOUT.md)）。具体需求、授权和完成态设计图留在原 Issue。

## 怎么读 issue

阶段职责、正文结构、领取与交接按 [CONTRIBUTING「Issue 生命周期」](CONTRIBUTING.md#issue-lifecycle) 执行。每个未关闭 Issue 仅有一个阶段标签；类型、优先级、真实的 `待确认`、`阻塞`、`候选`、`已部署`仍各按本文件定义独立处理。按 2026-11-26 维护者授权，常规产品取舍由产品经理查证事实后自主拍板推进，不再为此停在 `待确认`；进入软件开发即授予既定范围内的开发权限，不扩大产品范围或自动解除真实阻塞；仅因旧授权门槛产生的限制按 2026-11-15 更正清除。

- **版本范围 issue**：标题形如「vX.Y.Z 版本范围（已冻结）」，正文按 A/B/C… 列出本版每一项的改动位置、要跟着动的测试和门禁（参考 #162）。只做范围内的项；范围定好就冻结，做的过程中发现的新问题不要顺手改，记成下一版候选（如「[v0.12.0 候选] …」或写进范围 issue 的「不在范围」）。
- 「待村长确认」的范围还没定，不要开工。
- 标签分三组：
  - 类型：`bug`、`feature`、`data`（游戏数据、开局数据的补充或校正）、`docs`、`chore`
  - 优先级：`P0`（尽快）、`P1`（下一两个版本内）、`P2`（排期时再定）
  - 状态：`候选`（版本候选，未进入范围）、`待确认`（等维护者明确决定）、`阻塞`（被数据、依赖或决定卡住）、`已部署`（网站事项已核实真实部署/线上验收/正式 Release，或纯领域零 UI 底座单已合入 `main` 且远端 CI 绿灯；完成范围可直接关闭）

`已部署` 是已核实的交付状态。带 UI 的网站事项加标前核对真实部署、线上验收与正式 Release（同批多单可成批串行合入 `main`、统一发 1 版并做 1 次单 SPA 全量线上验收后统一加标关单）；按 2026-12-05 提速规范，**纯领域零 UI 底座单**合入 `main` 且远端 CI（静态检查、单测与构建）绿灯后即达交付标准，不再额外等待线上四宽双主题单 SPA 浏览器验收，直接回填原单、加 `已部署` + `阶段:已上线` 并 `COMPLETED` 关单以尽快放行下游单。不把 PR 绿灯、未过 `main` CI 或待发布当作完成。维护者已授权完成交付后直接关闭 issue，见 [CONTRIBUTING「已部署 issue 的持续关闭授权」](CONTRIBUTING.md#已部署-issue-的持续关闭授权2026-11-03)；不再要求保留 OPEN 等待额外产品走查。网站实现与纯领域零 UI 底座单 PR 使用 `Relates`，交付核验后由执行者关闭（纯文档/纯流程仓库交付使用 `Fixes` 且不加 `已部署`）；不因 OPEN 就重复领取。候选、受阻塞或范围尚未完成的事项不能标成已部署并据此关闭。

- **带 `待确认` 或 `阻塞` 的 issue 不要动手。**（按 2026-12-05「契约冻结即并行」规范，领域/UI 分离的父子单在前置单 TypeScript 契约经 TRD 评审冻结后，下游 UI 单可立刻在独立只读 worktree 并行完成只读 TRD 编写与独立只读 TRD 评审，但前置单合入 `main` 前严禁改代码或开 PR。）
- issue 类型看标签，不看标题前缀。验收标准写在 issue 里。测试只要求能说明功能是否正常，不因缺少宽度或状态矩阵而停工。条目见 `.github/ISSUE_TEMPLATE/`。
- 选择新 issue 或准备新开 PR 前先查关联 PR；新候选已有 open PR 时跳过，避免重复实现。自己仍有效认领的事项已有 open PR 时，继续同一个 PR 的 CI、复核、修复与交付，不重新认领或另开 PR。

<a id="dev-exec-2026-11-10"></a>

## 开发执行（2026-11-10）

开发重构按维护者当前单独使用这个站点来做，可以改掉旧行为。旧页面结构、入口、链接协议和旧用例都不必留下来兼容。重复功能可以合并，有更好替代可以替换，没有独立价值可以删除。改动说明写清有意舍弃的行为。不为删减本身设目标，不为保住旧行为加兼容层。实现时按该页已经确定的核心任务摆内容。视觉以设计角色的界面稿为准，本节不规定版式，也不用折叠或换皮代替视觉。

选哪些测试、怎样写报告，以「测试规则」和 [TESTING](docs/TESTING.md) 文首为准。产品取舍、出处和视觉目标见 CONTRIBUTING「角色」。本节不另设门禁，不改发布、审阅和关闭授权。

## 工作流

完整阶段交接和同一 Issue 正文约定见 [CONTRIBUTING「Issue 生命周期」](CONTRIBUTING.md#issue-lifecycle)。多个角色依阶段先后更新同一个 Issue；软件实现仍一个 Issue 一个 PR、一个实现执行者。普通已授权更新默认直接对最新 `main` 提 PR；仅需要多项冻结集成时以 `release/vX.Y.Z` 为目标。使用版本分支时先更新到其最新提交，不为简单更新额外建立发布分支。

1. 只处理自身角色负责的唯一阶段。认领前核对最新正文、唯一阶段标签、认领、关联 open PR、Hold/`待确认`/`阻塞` 和范围；进入软件开发即获既定范围内的开发授权，不另设实施许可。移除仅因缺少另行实施授权或禁止自动认领产生的限制及 `待确认`；范围、设计、数据、依赖等真实缺项仍须解决。阶段单向推进；发现当前阶段缺项时记录并在原 Issue 串行协调补齐，不回退、不扩大范围。按 2026-12-05 规范：仅核心领域算法、物理/数值仿真、Python `.dat` 管线与跨模块底座单保留开 PR 前独立只读 TRD 复核；低风险 UI/文案/样式精修单或 UX 已提供完整逐字文案、CSS 断点与 E2E 断言清单的轻量前端单跳过「写长 TRD → 独立 TRD R1/R2 复核」，直按 UX 规格编码并在 PR 描述写清改动清单与测试计划；领域/UI 分离父子单在前置单 TS 契约经 TRD 评审冻结后，下游 UI 单可在独立只读 worktree 并行完成只读 TRD 编写与评审（前置单合入 `main` 前严禁改代码或开 PR）。编码模型按难度分流：常规 UI 与中低复杂单优先免费 `SWE-2.1 Max`（Devin TUI 核实），复杂算法/数值求解/物理仿真底座单直用强推理模型；Devin 实现单首轮返工未过审或单轮超 45 分钟未收敛即熔断切强推理模型（严守隔离、全新会话、同时在审 PR ≤ 4，不切付费模型绕限流）。自己仍有效认领的事项已有 open PR 时，继续同一 PR；选择新事项时，已有 open PR 则跳过。阶段与认领不一致或已有他人认领时停止并协调。
2. PR 标题必须是 Conventional Commits，CI 会检查：`类型(#issue): 描述`，类型为 `feat fix docs chore data test ci refactor style perf build revert hotfix`。例：`fix(#13): 科技涉及单位只显示一处`。静态数据快照用 `data`。
3. PR 描述按交付条件选关键词，并附本地测试结果，写明实际执行、CI 范围和未验证项（跳过前置 TRD 的轻量前端单在 PR 描述写清改动清单与测试计划）。不要求四宽截图。网站实现 PR 写 `Relates #N`，避免合入即提前关闭；在 `release-notes/<issue>.json` 写一句玩家能看懂的中文更新说明（不手改 `package.json`、`package-lock.json` 与 `CHANGELOG.md` 顶部）；Pages、线上核对和正式 Release 通过后（同批多单可统一发 1 版并做 1 次单 SPA 全量线上验收），由执行者加 `已部署` + `阶段:已上线` 并直接 `COMPLETED` 关闭已完成范围的 issue。纯领域零 UI 底座单亦写 `Relates #N`（无玩家可见更新时不提交 `release-notes/*.json`），合入 `main` 且远端 CI（静态检查、单测与构建）绿灯即达交付标准，免等线上四宽双主题单 SPA 浏览器验收，直接回填原单加 `已部署` + `阶段:已上线` 并 `COMPLETED` 关单以放行下游单。合入即完成、无需网站交付的纯文档或纯流程仓库事项可写 `Fixes #N`（不提交 `release-notes/*.json`，不加 `已部署`）。合到非默认分支不会自动关 issue，发版时仍核对实际状态。细则见 [TESTING](docs/TESTING.md#编码代理交接) 与 [RELEASING](docs/RELEASING.md)。
4. 默认审阅门禁：实现者之外的独立代理在全新严格只读会话复核（`0 P0 / 0 P1` 准入）＋按风险选择的一次验证；PR 留下实际验证的提交 SHA、复核范围、结果和未解决问题；审图聚焦 diff 直接相关的核心态与关键边界（**4–6 张代表图**替代每单必审 15–19 张全矩阵图），保持真实验证标准不降。测试范围见「测试规则」，不把四宽或先红用例当作门禁。只改文档或纯样式且不动逻辑和测试的 PR 可走 CI 绿的轻量规则。release/main 可以按代码树、策略、范围和真实来源复用成功证据，不机械重跑相同验证。不得伪造他人结论、删除分支、修改仓库权限，或用删断言掩盖计算和数据错误；已获授权时按顺序集成并发布。
5. 版本号一律三段 `vX.Y.Z`。网站实现 PR 通过 `release-notes/<issue>.json` 声明更新说明与递增级别（默认 `patch`），完成独立复核和适用验证后合入 `main`（同批多单逐单过 CI 与独立只读 PR 复核后可成批串行合入 `main`）；`main` 的 `prepare` 统一汇总待发布片段并推送 `chore(release): vX.Y.Z`（含 `package.json`、`package-lock.json` 与 `CHANGELOG.md`），随后派发精确部署提交的 `CI / Deploy`（`check` 实跑 static、真实 SHA 构建和窄冒烟，`deploy` 用同一份产物发布 Pages）。纯文档、纯流程与无玩家可见变更的纯领域零 UI 底座单不递增版本号。Release 核对线上版本/构建、本次功能及 tag，直接打包同一已部署产物和校验文件后正式发布，不再二次构建或默认跑大范围线上回归；同批多单做 1 次单 SPA 全量线上验收后统一关单，纯领域零 UI 底座单免等线上浏览器验收、合入 `main` 且远端 CI 绿灯即关单。按持续发布授权自动继续，无需再问是否上线；不要在 `main` 的检查和部署尚未结束时让脚本等待部署。

## 提交身份

- 不要用 `@users.noreply.github.com` 邮箱做 git author（会把提交归到别的 GitHub 用户）。用仓库现有的身份或维护者指定的身份，提交前 `git config user.email` 确认。不修改用户的 git author 配置。
- `Co-authored-by` 只记录这次实际参与代码、提交说明或 PR 正文的 coding agent。coding agent 指产品或执行工具。底层模型名不是参与者。只写实际参与者；多方都实际参与时，每个参与者各写一行。认不出执行工具时不写代理 trailer，空缺不得填成 DeepSeek Harness，也不得填成任何其他已知身份。
- 下面每行只在对应产品实际参与时使用，整段不是提交模板：
  - Claude Code：`Co-Authored-By: Claude Code <noreply@anthropic.com>`
  - Codex：`Co-authored-by: Codex <noreply@openai.com>`
  - DeepSeek Harness：`Co-authored-by: DeepSeek Harness <noreply@deepseek.com>`。这是本仓库 [#778](https://github.com/linhongcun/aoe2-analyzer/issues/778) 的项目约定。已查阅的 DeepSeek 官方文档没有给出这一固定身份。该邮箱未绑定 GitHub 账号，只有文字署名。
  - Cursor：git author 已是 `Cursor Agent <cursoragent@cursor.com>` 时不必再写同一身份。否则仅在 Cursor 实际参与时写 `Co-authored-by: Cursor Agent <cursoragent@cursor.com>`。Cursor 帮助页中的 Made with Cursor 是 Cursor 自己的 trailer，不表示 Claude Code、Codex 或 DeepSeek Harness 参与过。
- 邮箱、名称和历史别名的核实记录以 [CONTRIBUTING「AI 代理署名」](CONTRIBUTING.md#ai-代理署名) 为准；两处冲突时以 CONTRIBUTING 为准。author/committer 仍用仓库身份；squash 合并后 GitHub 的 author 是合并者。不得用他人或其他账号的 noreply 邮箱冒充归属。
- 不要提交 `.dat`、`scripts/.cache/`、`dist/`、截图 png、`node_modules`。
