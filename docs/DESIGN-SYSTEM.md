# 设计系统与扩展规范

本文是站内 UI 的唯一设计规范入口，说明页面该长什么样、用哪个组件、哪些做法不要用。令牌的具体数值以 [tokens.css](../src/shared/styles/tokens.css) 为准；产品需求、逐页完成态图和验收证据留在原 Issue。

- 做新页面：先读第 1、6、7 节，再按第 10 节逐条核对。
- 改样式：先查第 2–5 节的令牌与组件，再看第 9 节有没有已登记的差异。
- 规则与线上不一致时，新代码按本文写；存量页面按第 9 节对应的 Issue 整改，不顺手改。

## 1. 设计方向与双主题

站点是给玩家查资料、算方案用的。页面应当安静、清楚、好扫读，让数字和游戏图标成为主角。

- **宽松留白。** 先用留白和标题分组，再考虑加边框。一屏讲清一件事，不把所有读数同时摊开。
- **一页一个重点。** 每页只有一个最显眼的结果或操作，其余内容退后。
- **同类同形。** 作用相同的控件在各页长得一样，玩家学一次就够。
- **颜色有含义。** 青色表示操作和当前位置，红、绿、黄只表示坏、好、提醒，不拿来装饰或分类。
- **不做工程报表。** 不放常驻的空框、盒内滚动和重复读数；内部字段名、耗时等调试信息不给玩家看。

双主题：

- 浅色为暖灰白画布（`#f6f5f1`）、纯白卡片、深海石板蓝（`#0f172a`）、翡翠青（`#0c6e67`）和暖琥珀金（`#fde68a`）；深色为同源深石板蓝（`#0b1120`）。两者层级相同，不是两套页面结构。
- 主题偏好存 `localStorage` 的 `aoe2-theme`（默认 `light` / `dark` 两态直切，兼容历史 `'system'` 值），由 `src/app/theme` 解析，不写入 URL。
- 背景层级固定为 `bg → surface → surface-2 / control / tag`；边框用 `border / line`，文字用 `text / text-2 / muted`，不为局部页面另造灰阶。
- 首页焦点卡用独立的 `--color-bento-*` 令牌；`--color-home-hero-*`、`--color-hero-surface`、`--color-hero-scrim-*` 保留给深幕和详情头图。脚本只能检查静态对比度，图片上的文字仍需看实际画面。

## 2. 颜色

1. 先选语义：正文、说明、链接、增益、减益、提醒、选中、当前路线、Bento 焦点卡、科技树身份、时间轴或资源色。
2. 再选承载面：`bg`、`surface`、`surface-2`、`control`、`tag` 或对应 soft 底。
3. 翡翠青分双轨：轨 A `--color-accent` 可用于文字、关键数字、激活态和主按钮填充；轨 B `--color-accent-border` / `--color-accent-graphic` 只用于装饰描边、菱形、进度和图标，不写小字正文。
4. `--c-*` 是兼容层，新代码必须直接消费 `--color-*`。既有键名会继续保留，未迁移页面不得因换值失去语义。
5. 状态软底使用 `bad-soft/good-soft/warn-soft/link-soft` 与对应状态文字；半透明 `accent-soft` 应按父底色理解，不再手工混色。
6. 红色（`bad`）只用于错误、减弱、负数和删除；绿色（`good`）只用于增强、正数和通过；黄色（`warn`）只用于提醒。无好坏指向的规模增减用中性色、显式符号和前后值表示。正常花费、方位、分类等中性信息用中性色或同一色系的深浅。文明目录的定位标签沿用 [#2086](https://github.com/linhongcun/aoe2-analyzer/issues/2086) 定下的配色，是唯一例外。
7. 颜色不能是唯一的区分方式，旁边要有文字、图标或形状。
8. 客观物理分布占比（非好坏语义）使用 `--color-distribution-1` / `-2` / `-3` 三阶同系图形色（浅色由深到浅、深色由亮到暗），并配套实底、135° 斜纹、圆点三种纹理与段间 2px `surface` 实色分隔；两分类取第 1、3 阶，三分类取第 1、2、3 阶，单段量表未填部分用 `control` 槽底。分布色不作小字正文、不在段上压字；`0.0%` 零值不占条宽，但在条外图例按原序保留 `0.0%` 与 `x/N`。

## 3. 字体、字号与图标

- 字体全部本地无衬线：`--font-sans` 与 `--font-num` 用本地 Inter/系统中文无衬线栈，`--font-serif` 作为兼容别名指向 `var(--font-sans)`；禁止新增外部字体或图标 CDN。
- 全站所有界面（含开局甘特图与图表刻度）文字计算字号不得低于 12px；`--fs-xs` 就是 12px 下限，全仓 `src/` 源码已清零 `<12px` 规则。数字与「数字+单位」继续用 `.num` / `.nw` 防折行。
- 全站统一现代无衬线层次（标题通过字重、字号与紧凑字距区分层级），正文、表单和 dense 工具界面保持高可读性。
- 图标只用 `Icon.tsx` 登记的 Lucide 或 `public/img` 游戏美术；零 emoji/Unicode 装饰符号。菱形微标用 `.ds-diamond` 的纯 CSS 几何并 `aria-hidden`。

| 用途 | 令牌 / 桌面 | 手机（≤720px） | 字重 |
| --- | --- | --- | --- |
| 目录页、工具页页名 | `--fs-page-h1` 40px | `--fs-page-h1-sm` 30px（五类实体目录现为 32px，文明加成目录为 30px） | 800 |
| 文明、单位、建筑、科技、地图详情页名 | `--fs-page-h1` 40px | `--fs-page-h1-sm` 30px | 800 |
| 单条加成整句页名 | 28px | 22px | 700 |
| 详情正文一级章节及顶层侧栏主卡 | `--fs-detail-h2` 20px | `--fs-detail-h2-sm` 18px | 700 |
| 单条加成一级主卡、详情页尾分享轻卡 | `--fs-h3` 18px | 18px | 700 |
| 详情二级分组 / 地图工作台紧凑卡与文明独特组头 | 16px / `--fs-body` 15px | 16px / 15px | 700 |
| 卡内或图内微标题 | 14px 或 `--fs-sm` 13px | 同桌面 | 700 |
| 详情英文原名与英文加成 | 16px | 14px | 500 |
| 工具页卡片标题 | `--fs-h3` 18px（持续生产现为 20px） | 18px | 700 |
| 正文 | `--fs-body` 15px | 15px | 400 |
| 说明、表单、按钮 | `--fs-sm` 13px（桌面与手机表单主值统一） | 13px | 400–600 |
| 标签、注释、刻度 | `--fs-xs` 12px | 12px | 400–600 |

- 详情页同级标题在页内和跨页使用同一字阶。实体页名行高 1.15，整句 1.36，一级章节 1.30，二级分组 1.35，微标题及英文 1.4。长名称和加成句可自然换行，数字、正负号、斜杠和百分号成组。保留英文原名、形态说明和必要的中文辅助眉题。

- 页名是全页最大的文字；核心结果数字可以更大，每页最多一处。同一页内同级标题只用一档字号。
- 首页标题单独使用 56px / 38px。
- 页名上方不加英文眉题；百科目录页名旁的英文名、详情页的英文原名保留。
- 同一组并列项要么都有图标，要么都没有。缺图标时不留空位。
- 同一张属性表内游戏图标与 Lucide 线性图标共用等宽槽位（表格 24px 槽内 18px 居中，紧凑格 14px），保证每行文字起点一致。

## 4. 圆角、间距、层级与动效

| 圆角令牌                                  | 用在哪里                                     |
| ----------------------------------------- | -------------------------------------------- |
| `--radius-pill` 999px                     | 筛选项、模式切换、标签、独立按钮、目录搜索框 |
| `--radius-xl` 24px / `--radius-card` 20px | 页面级主卡、焦点卡、筛选卡                   |
| `--radius-lg` 18px                        | 普通内容卡、列表卡                           |
| `--radius-md` 12px                        | 卡内小格、提示条、表格外框                   |
| `--radius-sm` 8px                         | 输入框、下拉框、步进器等表单控件             |

- 间距只用 `--space-*`（4 的倍数）。同一组并列卡片的间距、底色和圆角必须相同，相邻卡片不能贴在一起。
- 带底色或边框的盒子最多三层：页面卡片 → 分组 → 小格。再往下用标题、留白或分隔线，不继续套框。
- 白卡是默认承载面，`surface-2` 灰底只用于卡内分组；同级卡片不混用灰白。
- 阴影：普通卡 `--shadow-1`，悬停 `--shadow-2`，弹层 `--shadow-3`。深色主题下前两档自动变成描边。
- 内容宽度 `--content-max: 1200px`，首页 `--home-max` 与它相同。响应式只用三档：平板 `≤900px`、移动 `≤720px`、窄屏 `≤480px`；首页和 360 / 390 的精细守卫按原契约保留。组件宽度变化大时用 `@container`。
- 悬停、展开等反馈用 150ms 左右的短过渡。沙盘里新增的村民、建筑和兵种用 `sbx-grow-*` 约 520ms 的生长动画。新增动画都要在 `prefers-reduced-motion` 下关闭。

## 5. 共享组件目录

优先复用而不是新建平行组件：

- 资料页：`ListHead`、`DetailHero` / `DetailShell`、`DetailChapterNav`、`DetailSection`、`DetailSource`、`CopyPageLink`、`StatTiles`。
- 工具页：`ToolShell`、`ToolPageHeader`、`ToolGrid`、`ToolFooter`、`CalcDock`、`SearchInput`、`CivPicker`、`UnitPicker`、`UnitOptionPicker`、`AgePicker`。
  - **文明单选统一约定**：凡从文明名单单选一个文明的控件，必须复用 `src/shared/ui/CivPicker.tsx`，禁止新增文明 `<select>`；宿主布局必须采用 `<label htmlFor={id}>` 兄弟结构，严禁使用 `<label>` 包裹 `<CivPicker>`（避免弹层内非交互区点击被转发给触发器导致误关闭）；位于页面右侧列的实例须在 `@media (min-width: 901px)` 为 `.cp-panel` 设置 `left: auto; right: 0;` 防右溢；特殊空值走 `none`、无效旧值走 `emptyText` + `invalid`、瞬态跳转走 `value=""` + `restoreFocusOnSelect={false}`。
  - **时代单选统一约定**：凡从游戏时代（黑暗/封建/城堡/帝王及可选全量首项）单选一个时代的控件，必须复用 `src/shared/ui/AgePicker.tsx`，禁止新增原生时代 `<select>` 或手写平铺时代按钮组；表单配置与紧凑筛选用 `variant="popover"`（采用 `<label htmlFor={id}>` 兄弟结构，严禁 `<label>` 包裹组件，紧凑横排传 `widthMode="auto"`）；原有一键切换（目录图标栏、工作台、对比、攻城、数据看板）用 `variant="inline"`（`inlineStyle="chips" | "segmented" | "grid"`，统一 `radiogroup`/`radio`/`radioKeyboard`）；空选项（「全部」「全部时代」「不限」「全时代最高」）与无效旧值（「无效时代：…」）严禁借用具体时代图标；单代只读说明维持静态文本，不渲染单选项控件。
- 分享/图形：`ShareImage`、`Radar`。Canvas 必须读取计算后的 CSS 令牌并随主题重绘，不得硬编码颜色。
- 新增视觉原语：`.ds-section-head`、`.ds-kicker`、`.ds-diamond`、`.btn-primary`、`.btn-secondary`。共享基础原语与统一全局 `:focus-visible` / `.num` / `.nw` / `.sr-only` / 卡片面板（`.ds-panel` / `.ds-card` / `.ds-subcard` / `.ds-surface`）/ 布局（`.ds-row*` / `.ds-wrap*` / `.ds-stack*` / `.ds-grid*`）/ 软状态色（`.ds-pill` / `.ds-tone-*`）集中定义于 `src/shared/styles/primitives.css`；`.btn-primary` / `.btn-secondary` 的胶囊圆角、44px 最小触控与五态集中定义于 `src/shared/styles/base.css`；四类详情页通栏分享卡与独立分享按钮集中定义于 `src/shared/styles/share.css`；四类选择器（`CivPicker` / `UnitPicker` / `UnitOptionPicker` / `AgePicker`）共享 `src/shared/styles/picker-base.css`；Props、ARIA、`data-*` 测试钩子和键盘顺序没有产品授权不得改变。
- 计算与经济工具页沿用紧凑页头、双层配置卡、结论卡的结构；字段报错走条件 `aria-describedby`，页级汇总保持唯一 `role="alert"`。
- 时间轴色带用 `--color-timeline-*` 与 `--color-on-resource-light/dark`；移动端（`≤720px`）保持 `--lab: 64px`、行高 `28px`、条高 `22px`、字号 `12px`。

## 6. 控件与状态

### 选中

选中样式按作用选，不按页面选：

| 作用                                       | 样式                                                                  | 例子                                   |
| ------------------------------------------ | --------------------------------------------------------------------- | -------------------------------------- |
| 筛选栏单选与多选、模式切换、章节导航       | `--color-selected` 实心胶囊，文字用 `--color-on-selected`；多选加 `Icon check` | 单位目录「归属」「时代」、文明筛选栏   |
| 只改变显示方式                             | 灰槽里浮起白底，青色文字和细边                                        | 目录排序、网格 / 紧凑                  |
| 可选卡片（含多选卡片）、数量快捷档、已选摘要、已生效折叠钮、非默认下拉提示 | `--color-accent-soft` 底加 `--color-accent-border` 边                 | 沙盘地图卡、施工人数、`.ec-chip` 摘要  |

表单、抽屉与列表里的方形多选沿用 `.ds-check`（文明目录现有抽屉 `.civ-option input[type=checkbox]` 保持现状），独立布尔开关保留拨动开关形态。选中项在浅色和深色下都要按相邻承载底色保证一眼可辨（深色次级卡片 `surface-2` 上实心选中胶囊补 `--color-text-2` 实边），不能只多一道底边线。读屏状态（`aria-pressed`、`aria-checked`、`aria-current`）与外观同步。

- **吸顶章节导航**：五类详情页（文明、单位、建筑、科技及 4 张建模地图）统一在 `src/shared/ui/detailChapterNav.css` 与 `DetailChapterNav` / `DetailChapterCivBar` 上采用不透明 `--color-bg` 画布 + 底部 `1px solid var(--color-line)` 分隔线（吸顶总高 `57px`，上距 `16px` / 下距 `20px`），当前项为 `44px` 高 `--color-selected` / `--color-on-selected` 实心胶囊、字重 `750`（未选 `600`）并同步唯一 `aria-current="location"`。严禁将整栏或选中胶囊底面放在 `--color-surface`（深色 3.11:1）、`--color-surface-2`（深色 2.77:1，不达标）、`--color-control`（深色 2.42:1）或半透明底槽上；轨道仅在横向溢出超过 `2px` 时于有内容一侧施加 `38px` `mask-image` 渐隐（绝不施加在整栏、底线、选择器或菜单上）。未选项 `:focus-visible` 用 `2px solid var(--color-focus)` 外环（`outline-offset: 2px`），当前项用 `2px solid var(--color-on-selected)` 内环（`outline-offset: -4px`）；轨道为外焦环留 `4px` 净空。

### 按钮

- 主按钮 `.btn-primary`：一个区域最多一个，用于最想让玩家做的事。
- 次按钮 `.btn-secondary`：重置、返回等辅助操作。
- 独立主/次按钮统一采用胶囊形（`--radius-pill`）、最小高宽 44px 与五态（默认/悬停/按下/聚焦/禁用）；窄屏固定底栏「看结果」出现时动态将「复制方案链接」降为次强调，但两枚按钮圆角保持胶囊。
- 以下 6 类非独立按钮豁免胶囊轮廓（仍保留焦点与热区）：① 播放条/时间轴传输控件（PK `.br-controls`、沙盘 `.sbx-mini-player` / `.sbx-clock-go`）；② 步进器（`±`）；③ 分段切换/单选组/页签与选择项；④ 输入框、表格行内紧凑操作与快捷档位（如「试算」、订单/沙盘上下移）；⑤ 纯图标按钮（关闭、清空、互换、文明页头图标快捷复制）；⑥ 无底无边纯文字跳转（如 `.simw-sum-jump`、`.ud-live-sum-jump`、页尾相关链接）。
- 删除等破坏性操作才用红色。图标与文字之间留 `--space-1` 以上间距。

### 输入框与选择器

- 工具页共享表单样式集中定义于 `src/shared/styles/forms.css`（并在 `src/shared/styles/picker-base.css` 与 `src/shared/ui/AgePicker.css` 收口弹层选择器基础表面与禁用态；通用按钮默认与主次胶囊仍归 `base.css`）。
- 桌面与手机统一：最小高 44px（复合步进器保留防误触物理分区几何）、圆角 `--radius-sm`（8px）、主值字号 `--fs-sm`（13px，数字可用字重 600 与等宽 tabular-nums，次行来源信息可保留 12px）。
- 状态优先级固定为：**禁用 / 只读 → 可编辑但无效 → 可编辑且展开 / 按下 / 悬停 → 常态**，键盘焦点环独立叠加（禁止悬停或 `:focus-within` 盖回无效红框）：
  - **可编辑常态**：`background-color: var(--color-surface)`、边框 `1px solid var(--color-control-border)`；
  - **悬停 / 按下 / 展开**：仅有效可编辑项切换边框为 `var(--color-accent)`，保留底色、尺寸与原生下拉箭头；
  - **禁用 / 只读态**：`background-color: var(--color-surface-2)`、`color: var(--color-muted)`、边框 `1px solid var(--color-border)`、`opacity: 1`、`cursor: not-allowed`（覆盖 `:disabled` 含祖先 `fieldset:disabled`、`[aria-disabled="true"]` 与 `[readonly]`；只读链接回退框保持 `--font-mono` 可聚焦/全选/复制）；
  - **无效态（`aria-invalid="true"`）**：`background-color: var(--color-bad-soft)`、`border-color: var(--color-bad)`、正文 `var(--color-text)`，紧跟字段放 `Icon name="triangle-alert"` 与红字改法，仅在出错时向 `aria-describedby` 条件追加错误 ID；
  - **键盘焦点（`:focus-visible`）**：`2px solid var(--color-focus)` 外环（常规 `outline-offset: 2px`，复合框经 `:has(> :focus-visible)` 在外壳画环避免裁切，无效时内红边与外青环并存）。
- 同一张卡里可编辑控件的底色、圆角和字号必须一致，不同底色只表示不可编辑；并排字段标签在同一基线，控件等高撑满列。
- 未选择时文字靠左，与相邻下拉对齐，不留空白图标位，也不借用某个时代或文明的图标。

### 折叠、表格与榜单

- 新增折叠项用 `.ds-disclosure`。箭头紧跟标题，或与内容右边缘对齐，不能停在页面中间。
- 工具页页尾（`ToolFooter`）的 `.ds-disclosure` 须通栏撑满内容宽（无侧内距、下边 1px `border`、展开标题转 `--color-accent`、悬停 `--color-control` 底、箭头盒 20px 推至右缘，整行皆可点击）；移除 `.tool-foot-notes` 容器级 `max-width: 80ch`，仅下沉至 `.tool-foot-notes :is(p, ul, ol)` 保持桌面舒适阅读行宽；禁止裸 `.tool-foot summary { display: flex }`。
- 数字列右对齐，用 `.num`。榜单里的名次、名称、横条、分数各占固定列，横条起点上下对齐。
- 宽表在手机上改成卡片或只在表格内部横滚，页面本身不横滚。

### 空、加载与错误

- 空结果说明原因，并给一个能恢复的操作。
- 加载用骨架屏占位，避免内容跳动；失败时提供重试。
- 未知、不支持、估算与正常结果用不同文案，不用同一个成功样式。

## 7. 页面模板

| 页面     | 从上到下                                                                 | 参考页         |
| -------- | ------------------------------------------------------------------------ | -------------- |
| 百科目录 | 面包屑 → 页名与一句说明 → 白色筛选卡 → 结果数与视图切换 → 列表，右侧速览 | `#/units`      |
| 百科详情 | 面包屑 → 身份卡 → 吸顶章节导航 → 正文与右侧工具栏 → 更新日志 → 通栏分享卡 → 来源 / 页脚 | `#/unit/569`   |
| 工具     | 面包屑 → 页名、说明与复制 / 重置 → 左侧配置、右侧结果 → 说明 → 相关工具  | `#/eco-payoff` |

- 文明、单位、建筑、科技四类详情页统一在正文通栏末尾放白色轻卡 `.detail-share-card`（`分享{对象名}资料` + 一主一次胶囊按钮「生成分享图」「复制页面链接」，保留各自诚实上下文说明）；建筑在 `sim` / `garrison` 工作区形态下同样置于对应工作区后。文明保留页头 44×44 纯图标快捷复制；科技移除页头重复文字复制按钮，无效参数清理提示迁入分享卡。地图详情维持页顶唯一胶囊「复制地图资料」。
- 吸顶章节导航窄屏分两类模式：带右侧常驻 `CivPicker` 的页面（单位、建筑）在 `≤900px` 统一采用「左侧 `章节 · 当前节` 触发按钮展开 2 列菜单 + 右侧隐藏外部「文明」字样的直达选择器」单行吸顶（`57px`），收起时触发器独占 `aria-current="location"`、展开时同帧移至面板当前项，支持 Esc 回焦、失焦/外点关闭及与右侧选择器互斥；不带 `CivPicker` 的页面（文明、科技、4 张建模地图）各宽度保持单行横排，溢出时启用 `38px` 边缘渐隐并自动水平滚入当前项（建模地图 `≤720px` 使用「地形/资源/开局/口径」短标签一屏直达）。

- 工具页手机端先放配置，用底部操作条「看结果」跳转；攻城和驻军回血先放结果，是既定例外。
- 多步配置的序号统一写 `1 / 2 / 3`，用 `.ds-step-badge`。
- 相关工具放在页尾，靠左，说明会不会带入当前条件。
- 全部工具页页尾统一采用「画布底色 + 顶边细线 + 先说明（折叠/边界/算法依据）后『相关工具』」结构（`aria-label="相关工具"`），禁止白卡包裹、居中描边方块或双组重复入口；括号条件后缀与链接同属一个热区与可访问名称，相邻独立长提示用 `aria-describedby` 只关联所解释的链接；无法完整带入时以 `--color-warn` 说明原因并原位提供默认条件退路；外链依据配 `external-link` 图标与 `target="_blank" rel="noreferrer"`。
- 页脚全站共用；文明详情使用可折叠的专属页脚，是既定例外。

## 8. 检查门禁与产品边界

- `scripts/contrast.py` 从 `tokens.css` 单源解析浅/深主题，覆盖全部已登记的语义色对（含输入框提示、Bento 焦点卡、时间轴资源条与误差带），组数以脚本输出为准。它随常规 static CI 运行；新增令牌或新背景组合时先补矩阵，不靠事后截图发现。
- `scripts/check-colors.mjs` 只允许 `tokens.css` 出现原始颜色值；源码注释不要写会被识别为颜色的 `#2084` / `#1776`，统一写 `issue 2084` / `issue 1776`。
- 焦点色统一 `--color-focus`。不要为追求一致而移平已有 `outline-offset`，也不要把全局链接强行加 `box-shadow` 外晕。程序聚焦的静态标题（`[tabindex="-1"]`）在直达或刷新时不主动接焦，站内跳转时保留程序聚焦，鼠标到达不画框，键盘到达用 2px 实线 `--color-focus`、外扩 4px、圆角 2px 的定位框，不加外晕，可操作控件继续沿用原焦点样式。
- 文明、单位、建筑与科技详情的身份区是居中的内容卡；单条加成详情的头图通栏，用 `:has()` 与主容器解耦，禁止 `100vw` 负外边距。内部内容按 `--page-gutter` 与 `--content-max` 单源居中。
- 首页焦点卡消费 `--color-bento-*` 令牌，兼容深幕令牌 `--color-home-hero-*` 与详情/目录共用的 `--color-hero-scrim-*` 互不覆写。
- 单位、建筑与科技详情不使用装饰氛围图、生成式插图、来源不明图或替身图；纯内容卡高度由内容决定。文明与文明加成的可追溯原画保留来源、署名与失败回退，加载失败不得塌陷、破图或产生页面错误。本站不使用 AI 生成或重绘的配图。
- 1v1/组队/商路等已退役入口不得借设计稿或旧截图回流；页面登记、导航和首页结构以 `pageRegistry` 与当前主干为准。

## 9. 已登记的差异

以下是 2026-12-24 走查 v0.270.44 时，线上与本文不一致的地方。整改以各 Issue 评审后的结论为准；结论与本文不同时，同步修订本文，上线后删掉对应行。

| 差异                             | Issue                                                            |
| -------------------------------- | ---------------------------------------------------------------- |
| 文明加成目录筛选区、目录页头图标 | [#2566](https://github.com/linhongcun/aoe2-analyzer/issues/2566) |

## 10. 新页面 / 新功能接入 8 步核对清单

1. 颜色零硬编码，全部走语义令牌。
2. 判断轨 A/轨 B、软底与状态色，必要时补 `contrast.py` 矩阵。
3. 字号 ≥12px，数字/单位使用 `.num` / `.nw`。
4. 优先复用共享原语；凡文明单选入口必须复用 `CivPicker`（禁止新增文明 `<select>`，采用 `<label htmlFor={id}>` 兄弟结构、右栏 `≥901px` 为 `.cp-panel` 设 `left: auto; right: 0;`、特殊空值用 `none`、无效旧值用 `emptyText` + `invalid`、瞬态跳转用 `value=""` + `restoreFocusOnSelect={false}`）；凡游戏时代单选入口必须复用 `AgePicker`（禁止新增时代 `<select>` 或手写平铺按钮组，按场景选用 `popover` / `inline`，`popover` 须用 `<label htmlFor={id}>` 兄弟结构，空选项与无效旧值严禁借用时代图标；相关选项生成、操作助手与交互回归见 `tests/unit/searchNavRoutesAndRecovery.test.ts`、`tests/e2e/fixtures.ts` 及各对应 journey 用例，不构成 AST 全仓防回流守卫）；可点目标保持 44×44 或已有透明热区协议。
5. 默认、悬停、激活、禁用、焦点五态齐全，焦点可见且不破坏回焦。
6. 选中、按钮、输入框、折叠按第 6 节，页面顺序按第 7 节；1280 与 390 宽、浅/深主题均无横向溢出。
7. 无外部字体/图标 CDN、无 emoji/Unicode 图标、无破图。
8. 跑 lint、typecheck、layers、contrast、build 与按风险的单测/E2E。

## 11. 维护

- 新页面与改版不另造色板、字体、焦点样式或平行组件；需要扩展时，先改令牌或共享原语并补检查，再更新本文。
- 新增可视化分布等图形令牌时，必须在 `tokens.css` 双主题同步登记，在 `scripts/contrast.py` 补齐其对槽底与分隔面的 ≥3:1 UI 对比矩阵，并更新 `tests/py/test_maps_and_tools_scripts.py` 组数与缺阶/近槽色失败断言。
- 全站文字不小于 12px，没有豁免项。
- `public/favicon.svg` 未随 issue 1776 改色；调整品牌图标需单独授权，并同步快照测试。
