import { civBonuses, parseAges, type CivBonusEnt } from './civBonus';
import type { BonusLevel } from './bonusUsage';
import type { Civ } from './types';

export type TeamBonusCategory = 'speed' | 'unlock' | 'combat' | 'eco' | 'vision';

export interface TeamBonusHighlight {
  readonly civEn: string;
  readonly civZh: string;
  readonly tbZh: string;
  readonly tbEn: string;
  readonly category: TeamBonusCategory;
  readonly categoryLabel: string;
  readonly agePrereq: 'none' | 'castle+' | 'imperial';
  readonly ageLabel: string | null;
  readonly hasWaterMapTag: boolean;
  readonly hasCompoundVisionTag: boolean;
  readonly bonusLevel: BonusLevel;
  readonly bonusLevelLabel: string;
  readonly bonus: CivBonusEnt;
  readonly bonusHref: string;
  readonly civHref: string;
}

export interface ExcludedTradeTeamBonus {
  readonly civEn: string;
  readonly civZh: string;
  readonly tbZh: string;
  readonly tbEn: string;
  readonly civHref: string;
}

export interface TeamBonusCatalog {
  readonly rows: readonly TeamBonusHighlight[];
  readonly excluded: readonly ExcludedTradeTeamBonus[];
  readonly totalKept: number;
  readonly totalCivs: number;
  readonly countsByCategory: Readonly<Record<TeamBonusCategory, number>>;
  readonly countsByLevel: Readonly<Record<BonusLevel, number>>;
  readonly waterCount: number;
  readonly agePrereqCount: number;
  readonly compoundVisionCount: number;
}

export type TeamBonusCategoryFilter = 'all' | TeamBonusCategory;

export interface TeamBonusFilter {
  readonly category?: TeamBonusCategoryFilter;
  readonly waterOnly?: boolean;
  readonly ageOnly?: boolean;
  readonly query?: string;
}

export const TEAM_BONUS_CATEGORY_LABELS: Readonly<Record<TeamBonusCategory, string>> = Object.freeze({
  speed: '产兵与科研提速',
  unlock: '特色兵种与升级解锁',
  combat: '战斗、克制与抗性',
  eco: '经济、圣物与基建红利',
  vision: '侦察与视野优势',
});

export const TEAM_BONUS_LEVEL_LABELS: Readonly<Record<BonusLevel, string>> = Object.freeze({
  all: '已计入',
  part: '部分计入',
  none: '仅文本',
});

const CATEGORY_ORDER: readonly TeamBonusCategory[] = Object.freeze(['speed', 'unlock', 'combat', 'eco', 'vision']);
const LEVEL_ORDER: Readonly<Record<BonusLevel, number>> = Object.freeze({ all: 0, part: 1, none: 2 });

export function isTradeOnlyTeamBonus(tbEn: string): boolean {
  return /\bTrade Units?\b/i.test(tbEn);
}

export function classifyTeamBonus1v1(tbEn: string): TeamBonusCategory {
  if (/\bavailable\b/i.test(tbEn)) return 'unlock';
  if (/\b(?:train|research)\b.*\bfaster\b/i.test(tbEn) || (/\bwork\b.*\bfaster\b/i.test(tbEn) && !/\bRepairers?\b/i.test(tbEn))) return 'speed';
  if (/\bline of sight\b/i.test(tbEn) && !/\bcost\b/i.test(tbEn)) return 'vision';
  if (/\b(?:attack|range|HP|heal|resistant|conversion)\b/i.test(tbEn)) return 'combat';
  return 'eco';
}

function waterTagged(tbEn: string): boolean {
  return /\b(?:docks?|ships?|warships?|galleys?|fire ships?|longboats?|caravel|dromon|lou chuan|fishing ships?|fish traps?)\b/i.test(tbEn);
}

function agePrereq(ages: readonly number[] | null): TeamBonusHighlight['agePrereq'] {
  if (!ages) return 'none';
  if (ages.length === 2 && ages[0] === 3 && ages[1] === 4) return 'castle+';
  if (ages.length === 1 && ages[0] === 4) return 'imperial';
  return 'none';
}

function ageLabelOf(kind: TeamBonusHighlight['agePrereq']): string | null {
  if (kind === 'castle+') return '城堡+';
  if (kind === 'imperial') return '帝王';
  return null;
}

function compareRows(a: TeamBonusHighlight, b: TeamBonusHighlight): number {
  return LEVEL_ORDER[a.bonusLevel] - LEVEL_ORDER[b.bonusLevel] || a.civEn.localeCompare(b.civEn);
}

export function orderTeamBonusHighlights(rows: readonly TeamBonusHighlight[]): TeamBonusHighlight[] {
  const byCategory = new Map<TeamBonusCategory, TeamBonusHighlight[]>();
  for (const category of CATEGORY_ORDER) byCategory.set(category, rows.filter((row) => row.category === category).sort(compareRows));
  const out: TeamBonusHighlight[] = [];
  for (let round = 0; out.length < rows.length && round < rows.length; round++) {
    let added = false;
    for (const category of CATEGORY_ORDER) {
      const row = byCategory.get(category)?.[round];
      if (row) {
        out.push(row);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}

export function computeTeamBonusHighlights(civList: readonly Civ[], resolveLevel: (bonus: CivBonusEnt) => BonusLevel): TeamBonusCatalog {
  const rows: TeamBonusHighlight[] = [];
  const excluded: ExcludedTradeTeamBonus[] = [];
  for (const civ of civList) {
    if (isTradeOnlyTeamBonus(civ.tbEn)) {
      excluded.push({ civEn: civ.en, civZh: civ.zh, tbZh: civ.tb, tbEn: civ.tbEn, civHref: `/civ/${civ.en}` });
      continue;
    }
    const ent = civBonuses(civ).find((bonus) => bonus.team);
    if (!ent) continue;
    const category = classifyTeamBonus1v1(civ.tbEn);
    const ages = ent.ages ?? parseAges(civ.tbEn);
    const prereq = agePrereq(ages);
    const level = resolveLevel(ent);
    rows.push({
      civEn: civ.en,
      civZh: civ.zh,
      tbZh: civ.tb,
      tbEn: civ.tbEn,
      category,
      categoryLabel: TEAM_BONUS_CATEGORY_LABELS[category],
      agePrereq: prereq,
      ageLabel: ageLabelOf(prereq),
      hasWaterMapTag: waterTagged(civ.tbEn),
      hasCompoundVisionTag: category !== 'vision' && /\bline of sight\b/i.test(civ.tbEn),
      bonusLevel: level,
      bonusLevelLabel: TEAM_BONUS_LEVEL_LABELS[level],
      bonus: ent,
      bonusHref: `/civ/${civ.en}/bonus/team`,
      civHref: `/civ/${civ.en}`,
    });
  }
  const ordered = orderTeamBonusHighlights(rows);
  const countsByCategory = Object.fromEntries(CATEGORY_ORDER.map((category) => [category, rows.filter((row) => row.category === category).length])) as Record<TeamBonusCategory, number>;
  const countsByLevel: Record<BonusLevel, number> = {
    all: rows.filter((row) => row.bonusLevel === 'all').length,
    part: rows.filter((row) => row.bonusLevel === 'part').length,
    none: rows.filter((row) => row.bonusLevel === 'none').length,
  };
  return {
    rows: ordered,
    excluded,
    totalKept: rows.length,
    totalCivs: civList.length,
    countsByCategory,
    countsByLevel,
    waterCount: rows.filter((row) => row.hasWaterMapTag).length,
    agePrereqCount: rows.filter((row) => row.agePrereq !== 'none').length,
    compoundVisionCount: rows.filter((row) => row.hasCompoundVisionTag).length,
  };
}

function normalizedQuery(query: string | undefined): string {
  return (query ?? '').trim().toLocaleLowerCase('zh-Hans-CN');
}

export function filterTeamBonusHighlights(rows: readonly TeamBonusHighlight[], filter: TeamBonusFilter): TeamBonusHighlight[] {
  const query = normalizedQuery(filter.query);
  return rows.filter((row) => {
    if (filter.category && filter.category !== 'all' && row.category !== filter.category) return false;
    if (filter.waterOnly && !row.hasWaterMapTag) return false;
    if (filter.ageOnly && row.agePrereq === 'none') return false;
    if (!query) return true;
    const tags = [row.categoryLabel, row.ageLabel ?? '', row.hasWaterMapTag ? '水图' : '', row.hasCompoundVisionTag ? '视野 复合视野' : '', row.bonusLevelLabel].join(' ');
    const haystack = `${row.civZh} ${row.civEn} ${row.tbZh} ${row.tbEn} ${tags}`.toLocaleLowerCase('zh-Hans-CN');
    return haystack.includes(query);
  });
}
