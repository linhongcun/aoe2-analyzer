# 历史补丁的人工核对输入

`data/sources/history_inputs/` 保存按官方主版本平衡栏目核实的结构化输入。运行 `python3 scripts/history_build.py` 生成 `data/game/patches/*.json`，并把收录情况排成 [`docs/reports/HISTORY-DATA.md`](reports/HISTORY-DATA.md)；不要直接改生成文件。

增加或纠正历史记录时：

1. 实际打开官方公告，区分公告日、正式发行日、PUP、正式定稿和同页追加热修；只引入已核实的版本与规则分支。`releaseDate` 保留官方发行日历日期，`announcedAt` 保留公告当地日期；`sourcePublishedAt` 保存官方 `article:published_time` 的完整带时区时间戳，`publishedAt` 必须为其换算的北京时间日期，不将来源发布时间冒充发行时刻。
2. 按官方顶层 bullet 编号保存原文与映射。普通、精锐、不同属性可以拆行；同一父项目的嵌套内容须完整保留。没有正式变化的项目写入 coverage 表并给出排除理由。
3. 每条中文摘要引用 `sourceBullet`、同一官方 URL、核对状态与证据类型；没有明确旧值时不补造前值。直接单位/科技用当前目录的稳定身份；已删除、被替换或复用 ID 的内容建独立历史档案。
4. 使用原文中的历史数值。当前目录只校验名称与身份，不能以当前 DE 数值替代历史旧值或新值。仅有来源说明而未持有历史 `.dat` 时，如实保留证据限制。
5. 在 `history_build.py` 登记已核对的项目数、原文清单摘要与日期。更新清单摘要须重新核实原文，不能为通过校验删除未映射项目。
6. 运行生成、`--check` 和相关 Python 测试，并交独立代理复核实际提交和来源。

本文不授权自动抓取其他站点或把全局变更按当前科技树推给所有文明。关联仅表示已核实的一部分，详情页须持续显示收录边界。

## 文明、单位与建筑更新日志时间线

详情页展示的轻量更新日志分片位于 `data/content/timelines/{civs,units,buildings}.json`，离线源快照存放于 `data/sources/entity_timelines/`，由 `scripts/entity_timelines_build.py` 生成与 `--check` 校验，统计记录在 `data/reports/entity-timelines-report.json`。
