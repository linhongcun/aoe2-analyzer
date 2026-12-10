/**
 * issue 2028：共享文明选择器纯领域建模（分组、筛选、双模式空态逐字文案、抽屉标题去重与 enterTarget 竞态保护）。
 * 零 React / UI / src/data/core.ts 依赖。
 */
import { civByEn, civs } from '../data';
import { DLCS } from './dlc';
import { pyMatch } from './search';
import type { Civ } from './types';

export type CivPickerScope =
  | { kind: 'unit'; name: string }
  | { kind: 'building'; name: string }
  | { kind: 'bonuses' };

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
  /** 含可选项与 isEnabled 禁用项，防止禁用组搜索命中时误隐列表或误显空态 */
  hasVisibleItem: boolean;
  /** 传给 enterTarget 的当前可见文明候选池（严格遵循当前开关/模式可见范围） */
  activePool: readonly Civ[];
  scopeBanner: string | null;
  empty: CivPickerEmptyModel | null;
}

const SHEET_TITLE_PREFIX_RE = /^(?:选择|切换|跳到|筛选|按|换)/;

/** 移动端底部抽屉标题去重（防出现「选择选择文明」等重复前缀）。 */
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
  if (!ql) return hasNone ? '' : pool[0]?.en;
  return pool.find((c) => civMatches(c, ql))?.en;
}

function pushGroupedByDlc(out: CivPickerRow[], list: readonly Civ[], keyPrefix: string, available: boolean): void {
  const groups = new Map<number | null, Civ[]>();
  for (const c of list) {
    const bucket = groups.get(c.dlc);
    if (bucket) bucket.push(c);
    else groups.set(c.dlc, [c]);
  }
  [...groups.entries()]
    .sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99))
    .forEach(([d, cs]) => {
      out.push({
        kind: 'head',
        key: `${keyPrefix}h${d}`,
        dlc: d,
        title: d == null ? '其他' : `${DLCS[d]!.zh} · ${DLCS[d]!.year}`,
      });
      for (const c of cs) out.push({ kind: 'opt', key: c.en, en: c.en, c, available });
    });
}

function formatHitNames(hits: readonly Civ[]): string {
  const names = hits.slice(0, 3).map((c) => c.zh).join('、');
  return hits.length > 3 ? `${names}等` : names;
}

function buildMode2ScopeBanner(
  scope: CivPickerScope,
  availCount: number,
  totalCivs: number,
  excludeCiv?: string,
): string {
  if (excludeCiv) {
    const mainZh = civByEn(excludeCiv)?.zh ?? excludeCiv;
    const verb = scope.kind === 'building' ? '拥有' : '可训练';
    const name = 'name' in scope ? scope.name : '';
    if (availCount === 0) {
      return `仅${mainZh}${verb}「${name}」，暂无其他可对照文明`;
    }
    if (availCount === totalCivs - 1) {
      return `仅显示其他 ${availCount} 个对照文明（不含当前文明${mainZh}）`;
    }
    return `仅显示${verb}「${name}」的其他 ${availCount} 个对照文明（不含当前文明${mainZh}）`;
  }
  if (scope.kind === 'unit') return `仅显示可训练「${scope.name}」的 ${availCount} / ${totalCivs} 个文明`;
  if (scope.kind === 'building') return `仅显示拥有「${scope.name}」的 ${availCount} / ${totalCivs} 个文明`;
  return `仅显示命中当前加成筛选的 ${availCount} / ${totalCivs} 个文明`;
}

export function buildCivPickerModel(input: CivPickerModelInput): CivPickerModel {
  const allCivs = input.allCivs ?? civs;
  const totalCivs = allCivs.length;
  const rawQuery = input.query.trim();
  const ql = rawQuery.toLowerCase();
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
  let activePool: readonly Civ[];
  let scopeBanner: string | null = null;
  let empty: CivPickerEmptyModel | null = null;

  if (mode === 'mode1' && input.scope && 'name' in input.scope) {
    const unitName = input.scope.name;
    const onlyAvail = Boolean(input.onlyAvailable);
    const hitAvail = availCivs.filter((c) => civMatches(c, ql));
    const hitUnavail = unavailCivs.filter((c) => civMatches(c, ql));
    activePool = onlyAvail ? availCivs : [...availCivs, ...unavailCivs];

    if (input.none && !ql) rows.push({ kind: 'opt', key: '__none', en: '', available: true });

    if (hitAvail.length > 0) {
      rows.push({
        kind: 'section',
        key: 'sec-avail',
        tone: 'good',
        group: 'available',
        title: `可训练「${unitName}」`,
        count: hitAvail.length,
      });
      if (ql) {
        for (const c of hitAvail) rows.push({ kind: 'opt', key: c.en, en: c.en, c, available: true });
      } else {
        pushGroupedByDlc(rows, hitAvail, 'av-', true);
      }
    }

    if (!onlyAvail && hitUnavail.length > 0) {
      rows.push({
        kind: 'section',
        key: 'sec-unavail',
        tone: 'muted',
        group: 'unavailable',
        title: `不可训练「${unitName}」（选择后自动换兵）`,
        count: hitUnavail.length,
      });
      if (ql) {
        for (const c of hitUnavail) rows.push({ kind: 'opt', key: c.en, en: c.en, c, available: false });
      } else {
        pushGroupedByDlc(rows, hitUnavail, 'un-', false);
      }
    }

    const opts = rows.filter((r): r is Extract<CivPickerRow, { kind: 'opt' }> => r.kind === 'opt');
    const shownCivCount = opts.filter((o) => Boolean(o.c)).length;
    const hasVisibleItem = opts.length > 0;

    if (!hasVisibleItem) {
      if (onlyAvail && ql && hitUnavail.length > 0) {
        const main =
          hitUnavail.length === 1
            ? `当前仅显示可训练「${unitName}」的 ${availCount} 个文明，${hitUnavail[0]!.zh}无法训练「${unitName}」`
            : `当前仅显示可训练「${unitName}」的 ${availCount} 个文明，匹配的 ${hitUnavail.length} 个文明（${formatHitNames(hitUnavail)}）均无法训练「${unitName}」`;
        empty = {
          kind: 'mode1-filtered',
          main,
          sub: `查看全部 ${totalCivs} 个文明后可直接点选并自动切换为该文明可用单位`,
          actionLabel: `查看全部 ${totalCivs} 个文明`,
        };
      } else {
        empty = { kind: 'not-found', main: `没有找到“${rawQuery}”`, hint: '可以试试英文名或拼音' };
      }
    }

    return { mode, totalCivs, availCount, shownCivCount, rows, opts, hasVisibleItem, activePool, scopeBanner, empty };
  }

  if (mode === 'mode2' && input.scope) {
    scopeBanner = buildMode2ScopeBanner(input.scope, availCount, totalCivs, input.excludeCiv);
    activePool = availCivs;
    if (input.none && !ql) rows.push({ kind: 'opt', key: '__none', en: '', available: true });
    if (ql) {
      for (const c of availCivs) {
        if (civMatches(c, ql)) rows.push({ kind: 'opt', key: c.en, en: c.en, c, available: true });
      }
    } else {
      pushGroupedByDlc(rows, availCivs, '', true);
    }
    const opts = rows.filter((r): r is Extract<CivPickerRow, { kind: 'opt' }> => r.kind === 'opt');
    const shownCivCount = opts.filter((o) => Boolean(o.c)).length;
    const hasVisibleItem = opts.length > 0;

    if (!hasVisibleItem && ql) {
      const excludedMain = input.excludeCiv ? civByEn(input.excludeCiv) : undefined;
      const hitMain = Boolean(excludedMain && civMatches(excludedMain, ql));
      const hitOthers = unavailCivs.filter((c) => c.en !== input.excludeCiv && civMatches(c, ql));
      const verb = input.scope.kind === 'building' ? '拥有' : '可训练';
      const mainZh = input.excludeCiv ? (excludedMain?.zh ?? input.excludeCiv) : '';
      const entityName = 'name' in input.scope ? input.scope.name : '';

      if (hitMain && input.excludeCiv) {
        const sub =
          availCount === 0
            ? `仅${mainZh}${verb}「${entityName}」，暂无其他可对照文明`
            : `请选择其他${verb}「${entityName}」的文明进行对照`;
        empty = {
          kind: 'mode2-excluded',
          main: `${mainZh}已是当前文明，无法作为对照`,
          sub,
          actionLabel: '清空搜索',
        };
      } else if (hitOthers.length > 0) {
        const names = formatHitNames(hitOthers);
        if (input.scope.kind === 'unit') {
          const sub =
            availCount === 0 && input.excludeCiv
              ? `仅${mainZh}可训练「${entityName}」，暂无其他可对照文明`
              : `当前页面固定查看「${entityName}」，仅可选择可训练的 ${availCount} 个文明`;
          empty = { kind: 'mode2-excluded', main: `${names}无法训练「${entityName}」`, sub, actionLabel: '清空搜索' };
        } else if (input.scope.kind === 'building') {
          const sub =
            availCount === 0 && input.excludeCiv
              ? `仅${mainZh}拥有「${entityName}」，暂无其他可对照文明`
              : `当前页面固定查看「${entityName}」，仅可选择拥有的 ${availCount} 个文明`;
          empty = { kind: 'mode2-excluded', main: `${names}没有「${entityName}」`, sub, actionLabel: '清空搜索' };
        } else {
          empty = {
            kind: 'mode2-excluded',
            main: `${names}未命中当前加成筛选`,
            sub: '请调整或清除页面上方的加成筛选条件后再跳转',
            actionLabel: '清空搜索',
          };
        }
      } else {
        empty = { kind: 'not-found', main: `没有找到“${rawQuery}”`, hint: '可以试试英文名或拼音' };
      }
    }

    return { mode, totalCivs, availCount, shownCivCount, rows, opts, hasVisibleItem, activePool, scopeBanner, empty };
  }

  // plain 模式（无限制全量 56 文明 / isEnabled 禁用组 / 56 国皆可训单位）
  const pool = input.isEnabled ? availCivs.filter((c) => input.isEnabled!(c.en)) : availCivs;
  const off = input.isEnabled ? availCivs.filter((c) => !input.isEnabled!(c.en)) : [];
  activePool = pool;

  const appendDisabled = () => {
    const hit = off.filter((c) => civMatches(c, ql));
    if (!hit.length) return;
    rows.push({ kind: 'head', key: 'h-off', dlc: null, title: input.disabledGroup ?? '暂不可选' });
    for (const c of hit) rows.push({ kind: 'dis', key: `off-${c.en}`, c });
  };

  if (input.none && !ql) rows.push({ kind: 'opt', key: '__none', en: '', available: true });
  if (ql) {
    for (const c of pool) {
      if (civMatches(c, ql)) rows.push({ kind: 'opt', key: c.en, en: c.en, c, available: true });
    }
    appendDisabled();
  } else {
    pushGroupedByDlc(rows, pool, '', true);
    appendDisabled();
  }

  const opts = rows.filter((r): r is Extract<CivPickerRow, { kind: 'opt' }> => r.kind === 'opt');
  const shownCivCount = opts.filter((o) => Boolean(o.c)).length;
  const hasVisibleItem = rows.some((r) => r.kind === 'opt' || r.kind === 'dis');
  if (!hasVisibleItem) {
    empty = { kind: 'not-found', main: `没有找到“${rawQuery}”`, hint: '可以试试英文名或拼音' };
  }

  return { mode, totalCivs, availCount, shownCivCount, rows, opts, hasVisibleItem, activePool, scopeBanner, empty };
}
