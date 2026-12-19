import { TIMELINE_IMPACTS, type TimelineEntry, type TimelineGroup, type TimelineImpact } from '../data/entityTimelines';

type TimelineResource = 'food' | 'wood' | 'gold' | 'stone';
export type InlineAtom =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'num'; readonly value: string }
  | { readonly kind: 'resource'; readonly resource: TimelineResource; readonly value: string };
interface CompareSegment {
  readonly kind: 'compare'; readonly prefix: string; readonly oldParts: readonly InlineAtom[];
  readonly connector: string | null; readonly newParts: readonly InlineAtom[]; readonly isArrow: boolean;
}
type TimelineSegment = InlineAtom | CompareSegment;
export interface OrderedTimelineGroup { readonly release: number; readonly label: string; readonly entries: readonly TimelineEntry[]; }
export interface TimelineSplit {
  readonly visibleGroups: readonly OrderedTimelineGroup[]; readonly hiddenGroups: readonly OrderedTimelineGroup[];
  readonly totalGroups: number; readonly totalEntries: number; readonly hiddenGroupCount: number; readonly hiddenEntryCount: number; readonly hasMore: boolean;
}

const PATCH_RE = /^\d{5,6}$/;
const DOTTED_RE = /^(\d+)\.(\d+)([a-z])?$/i;

export function versionSortScore(versions: readonly string[]): number {
  if (!versions.length) return -1;
  return Math.max(...versions.map((v) => {
    if (PATCH_RE.test(v)) return 100_000_000 + Number(v);
    const d = DOTTED_RE.exec(v);
    return d ? Number(d[1]) * 100_000 + Number(d[2]) * 100 + (d[3] ? d[3].toLowerCase().charCodeAt(0) - 96 : 0) : 0;
  }));
}

export function orderTimelineGroups(groups: readonly TimelineGroup[]): OrderedTimelineGroup[] {
  return groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => b.group.release - a.group.release || b.index - a.index)
    .map(({ group }) => ({
      release: group.release, label: group.label,
      entries: group.entries.map((entry, index) => ({ entry, index, score: versionSortScore(entry.versions) }))
        .sort((a, b) => b.score - a.score || a.index - b.index).map(({ entry }) => entry),
    }));
}

export function splitDefaultTimelineGroups(ordered: readonly OrderedTimelineGroup[], minGroups = 2, minEntries = 3): TimelineSplit {
  let visibleCount = 0, entryCount = 0;
  while (visibleCount < ordered.length && (visibleCount < minGroups || entryCount < minEntries)) {
    entryCount += ordered[visibleCount]!.entries.length; visibleCount += 1;
  }
  const visibleGroups = ordered.slice(0, visibleCount), hiddenGroups = ordered.slice(visibleCount);
  const totalEntries = ordered.reduce((sum, g) => sum + g.entries.length, 0);
  return { visibleGroups, hiddenGroups, totalGroups: ordered.length, totalEntries, hiddenGroupCount: hiddenGroups.length, hiddenEntryCount: totalEntries - entryCount, hasMore: hiddenGroups.length > 0 };
}

export const TIMELINE_IMPACT_ORDER: readonly TimelineImpact[] = TIMELINE_IMPACTS;

export function countTimelineImpacts(ordered: readonly OrderedTimelineGroup[]): Record<TimelineImpact, number> {
  const counts: Record<TimelineImpact, number> = { buff: 0, nerf: 0, rework: 0, other: 0 };
  for (const g of ordered) for (const e of g.entries) counts[e.impact] += 1;
  return counts;
}

export function filterTimelineGroupsByImpact(ordered: readonly OrderedTimelineGroup[], impact: TimelineImpact): OrderedTimelineGroup[] {
  return ordered.flatMap((g) => {
    const entries = g.entries.filter((e) => e.impact === impact);
    return entries.length ? [{ release: g.release, label: g.label, entries }] : [];
  });
}

const TIMELINE_CIV_PREFIX_RE = /^([^：:，,、\s]{1,12}[：:])\s*/u;
const TIMELINE_REDUNDANT_SUFFIX_RE = /^(?:版本更新后|版本补丁后|版本后|补丁后|更新后|版本中|补丁中|更新中|版本)[，,]\s*/u;

function stripVersionPrefixAtStart(version: string, body: string): string | null {
  if (!body.startsWith(version)) return null;
  const afterVersion = body.slice(version.length), m = TIMELINE_REDUNDANT_SUFFIX_RE.exec(afterVersion);
  if (!m) return null;
  const stripped = afterVersion.slice(m[0].length);
  return stripped.trim().length > 0 ? stripped : null;
}

export function stripRedundantTimelineVersionPrefix(versions: readonly string[], text: string): string {
  if (versions.length !== 1 || !versions[0]) return text;
  const direct = stripVersionPrefixAtStart(versions[0], text);
  if (direct !== null) return direct;
  const civMatch = TIMELINE_CIV_PREFIX_RE.exec(text);
  if (!civMatch) return text;
  const afterCiv = stripVersionPrefixAtStart(versions[0], text.slice(civMatch[0].length));
  return afterCiv === null ? text : `${civMatch[1]!}${afterCiv}`;
}

const RES_NEG_LOOKAHEAD = '(?![墙门塔矿质护工匠冠车手机箭场法盾甲兵艇船舟栅步卫骑战币])';
const NUM_SEG = '[+＋−-]?\\d+(?:\\.\\d+)?(?![\\d.])(?:[%％])?';
const NUM_EXPR = `${NUM_SEG}(?:\\/${NUM_SEG})*`;
const UNIT_CORE = `游戏秒|生命值|食物每分钟|食物|木材|木头|黄金|金币|石头|石料|每分钟|分钟|近战|远程|每秒|秒|格|HP|(?:肉|木|金|石)${RES_NEG_LOOKAHEAD}|个|支|名|点|级|座|次|层|帧|条|艘|只|倍`;
const VAL_SLASH = `${NUM_SEG}(?:\\s*(?:${UNIT_CORE}|人口|射程|攻击|护甲|视野))?(?:\\/${NUM_SEG}(?:\\s*(?:${UNIT_CORE}|人口|射程|攻击|护甲|视野))?)*`;
const VAL_EXPR = `${VAL_SLASH}(?:(?:\\s*[和与及]\\s*|\\s+|(?<=[^\\d\\s]))${VAL_SLASH})*`;
const CMP_VERBS =
  '重新下调到了|重新上调到了|重新下调到|重新上调到|重新调整为|' +
  '上调到了|下调到了|提升到了|提高到了|降低到了|减少到了|增加到了|缩短到了|延长到了|调整到了|削减到了|下降到了|回调到了|' +
  '下调到|上调到|提升到|提高到|降低到|减少到|增加到|缩短到|延长到|调整到|改变到|更改到|修改到|削减到|恢复到|回调到|下降到|' +
  '调整为到|下调为|上调为|提升为|提高为|降低为|减少为|增加为|缩短为|延长为|调整为|修改为|更改为|更变为|变为|改为|统合为|统一为|下降为|' +
  '下调成|上调成|更变成|改成|变成|调整成|修改成|' +
  '下调至|上调至|提升至|提高至|降低至|减少至|增加至|缩短至|延长至|调整至|削减至|降至|增至|减至|升至|到了|到|至|为';
const TRAIL_GUARD = '(?![\\d./%％+＋*×肉木金石食物材黄金头料秒格墙门塔矿质护工匠冠车手机箭场法盾甲兵艇船舟栅步卫骑战币])';
const DATA_ARROW = String.fromCodePoint(0x2192);

const COMPARE_RE = new RegExp(`((?:从|由)(?:原来的|原先的)?\\s*)(${VAL_EXPR})(\\s*(?:${CMP_VERBS})\\s*)(${VAL_EXPR})${TRAIL_GUARD}|(?<![\\d./%％])(${VAL_EXPR})\\s*${DATA_ARROW}\\s*(${VAL_EXPR})${TRAIL_GUARD}`, 'gu');
const INLINE_RES_RE = new RegExp(`(?<![\\d./%％])(${NUM_EXPR})(\\s*(食物|木材|木头|黄金|金币|石头|石料|肉|木|金|石))${RES_NEG_LOOKAHEAD}`, 'gu');
const NUM_WRAP_RE = new RegExp(`${NUM_EXPR}(?:\\s*(?:${UNIT_CORE}))?`, 'gu');
const RESOURCE_OF: Readonly<Record<string, TimelineResource>> = { 食物: 'food', 肉: 'food', 木材: 'wood', 木头: 'wood', 木: 'wood', 黄金: 'gold', 金币: 'gold', 金: 'gold', 石头: 'stone', 石料: 'stone', 石: 'stone' };

function pushText(atoms: InlineAtom[], value: string) {
  if (!value) return;
  const last = atoms.at(-1);
  if (last?.kind === 'text') atoms[atoms.length - 1] = { kind: 'text', value: last.value + value };
  else atoms.push({ kind: 'text', value });
}

function wrapNumbers(text: string, atoms: InlineAtom[]) {
  let cursor = 0;
  for (const m of text.matchAll(NUM_WRAP_RE)) {
    const start = m.index ?? 0;
    pushText(atoms, text.slice(cursor, start));
    atoms.push({ kind: 'num', value: m[0] });
    cursor = start + m[0].length;
  }
  pushText(atoms, text.slice(cursor));
}

export function tokenizeInlineAtoms(text: string): InlineAtom[] {
  const atoms: InlineAtom[] = [];
  let cursor = 0;
  for (const m of text.matchAll(INLINE_RES_RE)) {
    const start = m.index ?? 0;
    wrapNumbers(text.slice(cursor, start), atoms);
    const resource = RESOURCE_OF[m[3] ?? ''];
    if (resource) atoms.push({ kind: 'resource', resource, value: m[0] });
    else wrapNumbers(m[0], atoms);
    cursor = start + m[0].length;
  }
  wrapNumbers(text.slice(cursor), atoms);
  return atoms;
}

export function tokenizeTimelineText(text: string): TimelineSegment[] {
  const segments: TimelineSegment[] = [];
  let cursor = 0;
  for (const m of text.matchAll(COMPARE_RE)) {
    const start = m.index ?? 0;
    segments.push(...tokenizeInlineAtoms(text.slice(cursor, start)));
    const arrow = m[1] === undefined;
    segments.push({
      kind: 'compare', prefix: arrow ? '' : m[1]!,
      oldParts: tokenizeInlineAtoms((arrow ? m[5] : m[2]) ?? ''),
      connector: arrow ? null : m[3]!, newParts: tokenizeInlineAtoms((arrow ? m[6] : m[4]) ?? ''), isArrow: arrow,
    });
    cursor = start + m[0].length;
  }
  segments.push(...tokenizeInlineAtoms(text.slice(cursor)));
  return segments;
}

export const TIMELINE_RELEASE_TO_DLC: Readonly<Record<number, number | null>> = Object.freeze({
  0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, 11: null, 12: 11, 13: 12, 14: 13,
});

export const timelineReleaseDlcIndex = (release: number): number | null =>
  Number.isInteger(release) && Object.prototype.hasOwnProperty.call(TIMELINE_RELEASE_TO_DLC, release) ? (TIMELINE_RELEASE_TO_DLC[release] ?? null) : null;
