/**
 * 共享文明选择器纯领域建模（分组、筛选、双模式空态逐字文案、抽屉标题去重与 enterTarget 竞态保护）。
 * 零 React / UI / src/data/core.ts 依赖。
 */
import { civByEn, civs } from '../data';
import { DLCS } from './dlc';
import { pyMatch } from './searchText';
import { civZhOf } from './shared/formatNumbers';
import type { Civ } from './types';

export type CivPickerScope = { kind: 'unit'; name: string } | { kind: 'building'; name: string } | { kind: 'bonuses' };
export type CivPickerMode = 'plain' | 'mode1' | 'mode2';
export type CivPickerRow =
  | { kind: 'section'; key: string; tone: 'good' | 'muted'; group: 'available' | 'unavailable'; title: string; count: number }
  | { kind: 'head'; key: string; dlc: number | null; title: string }
  | { kind: 'opt'; key: string; en: string; c?: Civ; available: boolean }
  | { kind: 'dis'; key: string; c: Civ };
export type CivPickerEmptyModel =
  | { kind: 'mode1-filtered'; main: string; sub: string; actionLabel: string }
  | { kind: 'mode2-excluded'; main: string; sub: string; actionLabel: string }
  | { kind: 'not-found'; main: string; hint: string };

export interface CivPickerModelInput {
  allCivs?: readonly Civ[];
  allowed?: readonly string[];
  none?: string;
  query: string;
  scope?: CivPickerScope;
  allowUnavailable?: boolean;
  excludeCiv?: string;
  onlyAvailable?: boolean;
  isEnabled?: (en: string) => boolean;
  disabledGroup?: string;
}
export interface CivPickerModel {
  mode: CivPickerMode;
  totalCivs: number;
  availCount: number;
  shownCivCount: number;
  rows: CivPickerRow[];
  opts: Extract<CivPickerRow, { kind: 'opt' }>[];
  hasVisibleItem: boolean;
  activePool: readonly Civ[];
  scopeBanner: string | null;
  empty: CivPickerEmptyModel | null;
}

const SHEET_TITLE_PREFIX_RE = /^(?:选择|切换|跳到|筛选|按|换)/;

export function formatCivSheetTitle(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return '选择文明';
  if (SHEET_TITLE_PREFIX_RE.test(trimmed)) return trimmed;
  return /^[A-Za-z0-9]/.test(trimmed) ? `选择 ${trimmed}` : `选择${trimmed}`;
}

export const civMatches = (c: Pick<Civ, 'zh' | 'en' | 'py' | 'pyi'>, ql: string): boolean =>
  !ql || c.zh.includes(ql) || c.en.toLowerCase().includes(ql) || pyMatch(c, ql.replace(/\s+/g, ''));

export function enterTarget(
  live: string,
  shown: string,
  opts: readonly { en: string; c?: Pick<Civ, 'zh' | 'en'> }[],
  act: number,
  pool: readonly Pick<Civ, 'zh' | 'en'>[],
  hasNone: boolean,
): string | undefined {
  const ql = live.trim().toLowerCase();
  const ok = (o: { en: string; c?: Pick<Civ, 'zh' | 'en'> }) => (o.c ? civMatches(o.c, ql) : hasNone && !ql);
  if (ql === shown.trim().toLowerCase()) {
    const o = opts[act];
    if (o && ok(o)) return o.en;
  }
  return !ql ? (hasNone ? '' : pool[0]?.en) : pool.find((c) => civMatches(c, ql))?.en;
}

function pushGroupedByDlc(out: CivPickerRow[], list: readonly Civ[], keyPrefix: string, available: boolean): void {
  const groups = new Map<number | null, Civ[]>();
  for (const c of list) (groups.get(c.dlc) ?? (groups.set(c.dlc, []), groups.get(c.dlc)!)).push(c);
  for (const [d, cs] of [...groups.entries()].sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99))) {
    out.push({ kind: 'head', key: `${keyPrefix}h${d}`, dlc: d, title: d == null ? '其他' : `${DLCS[d]!.zh} · ${DLCS[d]!.year}` });
    for (const c of cs) out.push({ kind: 'opt', key: c.en, en: c.en, c, available });
  }
}

const formatHitNames = (hits: readonly Civ[]): string => {
  const names = hits
    .slice(0, 3)
    .map((c) => c.zh)
    .join('、');
  return hits.length > 3 ? `${names}等` : names;
};

const notFoundEmpty = (rawQuery: string): CivPickerEmptyModel => ({ kind: 'not-found', main: `没有找到“${rawQuery}”`, hint: '可以试试英文名或拼音' });

function buildMode2ScopeBanner(scope: CivPickerScope, availCount: number, totalCivs: number, excludeCiv?: string): string {
  if (excludeCiv) {
    const mainZh = civZhOf(excludeCiv),
      verb = scope.kind === 'building' ? '拥有' : '可训练',
      name = 'name' in scope ? scope.name : '';
    if (availCount === 0) return `仅${mainZh}${verb}「${name}」，暂无其他可对照文明`;
    if (availCount === totalCivs - 1) return `仅显示其他 ${availCount} 个对照文明（不含当前文明${mainZh}）`;
    return `仅显示${verb}「${name}」的其他 ${availCount} 个对照文明（不含当前文明${mainZh}）`;
  }
  if (scope.kind === 'unit') return `仅显示可训练「${scope.name}」的 ${availCount} / ${totalCivs} 个文明`;
  if (scope.kind === 'building') return `仅显示拥有「${scope.name}」的 ${availCount} / ${totalCivs} 个文明`;
  return `仅显示命中当前加成筛选的 ${availCount} / ${totalCivs} 个文明`;
}

export function buildCivPickerModel(input: CivPickerModelInput): CivPickerModel {
  const allCivs = input.allCivs ?? civs,
    totalCivs = allCivs.length,
    rawQuery = input.query.trim(),
    ql = rawQuery.toLowerCase();
  const allowedSet = input.allowed ? new Set(input.allowed) : null;
  const availCivs = allowedSet ? allCivs.filter((c) => allowedSet.has(c.en)) : [...allCivs];
  const unavailCivs = allowedSet ? allCivs.filter((c) => !allowedSet.has(c.en)) : [];
  const availCount = availCivs.length;

  const mode: CivPickerMode =
    input.allowUnavailable && allowedSet && input.scope && availCount < totalCivs
      ? 'mode1'
      : allowedSet && input.scope && (availCount < totalCivs || Boolean(input.excludeCiv))
        ? 'mode2'
        : 'plain';

  const rows: CivPickerRow[] = [];
  if (input.none && !ql) rows.push({ kind: 'opt', key: '__none', en: '', available: true });
  const pushList = (list: readonly Civ[], prefix: string, available: boolean) => {
    if (ql) for (const c of list) rows.push({ kind: 'opt', key: c.en, en: c.en, c, available });
    else pushGroupedByDlc(rows, list, prefix, available);
  };
  const finalize = (
    activePool: readonly Civ[],
    scopeBanner: string | null,
    resolveEmpty: (hasVisible: boolean) => CivPickerEmptyModel | null,
  ): CivPickerModel => {
    const opts = rows.filter((r): r is Extract<CivPickerRow, { kind: 'opt' }> => r.kind === 'opt');
    const hasVisibleItem = rows.some((r) => r.kind === 'opt' || r.kind === 'dis');
    return {
      mode,
      totalCivs,
      availCount,
      shownCivCount: opts.filter((o) => Boolean(o.c)).length,
      rows,
      opts,
      hasVisibleItem,
      activePool,
      scopeBanner,
      empty: resolveEmpty(hasVisibleItem),
    };
  };

  if (mode === 'mode1' && input.scope && 'name' in input.scope) {
    const unitName = input.scope.name,
      onlyAvail = Boolean(input.onlyAvailable);
    const hitAvail = availCivs.filter((c) => civMatches(c, ql)),
      hitUnavail = unavailCivs.filter((c) => civMatches(c, ql));
    if (hitAvail.length) {
      rows.push({ kind: 'section', key: 'sec-avail', tone: 'good', group: 'available', title: `可训练「${unitName}」`, count: hitAvail.length });
      pushList(hitAvail, 'av-', true);
    }
    if (!onlyAvail && hitUnavail.length) {
      rows.push({
        kind: 'section',
        key: 'sec-unavail',
        tone: 'muted',
        group: 'unavailable',
        title: `不可训练「${unitName}」（选择后自动换兵）`,
        count: hitUnavail.length,
      });
      pushList(hitUnavail, 'un-', false);
    }
    return finalize(onlyAvail ? availCivs : [...availCivs, ...unavailCivs], null, (hasVisible) => {
      if (hasVisible) return null;
      if (onlyAvail && ql && hitUnavail.length) {
        const main =
          hitUnavail.length === 1
            ? `当前仅显示可训练「${unitName}」的 ${availCount} 个文明，${hitUnavail[0]!.zh}无法训练「${unitName}」`
            : `当前仅显示可训练「${unitName}」的 ${availCount} 个文明，匹配的 ${hitUnavail.length} 个文明（${formatHitNames(hitUnavail)}）均无法训练「${unitName}」`;
        return {
          kind: 'mode1-filtered',
          main,
          sub: `查看全部 ${totalCivs} 个文明后可直接点选并自动切换为该文明可用单位`,
          actionLabel: `查看全部 ${totalCivs} 个文明`,
        };
      }
      return notFoundEmpty(rawQuery);
    });
  }

  if (mode === 'mode2' && input.scope) {
    const scope = input.scope;
    pushList(ql ? availCivs.filter((c) => civMatches(c, ql)) : availCivs, '', true);
    return finalize(availCivs, buildMode2ScopeBanner(scope, availCount, totalCivs, input.excludeCiv), (hasVisible) => {
      if (hasVisible || !ql) return null;
      const excludedMain = input.excludeCiv ? civByEn(input.excludeCiv) : undefined;
      const hitOthers = unavailCivs.filter((c) => c.en !== input.excludeCiv && civMatches(c, ql));
      const verb = scope.kind === 'building' ? '拥有' : '可训练',
        mainZh = input.excludeCiv ? (excludedMain?.zh ?? input.excludeCiv) : '',
        entityName = 'name' in scope ? scope.name : '';
      if (excludedMain && civMatches(excludedMain, ql) && input.excludeCiv) {
        return {
          kind: 'mode2-excluded',
          main: `${mainZh}已是当前文明，无法作为对照`,
          sub: availCount === 0 ? `仅${mainZh}${verb}「${entityName}」，暂无其他可对照文明` : `请选择其他${verb}「${entityName}」的文明进行对照`,
          actionLabel: '清空搜索',
        };
      }
      if (!hitOthers.length) return notFoundEmpty(rawQuery);
      const names = formatHitNames(hitOthers);
      if (scope.kind === 'bonuses')
        return { kind: 'mode2-excluded', main: `${names}未命中当前加成筛选`, sub: '请调整或清除页面上方的加成筛选条件后再跳转', actionLabel: '清空搜索' };
      const isUnit = scope.kind === 'unit';
      return {
        kind: 'mode2-excluded',
        main: isUnit ? `${names}无法训练「${entityName}」` : `${names}没有「${entityName}」`,
        sub:
          availCount === 0 && input.excludeCiv
            ? `仅${mainZh}${verb}「${entityName}」，暂无其他可对照文明`
            : `当前页面固定查看「${entityName}」，仅可选择${verb}的 ${availCount} 个文明`,
        actionLabel: '清空搜索',
      };
    });
  }

  const pool = input.isEnabled ? availCivs.filter((c) => input.isEnabled!(c.en)) : availCivs;
  const off = input.isEnabled ? availCivs.filter((c) => !input.isEnabled!(c.en)) : [];
  pushList(ql ? pool.filter((c) => civMatches(c, ql)) : pool, '', true);
  const hitOff = off.filter((c) => civMatches(c, ql));
  if (hitOff.length) {
    rows.push({ kind: 'head', key: 'h-off', dlc: null, title: input.disabledGroup ?? '暂不可选' });
    for (const c of hitOff) rows.push({ kind: 'dis', key: `off-${c.en}`, c });
  }
  return finalize(pool, null, (hasVisible) => (hasVisible ? null : notFoundEmpty(rawQuery)));
}
