# 帝国时代 II 分析器 (AoE2 DE Analyzer)

在线访问：https://linhongcun.github.io/aoe2-analyzer/

帝国时代 II 决定版（DE）的中文百科与分析工具。数值对应 **DE Update 188329**（2026-10-28），效果与经济数据直接派生自上游固定目录与游戏原版 `.dat`（全部固定上游版本见 [`data/sources/data_sources.json`](data/sources/data_sources.json) 与线上[关于数据](https://linhongcun.github.io/aoe2-analyzer/#/about-data)）。站内文明能力指数与评分仅供备战对照参考，不代表实战胜率或精确战力。

## 模块 / Modules

全站共 18 项在役入口，按 [`src/shared/nav/pageRegistry.ts`](src/shared/nav/pageRegistry.ts) 分为「战斗模拟（5）」「经济与建造（6）」「资料与数据（7）」三大分区；目录条目总数以站点实际展示与 `data/sources/data_sources.json` 为准。

### 战斗模拟

| 模块       | 路由                 | 说明                                                                                                                                                                                                                                                |
| ---------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 单位 PK    | `#/duel`             | 2D 逐单位实战仿真与 Canvas 回放，支持 `1v1` / `N vs M` / `等资源`（含加权性价比）/ `混编` 四模式；支持高地坡度、散阵/窄口战场环境、单侧最高 120 实体规模、特色战斗机制与状态特效、远程溅射与友军误伤；混编支持每侧最多 3 座陆战防御建筑槽（瞭望箭塔、警戒箭塔、大型箭塔、城堡、城镇中心、炮塔、城楼、营垒、强化教堂 9 种）、驻军配置、3 档摆位（阵前抗伤 / 居中护兵 / 阵后火力）及主副弹丸齐射、爆塔弹兵与 2D 战场渲染；保留升级前方案对照与分享 |
| 科技模拟器 | `#/simulator`        | 选择文明、时代、科技与团队加成，查看单位与建筑满科属性、克制加成与累计研究费用                                                                                                                                                                      |
| 阵容推荐   | `#/formations`       | 按文明查看配兵建议、核心短板和测算入口                                                                                                                                                                                |
| 攻城拆建筑 | `#/siege`            | 按攻城单位、数量、文明与科技配置估算拆建筑理想齐射击数、游戏秒与 1.7× 现实秒                                                                                                                                                                        |
| 驻军回血   | `#/garrison-healing` | 核对建筑驻留与治疗资格、草药效果及单位生命科技下的单目标理论恢复时间（旧地址 `#/garrison`、`#/garrison-general` 自动跳转）                                                                                                                          |

### 经济与建造

| 模块         | 路由             | 说明                                                                                                                                                               |
| ------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 沙盘         | `#/sandbox`      | 选好文明与地图（支持通用标准陆图 / 竞技场 1v1 / 阿拉伯半岛 1v1），按目标自由推演开局流程与实算经济曲线；含市场交易、外部骚扰预设与一键送入单位 PK 验算（旧地址 `#/builds` 自动透传参数重定向） |
| 生产与费用   | `#/production`   | 按文明、时代与科技计算持续生产资源与村民配比、训练总价、跨文明训练对照与多兵种阵容新增费用；可复制方案链接                                                         |
| 经济科技收益 | `#/eco-payoff`   | 固定村民人数、距离与已有科技，对比伐木、采矿单项采集科技的研究投入、完成后增量收入与等采集时间收支平衡                                                             |
| 多人施工     | `#/construction` | 比较建筑施工人数、理论完工时间、总村民工时与显式采集条件下的原采集停采估算                                                                                         |
| 圣物收益     | `#/relic-income` | 按 1v1 已生效圣物数量与时长，分开估算黄金与食物固定收入并标明本方加成来源                                                                                          |
| 市场买卖     | `#/market`       | 按文明、库存、行情与交易顺序逐笔估算市场买卖报价、库存预算与两份方案收支（游戏内部小数余额可能造成累计差异）                                                       |

### 资料与数据

| 模块         | 路由                                | 说明                                                                                                                                                   |
| ------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1v1 数据看板 | `#/dashboard`                       | 按 6 个专题速查 1v1 备战数据：各时代强势、后期缺金榜、满科之最、提前解锁、经济与爆兵、实战冷知识（所有分值仅作备战对照，不代表实战胜率）               |
| 文明         | `#/civs`、`#/civ/:en`               | 按必备单位与科技组合筛选、复制完整筛选链接；详情含定位、特色单位/科技、文明加成与**完整科技树（`#/civ/:en?tab=techtree`，旧地址 `#/tree/:civ` 自动跳转，`#/tree` 与 `#/list` 跳转至 `#/civs`）** |
| 单位         | `#/units`、`#/unit/:id`             | 按作战单位家族计（精锐版并入对应单位），含属性、克制、升级路线、普通/精锐切换与交互式科技加成面板（内嵌科技模拟器）                                    |
| 建筑         | `#/buildings`、`#/building/:id`     | 属性、可生产单位、可研究科技、建筑模拟器与驻军预览，并提供攻城拆建筑、多人施工、驻军回血等工具联动入口                                                 |
| 科技         | `#/techs`、`#/tech/:id`             | 效果、费用、前置与「作用对象」（与模拟器同一判定）                                                                                                     |
| 地图         | `#/maps`                            | 83 张固定图源标准随机地图双语目录、预览图与分类，以及 4 张常驻竞技图（阿拉伯半岛、竞技场、黑森林、游牧）的 `1v1–4v4` 物理建模工作台                    |
| 文明加成     | `#/bonuses`、`#/civ/:en/bonus/:idx` | 文明加成与团队加成明细：中英原文、适用时代、数值示例、作用对象与 `.dat` 原始效果                                                                       |

### 通用

- **全局搜索**：`Ctrl+K`（macOS `Cmd+K`）搜索文明、单位、科技、建筑、文明加成及工具页面。
- **报错/反馈与功能建议**：页脚提供「报错/反馈」与「功能建议」入口（各详情页与工具页右上角亦提供「报错/反馈」），点击后打开预填当前页面地址与数据版本的 [GitHub issue](https://github.com/linhongcun/aoe2-analyzer/issues/new)；模板见 `.github/ISSUE_TEMPLATE/`。

## 数据与流水线 / Data pipeline

| 数据                                                                                        | 来源                                                                                                                   | 脚本                                                                              |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 文明、单位、科技、建筑、科技树、中英文本、图标（`data/game/{civs,units,techs,buildings,trees}.json`、`public/img/`） | [SiegeEngineers/aoe2techtree](https://github.com/SiegeEngineers/aoe2techtree)（固定提交见 `data/sources/data_sources.json`） | `npm run data`（`scripts/build_data.py` + `scripts/pinyin_build.mjs`）            |
| 科技/文明加成/团队加成的结构化效果（`data/game/effects.json`）                              | DE 原版 `empires2_x2_p1.dat`（上游仓库、固定提交与 sha256 统一见 `data/sources/data_sources.json`）                    | `npm run effects`（`scripts/effects_build.py` + 审计 `scripts/effects_audit.ts`） |
| 经济/开局数据（训练/建造/研究时间与费用、村民采集速率、文明经济效果，`data/game/eco.json`） | 同上固定 `.dat`                                                                                                        | `npm run eco`（`scripts/eco_build.py`，对账见 [`docs/reports/ECO-DATA.md`](docs/reports/ECO-DATA.md)） |
| 专题机制与能力评估底座（驻军、攻城、施工、圣物、市场、文明评估等）                          | 同上固定 `.dat` 与目录派生；全部文件归属见 [`docs/DATA-LAYOUT.md`](docs/DATA-LAYOUT.md)                                | 各专题生成与校验脚本（见 [`package.json`](package.json) 与 [`docs/DATA-UPDATE.md`](docs/DATA-UPDATE.md)） |
| 地图目录与物理建模底座（`data/game/mapCatalog.json`、`data/game/mapModels.json`、`public/img/maps/`） | AoE2 Companion 归档快照、固定地图预览源（见 `data/sources/data_sources.json`）与多局排位录像物理校准                   | `scripts/map_previews.py`、`scripts/map_catalog_build.py` 等（见 [`docs/DATA-LAYOUT.md`](docs/DATA-LAYOUT.md)） |
| 开局基准数据（`data/game/build-orders/*.json`）                                             | 社区开局转写，逐个注明出处（[数据](data/game/build-orders/)；[验证](tests/unit/buildOrders.test.ts)）；现供经济模拟覆盖范围、加成适用性校验与回归测试基准使用（沙盘页已下线预置案例） | `npm run bo:check`                                                                |
| 基础数值对账（aoe2techtree vs `.dat`）                                                      | 同上固定来源                                                                                                           | `npm run stats:check`                                                             |

数据目录归属、运行时边界以及「Markdown 只放 `docs/`、机器读 JSON」的规则见 [docs/DATA-LAYOUT.md](docs/DATA-LAYOUT.md)。

- 全部上游固定版本（仓库、提交、sha256、补丁号、日期）单一集中在 **[`data/sources/data_sources.json`](data/sources/data_sources.json)**；站点页脚与抽屉菜单中的数据版本入口均链接到[关于数据](https://linhongcun.github.io/aoe2-analyzer/#/about-data)页。
- `.dat` 仅在构建时下载到 `scripts/.cache/`（已 gitignore），校验 **sha256 + 补丁标记**（标记由 `data:update` 从新文件计算并记录：文明/科技/效果数量、最新文明；另有最小常识检查）：`npm run dat:check`。用 [genieutils-py](https://github.com/SiegeEngineers/genieutils-py) 解析（首次运行自动建立 `scripts/.cache/venv`）。
- **.dat © Microsoft Corporation：本仓库与站点均不包含、不分发该文件**，只发布由它派生的数值。
- 效果差异与覆盖率见 [docs/reports/EFFECTS-AUDIT.md](docs/reports/EFFECTS-AUDIT.md)；新补丁：`npm run data:update`（检查上游 → 更新固定版本 → 重新生成全部数据、审计、对账 → 写 `data/patch-notes/<补丁号>.json` 并排成 `docs/patch-notes/<补丁号>.md`，**不自动提交**），详见 [docs/DATA-UPDATE.md](docs/DATA-UPDATE.md)。

## 开发 / Development

需要 Node 20+、Python 3.10+（仅数据脚本需要）。

### 日常开发与质检

```bash
npm ci               # .npmrc 已配置 legacy-peer-deps
npm run dev          # 本地开发（http://localhost:5173）
npm run build        # 页面元数据 + tsc 严格检查 + Vite 构建到 dist/ + 静态分享页
npm test             # Vitest 单元测试（domain 逻辑与生成数据）
npm run e2e          # Playwright 冒烟测试（需 npx playwright install chromium）；BASE_URL=<线上地址> 可测线上
npm run lint         # ESLint，并串联注册表、数据族、费用、可用性、文档边界、发版说明、颜色与 CSS 静态守卫
npm run format       # Prettier 格式化
```

### 数据与补丁维护

```bash
npm run data         # 从 aoe2techtree 重新生成 data/game/*.json、拼音索引与 public/img/*
npm run dat:check    # 下载并校验 .dat（sha256 + 补丁标记）
npm run effects      # 由 .dat 生成 effects.json 并重写 data/reports/effects-audit.json 与 docs/reports/EFFECTS-AUDIT.md
npm run eco          # 由 .dat 导出 eco.json（时间/费用/采集速率/经济效果）
npm run stats:check  # 基础数值与 .dat 对账
npm run data:status  # 只检查上游是否有新补丁（有更新退出码 10）
npm run data:update  # 补丁数据更新全流程（见 docs/DATA-UPDATE.md）
npm run test:py      # Python 测试：补丁号识别、差异摘要、标记校验与数据管线
```

其余细分校验、地图生成与发版脚本（如 `lint:layers`、`content:check`、`metadata:check`、`pinyin:check`、`introductions:check`、`bo:check`、`release` 及 `scripts/map_*.py`）见 [`package.json`](package.json)、[docs/TESTING.md](docs/TESTING.md) 与 [docs/RELEASING.md](docs/RELEASING.md)。

技术栈：Vite + React 18 + TypeScript（strict）+ react-router `HashRouter` + lucide-react。架构见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。五阶段流水线四角色交接与独立的游戏分析师角色指南见 [role/README.md](role/README.md)。软件开发交接（改哪里、游戏数字边界、最小验证、何时算上线）见 [role/software-development.md](role/software-development.md)。

## 部署 / Deploy

GitHub Actions（`.github/workflows/ci.yml`）对每个 PR/push 运行 static、构建和窄范围 Playwright 冒烟；完整 Vitest、Python 与数据再生成在每日/手动的 `full.yml` 运行。确切范围与部署条件见 [TESTING 第 6 节](docs/TESTING.md#ci-659-validation)。

只有 push 到 `main` 且计划与聚合检查成功时，`deploy` 才通过 `actions/deploy-pages` 发布；PR 不部署。线上手动验证命令和限制见 [RELEASING](docs/RELEASING.md)。

全站文档与数据来源入口见[文档索引](docs/README.md)。

## 数据与素材来源 / Credits

- 界面图标：[Lucide](https://lucide.dev)（ISC License），经 lucide-react 本地打包（不使用 CDN）
- DLC/资料片列表与图标（`public/img/dlc/`，缩放为 64px WebP）：来自 [seicing.com 文明发售列表](https://seicing.com/html/aoe2/index-aoe2.html)，并与 ageofempires.com 官方公告核对
- 时代图标（`public/img/ages/`，64px WebP）：来自 [SiegeEngineers/aoe2techtree](https://github.com/SiegeEngineers/aoe2techtree) `img/Ages/base_{dark,feudal,castle,imperial}_age.png`，固定提交见 `data/sources/data_sources.json`（游戏图像 © Microsoft）
- 科技/文明加成/团队加成数值效果（`data/game/effects.json`，`scripts/effects_build.py`）：全部取自 DE 原版游戏数据文件 `empires2_x2_p1.dat`（DE Update 188329），来自 [SiegeEngineers/auto-mods](https://github.com/SiegeEngineers/auto-mods)，固定提交与 sha256 统一见 `data/sources/data_sources.json`，构建时下载并校验 sha256 与补丁标记（`npm run dat:check`），用 [genieutils-py](https://github.com/SiegeEngineers/genieutils-py)（LGPL-3.0）解析。**.dat © Microsoft Corporation，本仓库与站点均不包含、不再分发该文件**，只发布由它派生的数值。基础数值仍取自 aoe2techtree，并与 `.dat` 对账（`npm run stats:check`）。参考对账：[linhongcun/lhc-aoe2](https://github.com/linhongcun/lhc-aoe2)。差异见 [`docs/reports/EFFECTS-AUDIT.md`](docs/reports/EFFECTS-AUDIT.md)
- 文明数据：[SiegeEngineers/aoe2techtree](https://github.com/SiegeEngineers/aoe2techtree)
- 单位/科技数据与图标（`public/img/units/`、`public/img/techs/`）：高清版取自 [denniske/aoe2companion](https://github.com/denniske/aoe2companion) 的 256px DE 图标（缩放为 128px WebP，`scripts/icons_hires.py`），未覆盖的少数图标回退到 aoe2techtree 48px 原图（游戏图像 © Microsoft）
- 属性/资源图标（`public/img/stats/`，40px WebP）：来自 [Age of Empires Fandom Wiki](https://ageofempires.fandom.com/)（如 Hpicon_aoe2de.png、Attack_cur.png、Armoricon_aoe2de.png、AoE2DE_icon_*.png、Aoe2de_food.png 等；Wiki 内容 CC BY-SA，游戏图像 © Microsoft）
- 文明图标（`public/img/civs/`）：取自 [denniske/aoe2companion](https://github.com/denniske/aoe2companion)（`assets/civilizations/de/`），缩放为 96px WebP。原始素材 © Microsoft Corporation。
- 文明背景插画（`src/shared/assets/civ-backgrounds/`，由文明详情与单位 PK 共用）：按 [AoE2 Companion 固定提交 `d9e9ef6` 的文明映射](https://github.com/denniske/aoe2companion/blob/d9e9ef68c761b3bd5304f704629662d41bee2d96/src/helper/civs.ts) 选择 `assets/history/civs/` 与 `civs2/` 中的对应素材，覆盖当前 56 文明（54 份不同原图，沿用上游共图关系）。`data/reference/civs/backgrounds.source.json` 保留原图/输出指纹和尺寸；运行 `python3 scripts/import_backgrounds.py [--check]` 可导入或核验。使用 Pillow 12.3.0 / libwebp 1.6.0 无损转换 WebP，不缩放，保留透明度；原始游戏美术 © Microsoft，依 Microsoft Game Content Usage Rules 使用，不在本项目 MIT 许可范围。素材由 Vite 本地打包，每次只请求当前文明插画，无运行时 GitHub/CDN 依赖。
- 地图目录与预览（`data/game/mapCatalog.json`、`public/img/maps/`）：中英名称和地图说明来自 [AoE2 Companion 简中](https://data.aoe2companion.com/api/maps?language=zh-hans)及[英文接口](https://data.aoe2companion.com/api/maps?language=en)的 2026-10-25 归档快照（`data/sources/map_catalog_source/`，以解析后的 normalized JSON 保存并校验 SHA256）；图像取自 [denniske/aoe2companion 固定提交 `155d645`](https://github.com/denniske/aoe2companion/tree/155d64511a22570ff49b47edb73355464063e428/app/assets/maps)（2023-05-19）。`scripts/map_previews.py` 逐张校验原图 SHA256 和已核实尺寸，保持原比例生成本地 WebP；`scripts/map_catalog_build.py` 联合双语来源、预览清单和 `data/sources/map_catalog_meta.json` 的本站分类及提示生成目录。仅收录两种来源都可核实的 83 张具名标准随机地图，排除模式选项，不声称覆盖当前全部地图或实时天梯池；常见优先是编辑排序。大部分原图为 420×420，阿塔卡马为 423×420，不裁剪地形。原始游戏美术和游戏内地图说明 © Microsoft Corporation，依 Microsoft Game Content Usage Rules 使用，不属于本项目 MIT 许可。图片与目录随站点发布，无运行时 CDN/API 请求。
- 本站不使用 AI 生成或重绘的配图。

Age of Empires II © Microsoft Corporation. 本项目依据 Microsoft 的 [Game Content Usage Rules](https://www.xbox.com/en-us/developers/rules) 使用游戏素材，为非商业粉丝项目，未获 Microsoft 认可或赞助。

## 项目约定 / Conventions

- 界面图标只用 [Lucide](https://lucide.dev)（`<Icon name="..." />`，本地打包），禁止 emoji / Unicode 符号作图标；游戏美术图标不受此限。
- 数值必须可溯源：效果来自 `.dat`，手工规则仅在 `.dat` 确实缺失时保留并在审计中列出。
- 详见 [CONTRIBUTING.md](CONTRIBUTING.md)；AI 编码代理请先读 [AGENTS.md](AGENTS.md)。
- 编码代理维护纪律：[docs/MAINTENANCE.md](docs/MAINTENANCE.md)（适用于各类编码代理；一次一 issue、门禁与跳过条件）。

## 第三方组件 / Third-party

- 字体 Inter：SIL Open Font License 1.1，随站点打包，许可文本见 [src/shared/fonts/OFL.txt](src/shared/fonts/OFL.txt)
- 图标 Lucide（通过 lucide-react）：ISC License

## 许可证 / License

本项目代码以 [MIT 许可证](LICENSE) 发布。MIT 只覆盖本项目自己的代码；游戏数据、名称、图标和图像归各自权利人所有（Microsoft / Age of Empires II: Definitive Edition；第三方来源见上文「数据与素材来源」，例如文明图标取自 aoe2companion），不在 MIT 许可范围内。
