import { ECO } from '../../../data/eco';
import { civByEn } from '../../../data';
import { AGE_ZH } from '../../../domain/ratings';
import { norm } from '../../../domain/searchText';
import { browseAffected, browseGroupCount, effectClause, type TechEffectEntry } from '../../../domain/techDetailView';
import type { Families, LineEntry } from '../../../domain/family';
import type { Building, Tech, Unit } from '../../../domain/types';
import { techEffectText } from '../techEffectText';
import { TECH_GROUP_SLUGS, TECH_GROUP_TO_ZH, TECH_ZH_TO_GROUP, type TechGroupSlug, type TechTargetRef } from './techDetailQuery';

export const SPIES_TECH_ID = 408;
export const REDEMPTION_TECH_ID = 316;
export const WHEELBARROW_TECH_ID = 213;
export const HAND_CART_TECH_ID = 249;
export const BLOODLINES_TECH_ID = 435;
export const THUMB_RING_TECH_ID = 437;

export const AGE_UP_LABELS: Readonly<Record<number, string>> = {
  101: '黑暗升封建',
  102: '封建升城堡',
  103: '城堡升帝王',
};

export function techAgeTagLabel(tech: Pick<Tech, 'id' | 'age'>): string {
  return AGE_UP_LABELS[tech.id] ?? AGE_ZH[tech.age] ?? String(tech.age);
}

export function uniqueValidCivs(techCivs: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const en of techCivs) {
    if (seen.has(en)) continue;
    if (!civByEn(en)) continue;
    seen.add(en);
    out.push(en);
  }
  return out;
}

export interface TechHeroHighlight {
  readonly label: string;
  readonly value: string;
}

export function buildTechHeroHighlight(tech: Tech, entries: readonly TechEffectEntry[], validCivCount: number, totalCivCount: number): TechHeroHighlight {
  if (tech.id === BLOODLINES_TECH_ID) return { label: '核心效果', value: '生命值 +20' };
  if (tech.id === WHEELBARROW_TECH_ID || tech.id === HAND_CART_TECH_ID) return { label: '核心效果', value: '移速 ×1.10' };
  if (entries.length === 1 && entries[0]!.kind === 'base' && entries[0]!.parts.length === 1 && tech.id !== THUMB_RING_TECH_ID) {
    return { label: '核心效果', value: techEffectText(tech.id, entries[0]!.parts[0]!.text) };
  }
  return { label: '目录覆盖', value: `文明 ${validCivCount}/${totalCivCount}` };
}

function buildStructuredTechHeroShortEffect(tech: Tech, entries: readonly TechEffectEntry[]): string {
  if (tech.id === BLOODLINES_TECH_ID) return '骑乘单位生命值 +20。';
  if (tech.id === WHEELBARROW_TECH_ID || tech.id === HAND_CART_TECH_ID) return '村民与骡车移速 ×1.10；另有村民运载量提升说明。';
  if (entries.length === 1 && entries[0]!.kind === 'base' && tech.id !== THUMB_RING_TECH_ID) {
    const clause = effectClause(entries[0]!.parts, (text) => techEffectText(tech.id, text));
    if (clause && clause.length <= 42) return `${clause}。`;
  }
  return '';
}

export function normalizeTechHeroDescription(text: string): string {
  return text
    .split('\n')
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type TechHeroEffectKind = 'structured' | 'description' | 'approximate' | 'boundary';

export interface TechHeroEffectLead {
  readonly kind: TechHeroEffectKind;
  readonly badge: string;
  readonly text: string;
}

export function buildTechHeroEffectLead(tech: Tech, entries: readonly TechEffectEntry[]): TechHeroEffectLead {
  const structured = buildStructuredTechHeroShortEffect(tech, entries);
  if (structured) return { kind: 'structured', badge: '结构化效果', text: structured };
  if (tech.id === SPIES_TECH_ID) {
    return {
      kind: 'boundary',
      badge: '游戏说明 · 资料边界',
      text: '间谍按敌方村民人数计费，叛徒按模式单独计费。当前版本的游戏说明不完整。',
    };
  }
  const text = normalizeTechHeroDescription(tech.desc);
  if (tech.id === THUMB_RING_TECH_ID) {
    return {
      kind: 'approximate',
      badge: '游戏内说明（近似）',
      text: `${text} 精确攻击间隔以「效果与依据」中的系数为准。`,
    };
  }
  return { kind: 'description', badge: '游戏说明', text };
}

export function buildTechHeroShortEffect(tech: Tech, entries: readonly TechEffectEntry[]): string {
  return buildTechHeroEffectLead(tech, entries).text;
}

export interface TechEffectHighlightTile {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

function parseSinglePartHighlight(rawText: string): { attr: string; change: string } | null {
  const addMatch = /^(\S+)\s+([+-]\d+(?:\.\d+)?)(%?)$/.exec(rawText.trim());
  if (addMatch) {
    const attr = addMatch[1]!;
    const num = addMatch[2]!;
    const unit = addMatch[3]!;
    const opLabel = num.startsWith('-') ? '减法' : '加法';
    const suffix = unit ? '' : attr === '生命值' || attr === '攻击' ? ' 点' : '';
    return { attr, change: `${opLabel} ${num}${unit}${suffix}` };
  }
  const mulMatch = /^(\S+)\s+×(\d+(?:\.\d+)?)$/.exec(rawText.trim());
  if (mulMatch) {
    return { attr: mulMatch[1]!, change: `倍率 ×${mulMatch[2]!}` };
  }
  return null;
}

export function buildTechEffectHighlights(
  tech: Tech,
  entries: readonly TechEffectEntry[],
  allGroupCount: number,
  scopeGroupCount: number | null,
  civZh: string | null,
): TechEffectHighlightTile[] {
  if (entries.length !== 1 || entries[0]!.kind !== 'base' || entries[0]!.parts.length !== 1 || tech.id === THUMB_RING_TECH_ID) {
    return [];
  }
  const raw = techEffectText(tech.id, entries[0]!.parts[0]!.text);
  const parsed = parseSinglePartHighlight(raw);
  if (!parsed) return [];
  const scopeLabel = tech.id === BLOODLINES_TECH_ID ? '骑乘单位' : '作用对象';
  const scopeValue = civZh && scopeGroupCount !== null ? `${civZh} ${scopeGroupCount} 组 / 全目录 ${allGroupCount} 组` : `全目录 ${allGroupCount} 组`;
  return [
    { key: 'attr', label: '作用属性', value: parsed.attr },
    { key: 'op', label: '修改方式', value: parsed.change },
    { key: 'scope', label: scopeLabel, value: scopeValue },
  ];
}

export function buildWheelbarrowCarryNote(techId: number): string | null {
  if (techId !== WHEELBARROW_TECH_ID && techId !== HAND_CART_TECH_ID) return null;
  const ecoRec = ECO.ecoTechs?.[String(techId)];
  const carryFx = ecoRec?.effects.find((item) => item.kind === 'attr' && item.attr === 'carry' && typeof item.v === 'number');
  if (!carryFx || typeof carryFx.v !== 'number') return null;
  const descPct = techId === WHEELBARROW_TECH_ID ? '+25%' : '+50%';
  return `村民运载量在游戏说明中为 ${descPct}，经济数据倍率为 ${carryFx.v}。两者口径不同，均不用于骡车。`;
}

export function techZhByEn(techs: readonly Tech[], en: string): string {
  return techs.find((item) => item.en === en)?.zh ?? en;
}

export interface TechEffectRulePresentation {
  readonly scopeLabel: string;
  readonly buildingNames: readonly string[];
  readonly groupCount: number;
  readonly effectParts: readonly string[];
  readonly effectClause: string;
  readonly isCombo: boolean;
  readonly reqNames: readonly string[];
}

export function describeTechEffectRule(input: {
  readonly tech: Pick<Tech, 'id' | 'en'>;
  readonly entry: TechEffectEntry;
  readonly units: Unit[];
  readonly unitById: Record<number, Unit>;
  readonly fam: Families;
  readonly techs: readonly Tech[];
}): TechEffectRulePresentation {
  const { tech, entry, units, unitById, fam, techs } = input;
  const view = browseAffected(entry.units, entry.buildings, units, unitById, fam);
  const groupCount = browseGroupCount(view);
  const scopeNames = [...view.groups.map((g) => g.name), ...(view.buildings.length > 0 ? ['建筑'] : [])];
  const buildingNames = view.buildings.length >= 1 && view.buildings.length <= 2 ? view.buildings.map((b) => b.zh) : [];
  const selfOnlyCombo = entry.kind === 'combo' && entry.req.length > 0 && entry.req.every((en) => en === tech.en);
  const isCombo = entry.kind === 'combo' && !selfOnlyCombo;
  const reqNames = isCombo ? entry.req.map((en) => techZhByEn(techs, en)) : [];
  const effectParts = entry.parts.map((part) => techEffectText(tech.id, part.text));
  return {
    scopeLabel: scopeNames.join('、'),
    buildingNames,
    groupCount,
    effectParts,
    effectClause: effectParts.join('、'),
    isCombo,
    reqNames,
  };
}

export function formatRuleEffectLabel(tech: Tech, entry: TechEffectEntry, techs: readonly Tech[]): string {
  if (tech.id === WHEELBARROW_TECH_ID || tech.id === HAND_CART_TECH_ID) {
    const onlySpeed = entry.parts.length === 1 && entry.parts[0]!.text.includes('移动速度 +10%');
    if (onlySpeed) return '移速 ×1.10';
  }
  const clause = effectClause(entry.parts, (text) => techEffectText(tech.id, text));
  const selfOnlyCombo = entry.kind === 'combo' && entry.req.length > 0 && entry.req.every((en) => en === tech.en);
  if (entry.kind === 'combo' && !selfOnlyCombo) {
    return `需要${entry.req.map((en) => techZhByEn(techs, en)).join('、')}：${clause}`;
  }
  return clause;
}

export interface AffectedUnitTier {
  readonly unit: Unit;
  readonly matched: boolean;
  readonly disambiguator: string;
}

export interface AffectedRowItem {
  readonly rowKey: string;
  readonly ruleId: string;
  readonly ruleKind: 'base' | 'combo';
  readonly ruleReq: readonly string[];
  readonly effectLabel: string;
  readonly groupSlug: TechGroupSlug;
  readonly groupZh: string;
  readonly kind: 'unit-line' | 'building';
  readonly line?: LineEntry;
  readonly tiers?: readonly AffectedUnitTier[];
  readonly primaryUnit?: Unit;
  readonly primaryDisambiguator?: string;
  readonly building?: Building;
  readonly targetIds: readonly string[];
  readonly matchedTierId: string | null;
}

export interface BuiltAffectedList {
  readonly rows: readonly AffectedRowItem[];
  readonly totalScopeGroups: number;
  readonly availableGroups: readonly TechGroupSlug[];
}

function unitMatchesQuery(unit: Unit, qNorm: string): boolean {
  if (!qNorm) return true;
  return norm(unit.zh).includes(qNorm) || norm(unit.en).includes(qNorm);
}

function buildingMatchesQuery(building: Building, qNorm: string): boolean {
  if (!qNorm) return true;
  return norm(building.zh).includes(qNorm) || norm(building.en).includes(qNorm);
}

function buildUnitDisambiguator(unit: Unit, duplicateNames: ReadonlySet<string>): string {
  if (!duplicateNames.has(unit.zh)) return '';
  const age = AGE_ZH[unit.age] ?? '';
  if (unit.civs.length === 1) {
    const civZh = civByEn(unit.civs[0]!)?.zh ?? unit.civs[0]!;
    return `${civZh} · ${age}`;
  }
  return age ? `${age} · ${unit.en}` : unit.en;
}

export function buildAffectedList(input: {
  readonly tech: Tech;
  readonly entries: readonly TechEffectEntry[];
  readonly units: Unit[];
  readonly unitById: Record<number, Unit>;
  readonly fam: Families;
  readonly techs: readonly Tech[];
  readonly group: TechGroupSlug | null;
  readonly query: string;
  readonly selectedTarget: TechTargetRef | null;
}): BuiltAffectedList {
  const { tech, entries, units, unitById, fam, techs, group, query, selectedTarget } = input;
  const qNorm = norm(query);

  const allRawRows: AffectedRowItem[] = [];
  const presentGroupSet = new Set<TechGroupSlug>();
  const nameCounts = new Map<string, number>();

  for (const entry of entries) {
    const view = browseAffected(entry.units, entry.buildings, units, unitById, fam);
    for (const grp of view.groups) {
      for (const line of grp.lines) {
        for (const m of line.members) {
          nameCounts.set(m.u.zh, (nameCounts.get(m.u.zh) ?? 0) + 1);
        }
      }
    }
    for (const b of view.buildings) {
      nameCounts.set(b.zh, (nameCounts.get(b.zh) ?? 0) + 1);
    }
  }
  const duplicateNames = new Set([...nameCounts.entries()].filter(([, n]) => n > 1).map(([name]) => name));

  for (const entry of entries) {
    const view = browseAffected(entry.units, entry.buildings, units, unitById, fam);
    const effectLabel = formatRuleEffectLabel(tech, entry, techs);

    for (const grp of view.groups) {
      const slug = TECH_ZH_TO_GROUP[grp.name] ?? 'other';
      presentGroupSet.add(slug);
      for (const line of grp.lines) {
        const tiers: AffectedUnitTier[] = line.members.map((m) => ({
          unit: m.u,
          matched: qNorm ? unitMatchesQuery(m.u, qNorm) : false,
          disambiguator: buildUnitDisambiguator(m.u, duplicateNames),
        }));
        const selectedMember = selectedTarget?.kind === 'u' ? tiers.find((t) => t.unit.id === selectedTarget.id) : undefined;
        const matchedMember = qNorm ? tiers.find((t) => t.matched) : undefined;
        const primaryTier = selectedMember ?? matchedMember ?? tiers[0]!;
        const lineId = line.members.map((m) => m.u.id).join('-');
        allRawRows.push({
          rowKey: `${entry.id}:u:${lineId}`,
          ruleId: entry.id,
          ruleKind: entry.kind,
          ruleReq: entry.req,
          effectLabel,
          groupSlug: slug,
          groupZh: TECH_GROUP_TO_ZH[slug],
          kind: 'unit-line',
          line,
          tiers,
          primaryUnit: primaryTier.unit,
          primaryDisambiguator: primaryTier.disambiguator,
          targetIds: tiers.map((t) => `u${t.unit.id}`),
          matchedTierId: matchedMember ? `u${matchedMember.unit.id}` : null,
        });
      }
    }

    if (view.buildings.length > 0) {
      presentGroupSet.add('building');
      for (const building of view.buildings) {
        allRawRows.push({
          rowKey: `${entry.id}:b:${building.id}`,
          ruleId: entry.id,
          ruleKind: entry.kind,
          ruleReq: entry.req,
          effectLabel,
          groupSlug: 'building',
          groupZh: '建筑',
          kind: 'building',
          building,
          targetIds: [`b${building.id}`],
          matchedTierId: qNorm && buildingMatchesQuery(building, qNorm) ? `b${building.id}` : null,
        });
      }
    }
  }

  const availableGroups = TECH_GROUP_SLUGS.filter((slug) => presentGroupSet.has(slug) || slug === group);
  const filteredRows = allRawRows.filter((row) => {
    if (group && row.groupSlug !== group) return false;
    if (!qNorm) return true;
    if (row.kind === 'building') return buildingMatchesQuery(row.building!, qNorm);
    return row.tiers!.some((t) => t.matched);
  });

  return {
    rows: filteredRows,
    totalScopeGroups: allRawRows.length,
    availableGroups,
  };
}

/** 从跨规则池中唯一匹配目标所在规则：优先命中用户点击的 activeRuleId，找不到再回退首个含该目标的规则。 */
export function resolveTargetEntry(
  pool: readonly TechEffectEntry[],
  selectedTarget: TechTargetRef | null,
  activeRuleId: string | null,
): TechEffectEntry | null {
  if (!selectedTarget) return null;
  const matchesTarget = (entry: TechEffectEntry) =>
    selectedTarget.kind === 'u' ? entry.units.some((u) => u.id === selectedTarget.id) : entry.buildings.some((b) => b.id === selectedTarget.id);
  if (activeRuleId) {
    const exact = pool.find((entry) => entry.id === activeRuleId && matchesTarget(entry));
    if (exact) return exact;
  }
  return pool.find(matchesTarget) ?? null;
}

/** 唯一选中单行 rowKey：跨规则含同一目标时，优先命中 activeRuleId，否则仅落于首个匹配行。 */
export function resolveSelectedAffectedRowKey(
  rows: readonly AffectedRowItem[],
  selectedTarget: TechTargetRef | null,
  activeRuleId: string | null,
): string | null {
  if (!selectedTarget) return null;
  if (activeRuleId) {
    const exact = rows.find((row) => row.ruleId === activeRuleId && row.targetIds.includes(selectedTarget.raw));
    if (exact) return exact.rowKey;
  }
  return rows.find((row) => row.targetIds.includes(selectedTarget.raw))?.rowKey ?? null;
}
