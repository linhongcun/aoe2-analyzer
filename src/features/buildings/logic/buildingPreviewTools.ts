import type { Core } from '../../../data';
import { rowMembership, unitRowAvailability } from '../../../domain/buildingDetailView';
import {
  DEFAULT_CONSTRUCTION,
  calculateConstruction,
  constructionBuildingAge,
  encodeConstruction,
} from '../../../domain/construction';
import { TOWN_CENTER_ID } from '../../../domain/gameIds';
import { resolveBuildingHealingHandoff } from '../../../domain/garrisonHealing';
import { hasGarrisonHealing } from '../../../domain/garrisonHealingData';
import { AGE_ZH } from '../../../domain/ratings';
import { SIEGE_DEFAULT_UNIT_ID, siegeBuildingEntryVerified } from '../../../domain/siege';
import type { Trees } from '../../../domain/types';
import { trainingAtBuilding } from '../../../domain/unitTrainingSites';
import { parsePreviewAge, resolvePreviewCiv, summarizePreviewNames } from '../../../shared/utils/entityPreviewShared';
import type { BuildingCatalogEntry } from './buildingCatalog';

export const FISH_TRAP_BUILDING_ID = 199;

export type TownCenterChoice = 'first' | 'extra' | null;

export interface BuildingPreviewToolsInput {
  entry: BuildingCatalogEntry;
  core: Core;
  trees: Trees | null;
  treesError: boolean;
  pickedCiv: string;
  pickedAge: string;
  tcChoice: TownCenterChoice;
}

export interface BuildingRosterSummary {
  title: string;
  namesText: string;
  allHref: string | null;
  emptyText: string;
  showUncheckedNote: boolean;
}

export interface BuildingConstructionToolState {
  isFishTrap: boolean;
  needsTcChoice: boolean;
  ready: boolean;
  summary: string;
  href: string | null;
  note: string;
}

export interface BuildingHealingToolState {
  supported: boolean;
  ready: boolean;
  summary: string;
  href: string | null;
  note: string;
}

export interface BuildingSiegeToolState {
  supported: boolean;
  href: string | null;
  summary: string;
}

export interface BuildingPreviewToolsResult {
  effectiveCiv: string;
  civLocked: boolean;
  civBadge: string;
  effectiveAge: number;
  minAge: number;
  guidanceNote: string;
  productionRoster: BuildingRosterSummary;
  researchRoster: BuildingRosterSummary;
  construction: BuildingConstructionToolState;
  simulatorHref: string;
  siege: BuildingSiegeToolState;
  healing: BuildingHealingToolState;
}

const constructionFail = (
  note: string,
  opts?: { isFishTrap?: boolean; needsTcChoice?: boolean },
): BuildingConstructionToolState => ({
  isFishTrap: Boolean(opts?.isFishTrap),
  needsTcChoice: Boolean(opts?.needsTcChoice),
  ready: false,
  summary: '',
  href: null,
  note,
});

export function evaluateBuildingPreviewTools(input: BuildingPreviewToolsInput): BuildingPreviewToolsResult {
  const { entry, core, trees, treesError, pickedCiv, pickedAge, tcChoice } = input;
  const { b, prodUnits, researchTechs } = entry;

  const { effectiveCiv, civLocked, civZh, civBadge } = resolvePreviewCiv(b.civs, { pickedCiv });
  const minAge = effectiveCiv && trees ? constructionBuildingAge(b, effectiveCiv, trees) : b.age;
  const effectiveAge = parsePreviewAge(pickedAge) ?? b.age;

  const supportsHealing = hasGarrisonHealing(b.id);
  const guidanceNote = !effectiveCiv
    ? supportsHealing
      ? '比较多人施工和计算驻军回血前，请先选择文明。'
      : '比较多人施工前，请先选择文明。'
    : '';

  const civProd = effectiveCiv
    ? prodUnits.filter((item) => {
        const training = trainingAtBuilding(item.u, b.id);
        return (training ? rowMembership([training.civs], effectiveCiv) : unitRowAvailability(item.u.civs, item.elite, effectiveCiv).membership) === 'in';
      })
    : prodUnits;
  const civTechs = effectiveCiv ? researchTechs.filter((t) => t.civs.includes(effectiveCiv)) : researchTechs;
  const civParam = effectiveCiv ? `&civ=${encodeURIComponent(effectiveCiv)}` : '';
  const showUncheckedNote = Boolean(effectiveCiv && (prodUnits.length > 0 || researchTechs.length > 0));

  const buildRoster = (
    label: string,
    allNames: readonly string[],
    civNames: readonly string[],
    tab: 'prod' | 'tech',
    emptyText: string,
  ): BuildingRosterSummary => ({
    title: effectiveCiv ? `${label} · ${civZh} ${civNames.length} / 全文明 ${allNames.length}` : `${label} · 全文明 ${allNames.length}`,
    namesText: summarizePreviewNames(effectiveCiv ? civNames : allNames),
    allHref: allNames.length > 0 ? `/building/${b.id}?tab=${tab}${civParam}` : null,
    emptyText,
    showUncheckedNote,
  });

  const productionRoster = buildRoster('生产', prodUnits.map((i) => i.u.zh), civProd.map((i) => i.u.zh), 'prod', '没有可生产的单位');
  const researchRoster = buildRoster('研究', researchTechs.map((t) => t.zh), civTechs.map((t) => t.zh), 'tech', '没有可研究的科技');

  const isFishTrap = b.id === FISH_TRAP_BUILDING_ID;
  const isTownCenter = b.id === TOWN_CENTER_ID;
  let construction: BuildingConstructionToolState;

  if (isFishTrap) {
    construction = constructionFail('养鱼场由渔船建造，不支持村民施工。', { isFishTrap: true });
  } else if (!effectiveCiv) {
    construction = constructionFail('请先选择可建文明。');
  } else if (isTownCenter && tcChoice === null) {
    construction = constructionFail('请确认这是首座城镇中心，还是额外一座。', { needsTcChoice: true });
  } else if (isTownCenter && tcChoice === 'first' && effectiveAge !== 1) {
    construction = constructionFail('首座只核实了黑暗时代，请改选时代。', { needsTcChoice: true });
  } else if (isTownCenter && tcChoice === 'extra' && effectiveAge < 3 && !(effectiveCiv === 'Cumans' && effectiveAge === 2)) {
    construction = constructionFail('额外一座需到城堡时代，库曼可在封建时代建造。重建条件待核。', { needsTcChoice: true });
  } else if (treesError || !trees) {
    construction = constructionFail(treesError ? '暂时无法核对工具条件。' : '正在核对施工条件…', { needsTcChoice: isTownCenter });
  } else {
    const config = {
      ...DEFAULT_CONSTRUCTION,
      buildingId: b.id,
      civ: effectiveCiv,
      age: effectiveAge,
      hasTownCenter: isTownCenter ? tcChoice === 'extra' : true,
      techs: [],
    };
    const res = calculateConstruction({ core, trees }, config);
    if (res.errors.length === 0) {
      const summary = isTownCenter
        ? tcChoice === 'first'
          ? `首座 · 基准 ${res.baseTime ?? b.bt} 秒`
          : `额外一座 · ${AGE_ZH[effectiveAge] ?? effectiveAge} · 4 人对 1 人`
        : `${civZh} · ${AGE_ZH[effectiveAge] ?? effectiveAge} · 4 人对 1 人`;
      construction = { isFishTrap: false, needsTcChoice: isTownCenter, ready: true, summary, href: `/construction?${encodeConstruction(config)}`, note: '' };
    } else {
      construction = constructionFail(res.errors[0] ?? '当前条件不可施工，请改选文明或时代。', { needsTcChoice: isTownCenter });
    }
  }

  const simulatorHref = effectiveCiv
    ? `/building/${b.id}?civ=${encodeURIComponent(effectiveCiv)}&tab=sim&age=${Math.max(effectiveAge, minAge)}`
    : `/building/${b.id}?tab=sim`;

  const siegeSupported = siegeBuildingEntryVerified(b, core.unitById[SIEGE_DEFAULT_UNIT_ID]);
  const siegeAgeLabel = AGE_ZH[effectiveAge] ?? `第 ${effectiveAge} 时代`;
  const siege: BuildingSiegeToolState = !siegeSupported
    ? { supported: false, href: null, summary: '' }
    : effectiveCiv && effectiveAge >= minAge
      ? {
          supported: true,
          href: `/siege?bldg=${b.id}&dciv=${encodeURIComponent(effectiveCiv)}&bage=${effectiveAge}`,
          summary: `守方为${civZh} · ${siegeAgeLabel} · 未选防御科技`,
        }
      : {
          supported: true,
          href: `/siege?bldg=${b.id}&bage=${effectiveAge}`,
          summary: `守方为通用 · ${siegeAgeLabel} · 未选防御科技`,
        };

  let healing: BuildingHealingToolState = {
    supported: supportsHealing,
    ready: false,
    summary: '',
    href: null,
    note: !supportsHealing ? '' : !effectiveCiv ? '请先选择文明。' : treesError ? '暂时无法核对工具条件。' : '正在核对驻军回血条件…',
  };

  if (supportsHealing && effectiveCiv && trees && !treesError) {
    const handoffQuery = `from=building&b=${b.id}&civ=${encodeURIComponent(effectiveCiv)}`;
    const resolved = resolveBuildingHealingHandoff(handoffQuery, { core, trees });
    if (resolved.kind === 'resolved') {
      const targetUnit = core.unitById[resolved.config.unitId];
      healing = {
        supported: true,
        ready: true,
        summary: `驻军回血 · ${civZh} · ${AGE_ZH[resolved.config.age] ?? resolved.config.age}${targetUnit ? ` · ${targetUnit.zh}` : ''}`,
        href: `/building/${b.id}?tab=garrison&gmode=heal&civ=${encodeURIComponent(effectiveCiv)}&age=${resolved.config.age}`,
        note: '',
      };
    } else {
      healing = { supported: true, ready: false, summary: '', href: null, note: '当前文明暂无可核实的驻军回血目标。' };
    }
  }

  return {
    effectiveCiv, civLocked, civBadge, effectiveAge, minAge, guidanceNote,
    productionRoster, researchRoster, construction, simulatorHref, siege, healing,
  };
}
