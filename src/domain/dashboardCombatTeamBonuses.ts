/** Full 56-civ team bonus taxonomy supporting solo and team scopes (issue 2643). */
import type { BonusLevel } from './bonusUsage';
import { civBonuses, parseAges, type CivBonusEnt } from './civBonus';
import type { Civ } from './types';

export type TeamBonusCategory = 'trade' | 'speed' | 'unlock' | 'combat' | 'eco' | 'vision';
export type TeamBonusCategoryFilter = 'all' | TeamBonusCategory;
export type TeamBonusScope = 'all' | 'solo' | 'team-trade' | 'shared-unit';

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
  readonly isTradeOnly: boolean;
  readonly isTradeRelated: boolean;
  readonly isSharedUnit: boolean;
  readonly bonusLevel: BonusLevel | null;
  readonly bonusLevelLabel: string;
  readonly bonus: CivBonusEnt;
  readonly bonusHref: string;
  readonly civHref: string;
}

export interface TeamBonusCatalog {
  readonly rows: readonly TeamBonusHighlight[];
  readonly totalCivs: number;
  readonly countsByCategory: Readonly<Record<TeamBonusCategory, number>>;
  readonly countsByScope: Readonly<Record<TeamBonusScope, number>>;
  readonly countsByLevel: Readonly<Record<BonusLevel, number>>;
  readonly waterCount: number;
  readonly agePrereqCount: number;
  readonly compoundVisionCount: number;
  readonly tradeOnlyCivs: readonly { readonly civEn: string; readonly civZh: string; readonly civHref: string }[];
}

export interface TeamBonusFilter {
  readonly category?: TeamBonusCategoryFilter;
  readonly scope?: TeamBonusScope;
  readonly waterOnly?: boolean;
  readonly ageOnly?: boolean;
  readonly query?: string;
}

export const TEAM_BONUS_CATEGORY_LABELS: Readonly<Record<TeamBonusCategory, string>> = Object.freeze({
  trade: '商路与市场',
  speed: '产兵与科研提速',
  unlock: '特色兵种与升级解锁',
  combat: '战斗、克制与抗性',
  eco: '经济、圣物与基建红利',
  vision: '侦察与视野优势',
});

export const TEAM_BONUS_SCOPE_LABELS: Readonly<Record<TeamBonusScope, string>> = Object.freeze({
  all: '全部场景',
  solo: '单挑也生效',
  'team-trade': '团战商路',
  'shared-unit': '共享兵种/科技',
});

export const TEAM_BONUS_LEVEL_LABELS: Readonly<Record<BonusLevel, string>> = Object.freeze({ all: '已计入', part: '部分计入', none: '仅文本' });

const CATEGORY_ORDER: readonly TeamBonusCategory[] = Object.freeze(['trade', 'speed', 'unlock', 'combat', 'eco', 'vision']);
const LEVEL_ORDER: Readonly<Record<BonusLevel, number>> = Object.freeze({ all: 0, part: 1, none: 2 });

export const isTradeOnlyTeamBonus = (tbEn: string): boolean => /\bTrade Units?\b/i.test(tbEn);
export const isTradeRelatedTeamBonus = (tbEn: string): boolean => isTradeOnlyTeamBonus(tbEn) || /\bMarkets?\b/i.test(tbEn);

export function classifyTeamBonus(tbEn: string): TeamBonusCategory {
  if (isTradeRelatedTeamBonus(tbEn)) return 'trade';
  if (/\bavailable\b/i.test(tbEn)) return 'unlock';
  if (/\b(?:train|research)\b.*\bfaster\b/i.test(tbEn) || (/\bwork\b.*\bfaster\b/i.test(tbEn) && !/\bRepairers?\b/i.test(tbEn))) return 'speed';
  if (/\bline of sight\b/i.test(tbEn) && !/\bcost\b/i.test(tbEn)) return 'vision';
  if (/\b(?:attack|range|HP|heal|resistant|conversion)\b/i.test(tbEn)) return 'combat';
  return 'eco';
}

const waterTagged = (tbEn: string): boolean =>
  /\b(?:docks?|ships?|warships?|galleys?|fire ships?|longboats?|caravel|dromon|lou chuan|fishing ships?|fish traps?)\b/i.test(tbEn);

const agePrereq = (ages: readonly number[] | null): TeamBonusHighlight['agePrereq'] =>
  !ages ? 'none' : ages.length === 2 && ages[0] === 3 && ages[1] === 4 ? 'castle+' : ages.length === 1 && ages[0] === 4 ? 'imperial' : 'none';

export function orderTeamBonusHighlights(rows: readonly TeamBonusHighlight[]): TeamBonusHighlight[] {
  const byCategory = new Map<TeamBonusCategory, TeamBonusHighlight[]>(
    CATEGORY_ORDER.map((c) => [
      c,
      rows.filter((r) => r.category === c).sort((a, b) => {
        const la = a.bonusLevel ? LEVEL_ORDER[a.bonusLevel] : 3;
        const lb = b.bonusLevel ? LEVEL_ORDER[b.bonusLevel] : 3;
        return la - lb || a.civEn.localeCompare(b.civEn);
      }),
    ]),
  );
  const out: TeamBonusHighlight[] = [];
  for (let round = 0; out.length < rows.length; round++) {
    let added = false;
    for (const c of CATEGORY_ORDER) {
      const row = byCategory.get(c)?.[round];
      if (row) { out.push(row); added = true; }
    }
    if (!added) break;
  }
  return out;
}

export function computeTeamBonusHighlights(
  civList: readonly Civ[],
  resolveLevel: (bonus: CivBonusEnt) => BonusLevel | null,
  levelState: 'loading' | 'ready' | 'unavailable' = 'ready',
): TeamBonusCatalog {
  const rows: TeamBonusHighlight[] = [];
  for (const civ of civList) {
    const ent = civBonuses(civ).find((b) => b.team);
    if (!ent) continue;
    const category = classifyTeamBonus(civ.tbEn);
    const prereq = agePrereq(ent.ages ?? parseAges(civ.tbEn));
    const level = levelState === 'ready' ? resolveLevel(ent) : null;
    const tradeOnly = isTradeOnlyTeamBonus(civ.tbEn);
    const tradeRelated = isTradeRelatedTeamBonus(civ.tbEn);
    const sharedUnit = category === 'unlock';
    rows.push({
      civEn: civ.en,
      civZh: civ.zh,
      tbZh: civ.tb,
      tbEn: civ.tbEn,
      category,
      categoryLabel: TEAM_BONUS_CATEGORY_LABELS[category],
      agePrereq: prereq,
      ageLabel: prereq === 'castle+' ? '城堡+' : prereq === 'imperial' ? '帝王' : null,
      hasWaterMapTag: waterTagged(civ.tbEn),
      hasCompoundVisionTag: category !== 'vision' && /\bline of sight\b/i.test(civ.tbEn),
      isTradeOnly: tradeOnly,
      isTradeRelated: tradeRelated,
      isSharedUnit: sharedUnit,
      bonusLevel: level,
      bonusLevelLabel: level ? TEAM_BONUS_LEVEL_LABELS[level] : levelState === 'loading' ? '计入状态加载中' : '计入状态暂不可用',
      bonus: ent,
      bonusHref: `/civ/${civ.en}/bonus/team`,
      civHref: `/civ/${civ.en}`,
    });
  }
  return {
    rows: orderTeamBonusHighlights(rows),
    totalCivs: civList.length,
    countsByCategory: Object.fromEntries(CATEGORY_ORDER.map((c) => [c, rows.filter((r) => r.category === c).length])) as Record<TeamBonusCategory, number>,
    countsByScope: {
      all: rows.length,
      solo: rows.filter((r) => !r.isTradeOnly).length,
      'team-trade': rows.filter((r) => r.isTradeRelated).length,
      'shared-unit': rows.filter((r) => r.isSharedUnit).length,
    },
    countsByLevel: {
      all: rows.filter((r) => r.bonusLevel === 'all').length,
      part: rows.filter((r) => r.bonusLevel === 'part').length,
      none: rows.filter((r) => r.bonusLevel === 'none').length,
    },
    waterCount: rows.filter((r) => r.hasWaterMapTag).length,
    agePrereqCount: rows.filter((r) => r.agePrereq !== 'none').length,
    compoundVisionCount: rows.filter((r) => r.hasCompoundVisionTag).length,
    tradeOnlyCivs: rows.filter((r) => r.isTradeOnly).map((r) => ({ civEn: r.civEn, civZh: r.civZh, civHref: r.civHref })),
  };
}

export function filterTeamBonusHighlights(rows: readonly TeamBonusHighlight[], filter: TeamBonusFilter): TeamBonusHighlight[] {
  const query = (filter.query ?? '').trim().toLocaleLowerCase('zh-Hans-CN');
  return rows.filter((row) => {
    if (filter.category && filter.category !== 'all' && row.category !== filter.category) return false;
    if (filter.scope === 'solo' && row.isTradeOnly) return false;
    if (filter.scope === 'team-trade' && !row.isTradeRelated) return false;
    if (filter.scope === 'shared-unit' && !row.isSharedUnit) return false;
    if (filter.waterOnly && !row.hasWaterMapTag) return false;
    if (filter.ageOnly && row.agePrereq === 'none') return false;
    if (!query) return true;
    const tags = [
      row.categoryLabel,
      row.ageLabel ?? '',
      row.hasWaterMapTag ? '水图' : '',
      row.hasCompoundVisionTag ? '视野 复合视野' : '',
      row.isTradeOnly ? '纯贸易 团战' : row.isTradeRelated ? '商路 市场' : '',
      row.isSharedUnit ? '共享兵种 共享单位' : '',
      row.bonusLevelLabel,
    ].join(' ');
    return `${row.civZh} ${row.civEn} ${row.tbZh} ${row.tbEn} ${tags}`.toLocaleLowerCase('zh-Hans-CN').includes(query);
  });
}
