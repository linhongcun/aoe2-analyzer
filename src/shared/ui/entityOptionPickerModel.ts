/** 实体选择器纯逻辑模型（issue 2625）：零重依赖，仅消费 searchText 叶模块。 */
import type { ReactNode } from 'react';
import { norm, pyMatch } from '../../domain/searchText';

export type EntityBadgeTone = 'warn' | 'good' | 'link' | 'muted' | 'bad';

export interface EntityOptionBadge {
  readonly text: string;
  readonly tone: EntityBadgeTone;
}

export interface EntityOptionItem {
  readonly value: string;
  readonly label: string;
  /** 仅当读屏名称需与可见名称补充单位顺序（如混编完整兵种名）时提供 */
  readonly ariaLabel?: string;
  readonly en?: string;
  readonly py?: string;
  readonly pyi?: string;
  readonly keywords?: readonly string[];
  readonly group?: string;
  readonly disabled?: boolean;
  readonly disabledNote?: string;
  readonly badges?: readonly EntityOptionBadge[];
  readonly meta?: string;
  readonly icon?: ReactNode;
  readonly triggerIcon?: ReactNode;
  readonly dataAttrs?: Readonly<Record<string, string>>;
}

export interface EntityOptionGroup {
  readonly key: string;
  readonly label?: string;
  readonly items: readonly { readonly option: EntityOptionItem; readonly flatIndex: number }[];
}

export function matchesEntityOption(opt: EntityOptionItem, rawQuery: string): boolean {
  const q = norm(rawQuery);
  if (!q) return true;
  if (norm(opt.label).includes(q)) return true;
  if (opt.en && norm(opt.en).includes(q)) return true;
  if (opt.keywords?.some((kw) => norm(kw).includes(q))) return true;
  if (pyMatch({ py: opt.py, pyi: opt.pyi }, q)) return true;
  return false;
}

/** 保留原序按 group 分组，过滤后自动丢弃空组，并给出全局 flatIndex。 */
export function groupEntityOptions(options: readonly EntityOptionItem[]): readonly EntityOptionGroup[] {
  const groups: { key: string; label?: string; items: { option: EntityOptionItem; flatIndex: number }[] }[] = [];
  const byKey = new Map<string, { key: string; label?: string; items: { option: EntityOptionItem; flatIndex: number }[] }>();
  let flatIndex = 0;
  for (const option of options) {
    const key = option.group ? `g:${option.group}` : '__ungrouped__';
    let group = byKey.get(key);
    if (!group) {
      group = option.group ? { key, label: option.group, items: [] } : { key, items: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push({ option, flatIndex });
    flatIndex += 1;
  }
  return groups;
}

export function edgeEnabledIndex(options: readonly EntityOptionItem[], fromStart: boolean): number {
  if (fromStart) {
    for (let i = 0; i < options.length; i += 1) {
      if (!options[i]?.disabled) return i;
    }
    return -1;
  }
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (!options[i]?.disabled) return i;
  }
  return -1;
}

/** 循环导航：跳过 disabled 项；无任何可选项时返回 -1。 */
export function wrapEnabledIndex(options: readonly EntityOptionItem[], current: number, step: 1 | -1): number {
  const len = options.length;
  if (len === 0) return -1;
  if (current < 0 || current >= len) return edgeEnabledIndex(options, step > 0);
  for (let offset = 1; offset <= len; offset += 1) {
    const idx = (current + step * offset + len) % len;
    if (!options[idx]?.disabled) return idx;
  }
  return -1;
}

/** 优先定位当前值（若未禁用），否则回退首个可选项；全禁用返回 -1。 */
export function resolveInitialActiveIndex(options: readonly EntityOptionItem[], value: string): number {
  const idx = options.findIndex((opt) => opt.value === value && !opt.disabled);
  if (idx >= 0) return idx;
  return edgeEnabledIndex(options, true);
}

function dedupeAdjacent(parts: readonly (string | undefined)[]): string[] {
  const out: string[] = [];
  for (const raw of parts) {
    const text = raw?.trim();
    if (!text) continue;
    if (out.length === 0 || out[out.length - 1] !== text) out.push(text);
  }
  return out;
}

export function buildAccessibleOptionText(opt: EntityOptionItem): string {
  const parts: (string | undefined)[] = [
    opt.ariaLabel ?? opt.label,
    ...(opt.badges?.map((b) => b.text) ?? []),
    opt.disabled ? opt.disabledNote : undefined,
    opt.meta,
  ];
  return dedupeAdjacent(parts).join('，');
}

export function buildTriggerAccessibleLabel(fieldLabel: string, textParts: readonly (string | undefined)[]): string {
  const body = dedupeAdjacent(textParts).join('，');
  return body ? `${fieldLabel}：${body}` : fieldLabel;
}
