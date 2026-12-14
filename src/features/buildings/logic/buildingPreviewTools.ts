import { civByEn, type Core } from '../../../data';
import { unitRowAvailability } from '../../../domain/buildingDetailView';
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

function summarizeNames(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length <= 3) return names.join('、');
  return `${names.slice(0, 3).join('、')} 等`;
}

export function evaluateBuildingPreviewTools(input: BuildingPreviewToolsInput): BuildingPreviewToolsResult {
  const { entry, core, trees, treesError, pickedCiv, pickedAge, tcChoice } = input;
  const { b, prodUnits, researchTechs } = entry;

  const uniqueCiv = b.civs.length === 1 ? (b.civs[0] ?? '') : '';
  const validPickedCiv = !uniqueCiv && pickedCiv && b.civs.includes(pickedCiv) ? pickedCiv : '';
  const effectiveCiv = uniqueCiv || validPickedCiv;
  const civLocked = Boolean(uniqueCiv);
  const civZh = effectiveCiv ? (civByEn(effectiveCiv)?.zh ?? effectiveCiv) : '';
  const civBadge = uniqueCiv ? `${civZh} · 专属` : '';

  const minAge = effectiveCiv && trees ? constructionBuildingAge(b, effectiveCiv, trees) : b.age;
  const parsedAge = /^[1-4]$/.test(pickedAge) ? Number(pickedAge) : null;
  const effectiveAge = parsedAge ?? b.age;

  const supportsHealing = hasGarrisonHealing(b.id);
  const guidanceNote = !effectiveCiv
    ? supportsHealing
      ? '比较多人施工和计算驻军回血前，请先选择文明。'
      : '比较多人施工前，请先选择文明。'
    : '';

  // 1. 生产与研究清单摘要
  const civProd = effectiveCiv
    ? prodUnits.filter((item) => unitRowAvailability(item.u.civs, item.elite, effectiveCiv).membership === 'in')
    : prodUnits;
  const civTechs = effectiveCiv ? researchTechs.filter((t) => t.civs.includes(effectiveCiv)) : researchTechs;
  const civParam = effectiveCiv ? `&civ=${encodeURIComponent(effectiveCiv)}` : '';

  const productionRoster: BuildingRosterSummary = {
    title: effectiveCiv
      ? `生产 · ${civZh} ${civProd.length} / 全文明 ${prodUnits.length}`
      : `生产 · 全文明 ${prodUnits.length}`,
    namesText: summarizeNames((effectiveCiv ? civProd : prodUnits).map((item) => item.u.zh)),
    allHref: prodUnits.length > 0 ? `/building/${b.id}?tab=prod${civParam}` : null,
    emptyText: '没有可生产的单位',
    showUncheckedNote: Boolean(effectiveCiv && (prodUnits.length > 0 || researchTechs.length > 0)),
  };

  const researchRoster: BuildingRosterSummary = {
    title: effectiveCiv
      ? `研究 · ${civZh} ${civTechs.length} / 全文明 ${researchTechs.length}`
      : `研究 · 全文明 ${researchTechs.length}`,
    namesText: summarizeNames((effectiveCiv ? civTechs : researchTechs).map((t) => t.zh)),
    allHref: researchTechs.length > 0 ? `/building/${b.id}?tab=tech${civParam}` : null,
    emptyText: '没有可研究的科技',
    showUncheckedNote: Boolean(effectiveCiv && (prodUnits.length > 0 || researchTechs.length > 0)),
  };

  // 2. 多人施工
  const isFishTrap = b.id === FISH_TRAP_BUILDING_ID;
  const isTownCenter = b.id === TOWN_CENTER_ID;
  let construction: BuildingConstructionToolState;

  if (isFishTrap) {
    construction = {
      isFishTrap: true,
      needsTcChoice: false,
      ready: false,
      summary: '',
      href: null,
      note: '养鱼场由渔船建造，不支持村民施工。',
    };
  } else if (!effectiveCiv) {
    construction = {
      isFishTrap: false,
      needsTcChoice: false,
      ready: false,
      summary: '',
      href: null,
      note: '请先选择可建文明。',
    };
  } else if (isTownCenter && tcChoice === null) {
    construction = {
      isFishTrap: false,
      needsTcChoice: true,
      ready: false,
      summary: '',
      href: null,
      note: '请确认这是首座城镇中心，还是额外一座。',
    };
  } else if (isTownCenter && tcChoice === 'first' && effectiveAge !== 1) {
    construction = {
      isFishTrap: false,
      needsTcChoice: true,
      ready: false,
      summary: '',
      href: null,
      note: '首座只核实了黑暗时代，请改选时代。',
    };
  } else if (isTownCenter && tcChoice === 'extra' && effectiveAge < 3 && !(effectiveCiv === 'Cumans' && effectiveAge === 2)) {
    construction = {
      isFishTrap: false,
      needsTcChoice: true,
      ready: false,
      summary: '',
      href: null,
      note: '额外一座需到城堡时代，库曼可在封建时代建造。重建条件待核。',
    };
  } else if (treesError) {
    construction = {
      isFishTrap: false,
      needsTcChoice: isTownCenter,
      ready: false,
      summary: '',
      href: null,
      note: '暂时无法核对工具条件。',
    };
  } else if (!trees) {
    construction = {
      isFishTrap: false,
      needsTcChoice: isTownCenter,
      ready: false,
      summary: '',
      href: null,
      note: '正在核对施工条件…',
    };
  } else {
    const hasTownCenter = isTownCenter ? tcChoice === 'extra' : true;
    const config = {
      ...DEFAULT_CONSTRUCTION,
      buildingId: b.id,
      civ: effectiveCiv,
      age: effectiveAge,
      hasTownCenter,
      techs: [],
    };
    const res = calculateConstruction({ core, trees }, config);
    if (res.errors.length === 0) {
      const tcLabel = isTownCenter
        ? tcChoice === 'first'
          ? `首座 · 基准 ${res.baseTime ?? b.bt} 秒`
          : `额外一座 · ${AGE_ZH[effectiveAge] ?? effectiveAge} · 4 人对 1 人`
        : `${civZh} · ${AGE_ZH[effectiveAge] ?? effectiveAge} · 4 人对 1 人`;
      construction = {
        isFishTrap: false,
        needsTcChoice: isTownCenter,
        ready: true,
        summary: tcLabel,
        href: `/construction?${encodeConstruction(config)}`,
        note: '',
      };
    } else {
      construction = {
        isFishTrap: false,
        needsTcChoice: isTownCenter,
        ready: false,
        summary: '',
        href: null,
        note: res.errors[0] ?? '当前条件不可施工，请改选文明或时代。',
      };
    }
  }

  // 3. 建筑模拟器
  const simulatorHref = effectiveCiv
    ? `/building/${b.id}?civ=${encodeURIComponent(effectiveCiv)}&tab=sim&age=${Math.max(effectiveAge, minAge)}`
    : `/building/${b.id}?tab=sim`;

  // 4. 攻城拆建筑
  const ram = core.unitById[SIEGE_DEFAULT_UNIT_ID];
  const siegeSupported = siegeBuildingEntryVerified(b, ram);
  const siege: BuildingSiegeToolState = siegeSupported
    ? effectiveCiv && effectiveAge >= minAge
      ? {
          supported: true,
          href: `/siege?bldg=${b.id}&dciv=${encodeURIComponent(effectiveCiv)}&bage=${effectiveAge}`,
          summary: `守方：${civZh} · ${AGE_ZH[effectiveAge] ?? effectiveAge}`,
        }
      : {
          supported: true,
          href: `/siege?bldg=${b.id}`,
          summary: '默认攻城锤基准（可不选文明）',
        }
    : { supported: false, href: null, summary: '' };

  // 5. 驻军回血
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
        href: `/garrison-healing?${handoffQuery}`,
        note: '',
      };
    } else {
      healing = {
        supported: true,
        ready: false,
        summary: '',
        href: null,
        note: '当前文明暂无可核实的驻军回血目标。',
      };
    }
  }

  return {
    effectiveCiv,
    civLocked,
    civBadge,
    effectiveAge,
    minAge,
    guidanceNote,
    productionRoster,
    researchRoster,
    construction,
    simulatorHref,
    siege,
    healing,
  };
}
