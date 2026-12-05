import { TIMELINE_IMPACTS, type TimelineEntry, type TimelineGroup, type TimelineImpact } from '../data/entityTimelines';

type TimelineResource = 'food' | 'wood' | 'gold' | 'stone';

export type InlineAtom =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'num'; readonly value: string }
  | { readonly kind: 'resource'; readonly resource: TimelineResource; readonly value: string };

interface CompareSegment {
  readonly kind: 'compare';
  readonly prefix: string;
  readonly oldParts: readonly InlineAtom[];
  readonly connector: string | null;
  readonly newParts: readonly InlineAtom[];
  readonly isArrow: boolean;
}

type TimelineSegment = InlineAtom | CompareSegment;

export interface OrderedTimelineGroup {
  readonly release: number;
  readonly label: string;
  readonly entries: readonly TimelineEntry[];
}

export interface TimelineSplit {
  readonly visibleGroups: readonly OrderedTimelineGroup[];
  readonly hiddenGroups: readonly OrderedTimelineGroup[];
  readonly totalGroups: number;
  readonly totalEntries: number;
  readonly hiddenGroupCount: number;
  readonly hiddenEntryCount: number;
  readonly hasMore: boolean;
}

const PATCH_RE = /^\d{5,6}$/;
const DOTTED_RE = /^(\d+)\.(\d+)([a-z])?$/i;

/** 版本号排序分：DE 补丁号在点分版本之上，无版本号的 DLC 首发条排在最下。 */
export function versionSortScore(versions: readonly string[]): number {
  if (!versions.length) return -1;
  const score = (version: string) => {
    if (PATCH_RE.test(version)) return 100_000_000 + Number(version);
    const dotted = DOTTED_RE.exec(version);
    if (!dotted) return 0;
    const letter = dotted[3] ? dotted[3].toLowerCase().charCodeAt(0) - 96 : 0;
    return Number(dotted[1]) * 100_000 + Number(dotted[2]) * 100 + letter;
  };
  return Math.max(...versions.map(score));
}

/** 时代倒序（最新在上），组内按版本倒序；同分保持原相对顺序。 */
export function orderTimelineGroups(groups: readonly TimelineGroup[]): OrderedTimelineGroup[] {
  return groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => b.group.release - a.group.release || b.index - a.index)
    .map(({ group }) => ({
      release: group.release,
      label: group.label,
      entries: group.entries
        .map((entry, index) => ({ entry, index, score: versionSortScore(entry.versions) }))
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map(({ entry }) => entry),
    }));
}

/** 默认按整组展示：从最新时代起累加，至少满足组数与条数下限，绝不劈开单个时代。 */
export function splitDefaultTimelineGroups(ordered: readonly OrderedTimelineGroup[], minGroups = 2, minEntries = 3): TimelineSplit {
  let visibleCount = 0;
  let entryCount = 0;
  while (visibleCount < ordered.length && (visibleCount < minGroups || entryCount < minEntries)) {
    entryCount += ordered[visibleCount]!.entries.length;
    visibleCount += 1;
  }
  const visibleGroups = ordered.slice(0, visibleCount);
  const hiddenGroups = ordered.slice(visibleCount);
  const totalEntries = ordered.reduce((sum, group) => sum + group.entries.length, 0);
  return {
    visibleGroups,
    hiddenGroups,
    totalGroups: ordered.length,
    totalEntries,
    hiddenGroupCount: hiddenGroups.length,
    hiddenEntryCount: totalEntries - entryCount,
    hasMore: hiddenGroups.length > 0,
  };
}

/** 更新日志四档语义展示与筛选顺序，直接复用上游契约常量（issue 1876）。 */
export const TIMELINE_IMPACT_ORDER: readonly TimelineImpact[] = TIMELINE_IMPACTS;

/** 统计跨全部时代组的四档语义条数，四档之和严格等于总条数（issue 1876）。 */
export function countTimelineImpacts(ordered: readonly OrderedTimelineGroup[]): Record<TimelineImpact, number> {
  const counts: Record<TimelineImpact, number> = { buff: 0, nerf: 0, rework: 0, other: 0 };
  for (const group of ordered) {
    for (const entry of group.entries) {
      counts[entry.impact] += 1;
    }
  }
  return counts;
}

/** 跨全部时代组筛选指定语义分类的条目，省略 0 命中时代组，保持时代倒序与组内版本倒序（issue 1876）。 */
export function filterTimelineGroupsByImpact(ordered: readonly OrderedTimelineGroup[], impact: TimelineImpact): OrderedTimelineGroup[] {
  const filtered: OrderedTimelineGroup[] = [];
  for (const group of ordered) {
    const entries = group.entries.filter((entry) => entry.impact === impact);
    if (entries.length > 0) {
      filtered.push({
        release: group.release,
        label: group.label,
        entries,
      });
    }
  }
  return filtered;
}

// 单文明冒号前置：限定 1–12 个非空白/非分隔符字符加全角或半角冒号，排除多文明顿号/逗号枚举。
const TIMELINE_CIV_PREFIX_RE = /^([^：:，,、\s]{1,12}[：:])\s*/u;
// 重复版本前缀的 9 种同义后缀（最长优先）加显式逗号及后续空白（含全角空格）。
const TIMELINE_REDUNDANT_SUFFIX_RE = /^(?:版本更新后|版本补丁后|版本后|补丁后|更新后|版本中|补丁中|更新中|版本)[，,]\s*/u;

function stripVersionPrefixAtStart(version: string, body: string): string | null {
  if (!body.startsWith(version)) return null;
  const afterVersion = body.slice(version.length);
  const suffixMatch = TIMELINE_REDUNDANT_SUFFIX_RE.exec(afterVersion);
  if (!suffixMatch) return null;
  const stripped = afterVersion.slice(suffixMatch[0].length);
  return stripped.trim().length > 0 ? stripped : null;
}

/**
 * 展示层精简：当条目仅有一个版本标签且正文句首（或单文明冒号后）重复该版本号与显式逗号后缀时，
 * 去掉重复前缀并保留可选的「文明：」限定词；其余情形与空正文兜底一律原样返回（Issue 1806）。
 */
export function stripRedundantTimelineVersionPrefix(versions: readonly string[], text: string): string {
  if (versions.length !== 1) return text;
  const version = versions[0];
  if (!version) return text;

  const direct = stripVersionPrefixAtStart(version, text);
  if (direct !== null) return direct;

  const civMatch = TIMELINE_CIV_PREFIX_RE.exec(text);
  if (!civMatch) return text;
  const civPrefix = civMatch[1]!;
  const afterCiv = text.slice(civMatch[0].length);
  const afterCivStripped = stripVersionPrefixAtStart(version, afterCiv);
  if (afterCivStripped === null) return text;
  return `${civPrefix}${afterCivStripped}`;
}

// 单字资源词的负向后缀：防止把「50%木墙」「金矿」等复合名词拆开。
const RES_NEG_LOOKAHEAD = '(?![墙门塔矿质护工匠冠车手机箭场法盾甲兵艇船舟栅步卫骑战币])';
// 数值段：(?![\d.]) 防止连续数字被劈开回溯；每段可带百分号。
const NUM_SEG = '[+＋−-]?\\d+(?:\\.\\d+)?(?![\\d.])(?:[%％])?';
const NUM_EXPR = `${NUM_SEG}(?:\\/${NUM_SEG})*`;
const SHORT_RES = `(?:肉|木|金|石)${RES_NEG_LOOKAHEAD}`;
const UNIT_CORE = `游戏秒|生命值|食物每分钟|食物|木材|木头|黄金|金币|石头|石料|每分钟|分钟|近战|远程|每秒|秒|格|HP|${SHORT_RES}|个|支|名|点|级|座|次|层|帧|条|艘|只|倍`;
const UNIT_WORD = `(?:${UNIT_CORE}|人口|射程|攻击|护甲|视野)`;
const VAL_SLASH = `${NUM_SEG}(?:\\s*${UNIT_WORD})?(?:\\/${NUM_SEG}(?:\\s*${UNIT_WORD})?)*`;
// 多项连写只在显式连接词、空白或前项以非数字结尾（如 100木20肉）时继续，避免指数回溯。
const VAL_EXPR = `${VAL_SLASH}(?:(?:\\s*[和与及]\\s*|\\s+|(?<=[^\\d\\s]))${VAL_SLASH})*`;
const CMP_VERBS =
  '重新下调到了|重新上调到了|重新下调到|重新上调到|重新调整为|' +
  '上调到了|下调到了|提升到了|提高到了|降低到了|减少到了|增加到了|缩短到了|延长到了|调整到了|削减到了|下降到了|回调到了|' +
  '下调到|上调到|提升到|提高到|降低到|减少到|增加到|缩短到|延长到|调整到|改变到|更改到|修改到|削减到|恢复到|回调到|下降到|' +
  '调整为到|下调为|上调为|提升为|提高为|降低为|减少为|增加为|缩短为|延长为|调整为|修改为|更改为|更变为|变为|改为|统合为|统一为|下降为|' +
  '下调成|上调成|更变成|改成|变成|调整成|修改成|' +
  '下调至|上调至|提升至|提高至|降低至|减少至|增加至|缩短至|延长至|调整至|削减至|降至|增至|减至|升至|到了|到|至|为';
// 右边界守卫：右值后紧跟公式符号、资源词或复合名词时整句退回普通文本。
const TRAIL_GUARD = '(?![\\d./%％+＋*×肉木金石食物材黄金头料秒格墙门塔矿质护工匠冠车手机箭场法盾甲兵艇船舟栅步卫骑战币])';
// 数据里的箭号用码位拼出，源码不写字面量箭头。
const DATA_ARROW = String.fromCodePoint(0x2192);

const COMPARE_RE = new RegExp(
  `((?:从|由)(?:原来的|原先的)?\\s*)(${VAL_EXPR})(\\s*(?:${CMP_VERBS})\\s*)(${VAL_EXPR})${TRAIL_GUARD}|(?<![\\d./%％])(${VAL_EXPR})\\s*${DATA_ARROW}\\s*(${VAL_EXPR})${TRAIL_GUARD}`,
  'gu',
);
const RES_WORDS = '(食物|木材|木头|黄金|金币|石头|石料|肉|木|金|石)';
const INLINE_RES_RE = new RegExp(`(?<![\\d./%％])(${NUM_EXPR})(\\s*${RES_WORDS})${RES_NEG_LOOKAHEAD}`, 'gu');
const NUM_WRAP_RE = new RegExp(`${NUM_EXPR}(?:\\s*(?:${UNIT_CORE}))?`, 'gu');

const RESOURCE_OF: Readonly<Record<string, TimelineResource>> = {
  食物: 'food',
  肉: 'food',
  木材: 'wood',
  木头: 'wood',
  木: 'wood',
  黄金: 'gold',
  金币: 'gold',
  金: 'gold',
  石头: 'stone',
  石料: 'stone',
  石: 'stone',
};

function pushText(atoms: InlineAtom[], value: string) {
  if (!value) return;
  const last = atoms[atoms.length - 1];
  if (last?.kind === 'text') atoms[atoms.length - 1] = { kind: 'text', value: last.value + value };
  else atoms.push({ kind: 'text', value });
}

function wrapNumbers(text: string, atoms: InlineAtom[]) {
  let cursor = 0;
  for (const match of text.matchAll(NUM_WRAP_RE)) {
    const start = match.index ?? 0;
    pushText(atoms, text.slice(cursor, start));
    atoms.push({ kind: 'num', value: match[0] });
    cursor = start + match[0].length;
  }
  pushText(atoms, text.slice(cursor));
}

/** 行内资源（数字+资源词）配图标，其余数字与「数字+单位」包成不折行片段。 */
export function tokenizeInlineAtoms(text: string): InlineAtom[] {
  const atoms: InlineAtom[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE_RES_RE)) {
    const start = match.index ?? 0;
    wrapNumbers(text.slice(cursor, start), atoms);
    const resource = RESOURCE_OF[match[3] ?? ''];
    if (resource) atoms.push({ kind: 'resource', resource, value: match[0] });
    else wrapNumbers(match[0], atoms);
    cursor = start + match[0].length;
  }
  wrapNumbers(text.slice(cursor), atoms);
  return atoms;
}

/** 句内「从 A 调整为 B」与「A 箭号 B」拆成旧值、新值；原句语序与前置词保持不变。 */
export function tokenizeTimelineText(text: string): TimelineSegment[] {
  const segments: TimelineSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(COMPARE_RE)) {
    const start = match.index ?? 0;
    segments.push(...tokenizeInlineAtoms(text.slice(cursor, start)));
    const arrow = match[1] === undefined;
    segments.push({
      kind: 'compare',
      prefix: arrow ? '' : match[1]!,
      oldParts: tokenizeInlineAtoms((arrow ? match[5] : match[2]) ?? ''),
      connector: arrow ? null : match[3]!,
      newParts: tokenizeInlineAtoms((arrow ? match[6] : match[4]) ?? ''),
      isArrow: arrow,
    });
    cursor = start + match[0].length;
  }
  segments.push(...tokenizeInlineAtoms(text.slice(cursor)));
  return segments;
}

/**
 * 更新日志分片 15 档资料片 ID（0..14）到全站 14 档 DLC 图标序号（0..13）的显式映射表。
 * ID 11「成王败寇」为战役资料片，无对应文明首发图标，显式映射为 null（由 UI 渲染统一矢量兜底）。
 * 严禁将 group.release 直接当作 DLCS 下标或用于算术偏移（issue 1670）。
 */
export const TIMELINE_RELEASE_TO_DLC: Readonly<Record<number, number | null>> = Object.freeze({
  0: 0, // 国王时代
  1: 1, // 征服者
  2: 2, // 失落帝国
  3: 3, // 非洲王国
  4: 4, // 蛮王崛起
  5: 5, // 最后的可汗
  6: 6, // 西方霸主
  7: 7, // 公爵的崛起
  8: 8, // 印度王朝
  9: 9, // 罗马归来
  10: 10, // 皇家山脉
  11: null, // 成王败寇（无专属图，走站内矢量兜底）
  12: 11, // 三国
  13: 12, // 最后的酋长
  14: 13, // 维京传奇
});

/** 按显式映射表解析资料片 ID 对应的 DLC 图标序号；未知 ID、非整数或原型链键安全返回 null。 */
export function timelineReleaseDlcIndex(release: number): number | null {
  if (!Number.isInteger(release)) return null;
  if (!Object.prototype.hasOwnProperty.call(TIMELINE_RELEASE_TO_DLC, release)) return null;
  return TIMELINE_RELEASE_TO_DLC[release] ?? null;
}
