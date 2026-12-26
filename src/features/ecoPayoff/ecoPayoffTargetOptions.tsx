/** 经济科技收益待研究目标选项构建器（issue 2625）：保留条件分组与未知/失效深链语义。 */
import { TECH_AKA } from '../../data/aliases';
import { PAYOFF_TARGET_GROUPS, type EcoPayoffResult } from '../../domain/ecoPayoff';
import type { Tech } from '../../domain/types';
import { TechThumb } from '../../shared/ui/art';
import type { EntityOptionBadge, EntityOptionFallback, EntityOptionItem } from '../../shared/ui/EntityOptionPicker';

interface BuildEcoTargetOptionsParams {
  readonly techById: Readonly<Record<number, Tech>>;
  readonly available: readonly Tech[];
  readonly civTargets: readonly Tech[];
  readonly result: Pick<EcoPayoffResult, 'free' | 'known'>;
  readonly targetId: number;
  readonly isUnknownTarget: boolean;
  readonly unavailableCivTech?: Tech;
  readonly showCivGroup: boolean;
}

export function buildEcoTargetOptions({
  techById,
  available,
  civTargets,
  result,
  targetId,
  isUnknownTarget,
  unavailableCivTech,
  showCivGroup,
}: BuildEcoTargetOptionsParams): { options: EntityOptionItem[]; fallback?: EntityOptionFallback } {
  const availableIds = new Set(available.map((t) => t.id));
  const options: EntityOptionItem[] = [];

  if (isUnknownTarget) {
    options.push({
      value: String(targetId),
      label: `无效科技：${targetId}`,
      disabled: true,
      disabledNote: '无效科技',
      badges: [{ text: '无效科技', tone: 'bad' }],
      icon: <TechThumb pic={null} invalid />,
    });
  }

  for (const group of PAYOFF_TARGET_GROUPS) {
    for (const id of group.ids) {
      const tech = techById[id];
      const has = availableIds.has(id);
      const isFree = result.free.has(id);
      const isKnown = has && !isFree && result.known.has(id);
      const badges: EntityOptionBadge[] = !has
        ? [{ text: '当前不可用', tone: 'muted' }]
        : isFree
          ? [{ text: '自动免费', tone: 'link' }]
          : isKnown
            ? [{ text: '已有', tone: 'good' }]
            : [];
      options.push({
        value: String(id),
        label: tech?.zh ?? `科技 ${id}`,
        en: tech?.en,
        py: tech?.py,
        pyi: tech?.pyi,
        keywords: TECH_AKA[id],
        group: group.label,
        disabled: !has,
        disabledNote: !has ? '当前不可用' : undefined,
        badges: badges.length ? badges : undefined,
        icon: <TechThumb pic={tech?.pic} dimmed={!has} />,
        dataAttrs: { 'data-tech': String(id) },
      });
    }
  }

  if (showCivGroup) {
    for (const tech of civTargets) {
      const isFree = result.free.has(tech.id);
      const isKnown = !isFree && result.known.has(tech.id);
      const badges: EntityOptionBadge[] = isFree
        ? [{ text: '自动免费', tone: 'link' }]
        : isKnown
          ? [{ text: '已有', tone: 'good' }]
          : [];
      options.push({
        value: String(tech.id),
        label: tech.zh,
        en: tech.en,
        py: tech.py,
        pyi: tech.pyi,
        keywords: TECH_AKA[tech.id],
        group: '文明独特',
        meta: `${tech.bz.replace(/\n/g, '')}独特科技`,
        badges: badges.length ? badges : undefined,
        icon: <TechThumb pic={tech.pic} />,
        dataAttrs: { 'data-tech': String(tech.id) },
      });
    }
    if (unavailableCivTech) {
      options.push({
        value: String(targetId),
        label: unavailableCivTech.zh,
        en: unavailableCivTech.en,
        py: unavailableCivTech.py,
        pyi: unavailableCivTech.pyi,
        keywords: TECH_AKA[targetId],
        group: '文明独特',
        disabled: true,
        disabledNote: '当前不可用',
        badges: [{ text: '当前不可用', tone: 'muted' }],
        icon: <TechThumb pic={unavailableCivTech.pic} dimmed />,
        dataAttrs: { 'data-tech': String(targetId) },
      });
    }
  }

  let fallback: EntityOptionFallback | undefined;
  if (isUnknownTarget) {
    fallback = {
      label: `无效科技：${targetId}`,
      icon: <TechThumb pic={null} invalid />,
      badges: [{ text: '无效科技', tone: 'bad' }],
      statusText: '当前不可用',
      invalid: true,
    };
  } else if (unavailableCivTech) {
    fallback = {
      label: unavailableCivTech.zh,
      icon: <TechThumb pic={unavailableCivTech.pic} dimmed />,
      badges: [{ text: '当前不可用', tone: 'muted' }],
      statusText: '当前不可用',
    };
  }

  return { options, fallback };
}
