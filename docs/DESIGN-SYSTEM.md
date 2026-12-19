# 设计系统与扩展规范

本文是 issue 2084（UX Pilot Direction 2）后站内 UI 的唯一设计系统入口，面向后续重构与新功能开发。产品需求、逐页完成态图和验收证据仍以原 Issue 为准；本文只沉淀可复用的工程规则。

## 1. 设计基因与双主题架构

- 浅色为暖灰白画布（`#f6f5f1`）+ 纯白浮卡（`#ffffff`）+ 深海石板蓝（`#0f172a`）/ 翡翠青（`#0c6e67`）/ 暖琥珀金（`#fde68a`），深色为同源深石板蓝（`#0b1120`）；两者是同一语义层级，不是两套页面结构。
- 主题偏好存 `localStorage` 的 `aoe2-theme`（默认两态直切 `light` / `dark`，兼容历史 `'system'` 存储值），由 `src/app/theme` 解析，绝不写入 URL。
- 背景层级固定为 `bg → surface → surface-2/control/tag`；边框用 `border/line`，文字用 `text/text-2/muted`，不要为局部页面另造灰阶。
- 首页核心焦点卡消费独立 `--color-bento-*`（18 项深蓝/翡翠青/暖金）令牌，兼容深幕语义令牌 `--color-home-hero-*` 与详情/目录共享的 `--color-hero-surface` / `--color-hero-scrim-*` 全部保留并对齐石板蓝色系；脚本检查只能给静态下限，图片上文字仍需实显复核。

## 2. 语义令牌选用决策树

1. 先选语义：正文、说明、链接、增益、减益、提醒、选中、当前路线、Bento 焦点卡、科技树身份、时间轴或资源色。
2. 再选承载面：`bg`、`surface`、`surface-2`、`control`、`tag` 或对应 soft 底。
3. 翡翠青分双轨：轨 A `--color-accent` 可用于文字、关键数字、激活态和主按钮填充；轨 B `--color-accent-border` / `--color-accent-graphic` 只用于装饰描边、菱形、进度和图标，不写小字正文。
4. `--c-*` 是兼容层，新代码必须直接消费 `--color-*`。既有键名会继续保留，未迁移页面不得因换值失去语义。
5. 状态软底使用 `bad-soft/good-soft/warn-soft/link-soft` 与对应状态文字；半透明 `accent-soft` 应按父底色理解，不再手工混色。

## 3. 字阶、字体与图标红线

- 字体全部本地无衬线：`--font-sans` 与 `--font-num` 用本地 Inter/系统中文无衬线栈，`--font-serif` 作为兼容别名指向 `var(--font-sans)`；禁止新增外部字体或图标 CDN。
- 全站所有界面（含开局甘特图与图表刻度）文字计算字号不得低于 12px；`--fs-xs` 就是 12px 下限，全仓 `src/` 源码已清零 `<12px` 规则。数字与「数字+单位」继续用 `.num` / `.nw` 防折行。
- 全站统一现代无衬线层次（标题通过字重、字号与紧凑字距区分层级），正文、表单和 dense 工具界面保持高可读性。
- 图标只用 `Icon.tsx` 登记的 Lucide 或 `public/img` 游戏美术；零 emoji/Unicode 装饰符号。菱形微标用 `.ds-diamond` 的纯 CSS 几何并 `aria-hidden`。

## 4. 共享原语与壳组件目录

优先复用而不是新建平行组件：

- 资料页：`ListHead`、`DetailHero` / `DetailShell`、`DetailChapterNav`、`DetailSection`、`DetailSource`、`CopyPageLink`、`StatTiles`。
- 工具页：`ToolShell`、`ToolPageHeader`、`ToolGrid`、`ToolFooter`、`CalcDock`、`SearchInput`、`CivPicker`、`UnitPicker`、`UnitOptionPicker`、`AgePicker`。
  - **文明单选统一约定**：凡从文明名单单选一个文明的控件，必须复用 `src/shared/ui/CivPicker.tsx`，禁止新增文明 `<select>`；宿主布局必须采用 `<label htmlFor={id}>` 兄弟结构，严禁使用 `<label>` 包裹 `<CivPicker>`（避免弹层内非交互区点击被转发给触发器导致误关闭）；位于页面右侧列的实例须在 `@media (min-width: 901px)` 为 `.cp-panel` 设置 `left: auto; right: 0;` 防右溢；特殊空值走 `none`、无效旧值走 `emptyText` + `invalid`、瞬态跳转走 `value=""` + `restoreFocusOnSelect={false}`。
  - **时代单选统一约定**：凡从游戏时代（黑暗/封建/城堡/帝王及可选全量首项）单选一个时代的控件，必须复用 `src/shared/ui/AgePicker.tsx`，禁止新增原生时代 `<select>` 或手写平铺时代按钮组；表单配置与紧凑筛选用 `variant="popover"`（采用 `<label htmlFor={id}>` 兄弟结构，严禁 `<label>` 包裹组件，紧凑横排传 `widthMode="auto"`）；原有一键切换（目录图标栏、工作台、对比、攻城、数据看板）用 `variant="inline"`（`inlineStyle="chips" | "segmented" | "grid"`，统一 `radiogroup`/`radio`/`radioKeyboard`）；空选项（「全部」「全部时代」「不限」「全时代最高」）与无效旧值（「无效时代：…」）严禁借用具体时代图标；单代只读说明维持静态文本，不渲染单选项控件；全仓受 `tests/unit/agePicker1942.test.ts` 的 TypeScript AST 防回流守卫约束。
- 分享/图形：`ShareImage`、`Radar`。Canvas 必须读取计算后的 CSS 令牌并随主题重绘，不得硬编码颜色。
- 新增视觉原语：`.ds-section-head`、`.ds-kicker`、`.ds-diamond`、`.btn-primary`、`.btn-secondary`。共享基础原语与统一全局 `:focus-visible` / `.num` / `.nw` / `.sr-only` / 卡片面板（`.ds-panel` / `.ds-card` / `.ds-subcard` / `.ds-surface`）/ 布局（`.ds-row*` / `.ds-wrap*` / `.ds-stack*` / `.ds-grid*`）/ 软状态色（`.ds-pill` / `.ds-tone-*`）集中定义于 `src/shared/styles/primitives.css`，四类选择器（`CivPicker` / `UnitPicker` / `UnitOptionPicker` / `AgePicker`）共享 `src/shared/styles/picker-base.css`；全站响应式断点统一为 3 档标准宽度（平板 `≤900px` / 移动 `≤720px` / 窄屏 `≤480px`，首页及 360/390 窄屏精细守卫按原契约保留）。Props、ARIA、`data-*` 测试钩子和键盘顺序没有产品授权不得改变。
- 现代 Bento 圆角阶梯为 `--radius-sm/md/lg/xl = 8/12/18/24px`，`--radius-pill = 999px`；全站内页内容容器维持 `--content-max: 1200px`（保护单位详情 4 列属性网格），首页及首页顶栏独立消费 `--home-max: 1104px`。计算与经济工具页沿用紧凑工具页头 + 双层配置卡 + 结论卡四层范式；字段报错走条件 `aria-describedby`、页级汇总保持唯一 `role="alert"`；时间轴色带消费 `--color-timeline-*` 与 `--color-on-resource-light/dark`，移动端（`≤720px`）保持 `--lab: 64px` / 行高 `28px` / 条高 `22px` / `12px` 字号。

## 5. 对比度、颜色门禁与 1v1 防线

- `scripts/contrast.py` 从 `tokens.css` 单源解析浅/深主题，覆盖 298 组语义色对（含 10 组输入框提示、32 组 Bento 焦点卡矩阵、时间轴资源条与误差带）并随常规 static CI 运行；新增令牌或新背景组合时先补矩阵，不靠事后截图发现。
- `scripts/check-colors.mjs` 只允许 `tokens.css` 出现原始颜色值；源码注释不要写会被识别为颜色的 `#2084` / `#1776`，统一写 `issue 2084` / `issue 1776`。
- 焦点色统一 `--color-focus`。不要为追求一致而移平已有 `outline-offset`，也不要把全局链接强行加 `box-shadow` 外晕。
- 首页独立消费 `--home-max: 1104px`。文明与文明加成详情 Hero 继续采用 `:has()` 主容器解耦的全幅通栏几何，禁止 `100vw` 负外边距；单位、建筑与科技详情 Hero 采用居中纯内容卡几何。内部内容按 `--page-gutter` 与 `--content-max` 单源居中。
- 首页焦点卡消费 `--color-bento-*` 令牌，兼容深幕令牌 `--color-home-hero-*` 与详情/目录共用的 `--color-hero-scrim-*` 互不覆写；对比度矩阵保持 298 组全绿。
- 单位、建筑与科技详情不使用装饰氛围图、生成式插图、来源不明图或替身图；纯内容卡高度由内容决定。文明与文明加成的可追溯原画保留来源、署名与失败回退，加载失败不得塌陷、破图或产生页面错误。本站不使用 AI 生成或重绘的配图。
- 1v1/组队/商路等已退役入口不得借设计稿或旧截图回流；页面登记、导航和首页结构以 `pageRegistry` 与当前主干为准。

## 6. 新页面 / 新功能接入 8 步核对清单

1. 颜色零硬编码，全部走语义令牌。
2. 判断轨 A/轨 B、软底与状态色，必要时补 `contrast.py` 矩阵。
3. 字号 ≥12px，数字/单位使用 `.num` / `.nw`。
4. 优先复用共享原语；凡文明单选入口必须复用 `CivPicker`（禁止新增文明 `<select>`，采用 `<label htmlFor={id}>` 兄弟结构、右栏 `≥901px` 为 `.cp-panel` 设 `left: auto; right: 0;`、特殊空值用 `none`、无效旧值用 `emptyText` + `invalid`、瞬态跳转用 `value=""` + `restoreFocusOnSelect={false}`）；凡游戏时代单选入口必须复用 `AgePicker`（禁止新增时代 `<select>` 或手写平铺按钮组，按场景选用 `popover` / `inline`，`popover` 须用 `<label htmlFor={id}>` 兄弟结构，空选项与无效旧值严禁借用时代图标）；可点目标保持 44×44 或已有透明热区协议。
5. 默认、悬停、激活、禁用、焦点五态齐全，焦点可见且不破坏回焦。
6. 1280 与 390 宽、浅/深主题均无横向溢出。
7. 无外部字体/图标 CDN、无 emoji/Unicode 图标、无破图。
8. 跑 lint、typecheck、layers、contrast、build 与按风险的单测/E2E。

## 7. 系列消费契约与遗留登记

- 后续所有新页面与改版不得重复发明色板、字体、焦点或共享原语；如需扩展，先改令牌/原语并补门禁。
- 原留归 `#1781` 的 `layout.css` 窄屏甘特图 `.tl-bar` 10px 与 `.tl-lab` 11px 两处 `<12px` 源码规则已彻底清零并归档，全站不再存在 `<12px` 豁免项。
- `public/favicon.svg` 未随 issue 1776 改色；品牌 favicon 若调整需单独授权并同步精确快照测试。
