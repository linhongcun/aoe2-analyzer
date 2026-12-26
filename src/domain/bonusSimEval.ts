/** 构建期与单测同源的 bonusUsage 模拟/施工判定求值器（供 virtual:bonus-sim-slice 与单测对账共用，issue 2624）。 */
import { buildOrderScopes as buildOrders } from '../data/buildOrderScopes';
import { CONSTRUCTION_DATA as construction } from '../data/construction';
import { civs } from '../data';
import { ECO as eco } from '../data/eco';
import { ARMENIAN_RESEARCH_IDS, ARMENIAN_RESEARCH_NOTE, armenianContext } from './armenianEconomy';
import { BENGALI_SPAWN_NOTE } from './bengaliEconomy';
import { EXTRA_ECO_TECHS } from './bonusUsageCatalog';
import { classifyCivEffect, simScope, simSupport as currentSimSupport, techAtomicOk } from './buildSimCoverage';
import { CIV_MECHANISM_KEYS } from './buildSimMechanismMeta';
import { CHINESE_OPENING_NOTE, chineseContext } from './chineseEconomy';
import { allCivBonuses, type CivBonusEnt } from './civBonus';
import { georgianContext } from './georgianEconomy';
import { GURJARA_BUSH_NOTE, GURJARA_GARRISON_NOTE, gurjaraContext } from './gurjaraEconomy';
import { JURCHEN_DECAY_NOTE, JURCHEN_RESEARCH_NOTE, jurchenContext } from './jurchenEconomy';
import { KHMER_FARM_NOTE, KHMER_PREREQUISITE_NOTE, khmerContext } from './khmerEconomy';
import { MAPUCHE_TRAIN_NOTE, mapucheContext } from './mapucheEconomy';
import { BONUS_USAGE_EXCLUDED } from './mechanismExclusions';
import { POLISH_FARM_NOTE, POLISH_OPENING_NOTE, POLISH_STONE_NOTE, polishContext } from './polishEconomy';
import { gatherBonusIdx, gatherModel } from './realCost';
import { ROMAN_WORK_NOTE, romanContext } from './romanEconomy';
import { simSupport } from './simSupport';
import { SLAVIC_FARM_NOTE, slavicContext } from './slavicEconomy';
import { WEI_SPAWN_NOTE } from './weiEconomy';

type Cmd = { C: number; A: number; B: number };
export interface BonusSimLineData {
  readonly on: boolean | null;
  readonly note: string;
}
export interface BonusConstructionFlag {
  readonly builder?: boolean;
  readonly buildTime?: boolean;
  readonly team?: 'used' | 'unused';
}
export interface BonusSimSlice {
  readonly bonusUsageCivs: readonly string[];
  readonly armenianResearchIds: readonly number[];
  readonly simLines: Readonly<Record<string, BonusSimLineData>>;
  readonly khmer0Line: BonusSimLineData;
  readonly mayans1Line: BonusSimLineData;
  readonly construction: Readonly<Record<string, BonusConstructionFlag>>;
}

const TREE_SIM: Record<string, BonusSimLineData> = {
  'Aztecs-1': { on: true, note: '已计入' },
  'Aztecs-2': { on: true, note: '已计入' },
  'Bohemians-0': { on: true, note: '已计入' },
  'Bulgarians-1': { on: false, note: '未计入：铁匠铺与攻城武器厂科技折扣，现有开局方案不研究这些科技' },
  'Burgundians-0': { on: true, note: '已计入' },
  'Burgundians-1': { on: false, note: '未计入：马厩科技费用折扣，现有开局方案不研究马厩科技' },
  'Byzantines-2': { on: false, note: '未计入：城镇瞭望 / 城镇巡逻是视野科技，开局方案不研究也不受益' },
  'Byzantines-3': { on: false, note: '未计入：现有开局方案只到封建或城堡时代，不升级帝王时代' },
  'Dravidians-3': { on: false, note: '未计入：兵营科技费用折扣，现有开局方案不研究兵营科技' },
  'Franks-1': { on: true, note: '已计入' },
  'Italians-0': { on: true, note: '已计入' },
  'Italians-2': { on: false, note: '未计入：码头与大学科技费用折扣，现有开局方案不研究这些科技' },
  'Italians-4': { on: true, note: '已计入' },
  'Koreans-0': { on: false, note: '未计入：现有开局方案不采石' },
  'Magyars-2': { on: false, note: '未计入：近战攻击升级是战斗科技，不影响开局时间与库存' },
  'Malay-1': { on: false, note: '未计入：步兵护甲升级是战斗科技，不影响开局时间与库存' },
  'Slavs-1': { on: false, note: '未计入：纵火、软甲是战斗科技，当前开局不研究，也不影响时间与库存' },
  'Poles-3': { on: false, note: '未计入：当前开局方案不研究血统或斥候骑兵系升级' },
  'Spanish-0': { on: true, note: '已计入' },
  'Spanish-2': { on: false, note: '未计入：铁匠铺科技免黄金，现有开局方案不研究需花费黄金的铁匠铺科技' },
  'Teutons-4': { on: false, note: '未计入：近射孔 / 草药不影响开局方案的资源与时间' },
  'Turks-2': { on: false, note: '未计入：化学与火药科技费用，现有开局方案不涉及' },
  'Vietnamese-1': { on: true, note: '已计入' },
  'Vietnamese-3': { on: false, note: '未计入：征招是军事单位训练加速，现有开局方案不研究征招' },
  'Vikings-0': { on: true, note: '已计入' },
};

const UNSUPPORTED_SIM_NOTE = '暂不支持该文明，整页按通用文明计算，本条未计入';
const srcIncomplete = (zh: string) => `${zh}来源不完整，暂按通用文明计算，本条未计入`;
const HANDLED_SIM_NOTES: Readonly<Record<string, string>> = {
  'Armenians-0': '已计入逐次付费骡车费用；已模拟伐木骡车贴林前移和本区短暂停工；未模拟跨区自动复用',
  'Wei-0': WEI_SPAWN_NOTE,
  'Bengalis-0': BENGALI_SPAWN_NOTE,
  'Sicilians-4': '已计入城镇中心、城堡和防御工事的实际施工工期',
};

const BONUS_USAGE_CIVS = CIV_MECHANISM_KEYS.filter((civ) => !Object.hasOwn(BONUS_USAGE_EXCLUDED, civ));

const SPECIAL_SIM_LINES: Readonly<Record<string, (b: CivBonusEnt) => BonusSimLineData>> = {
  'Poles-0': (b) => {
    const on = polishContext(eco).complete && currentSimSupport(eco, b.civ, buildOrders).supported;
    return { on, note: on ? `已计入大庄园实体；${POLISH_OPENING_NOTE}；${POLISH_FARM_NOTE}` : srcIncomplete('波兰') };
  },
  'Poles-2': () => ({ on: false, note: polishContext(eco).complete ? `未计入当前开局收益：${POLISH_STONE_NOTE}` : srcIncomplete('波兰') }),
  'Romans-0': (b) => {
    const on = !!romanContext(eco).bonus && currentSimSupport(eco, b.civ, buildOrders).supported;
    return { on, note: on ? `已计入；${ROMAN_WORK_NOTE}` : srcIncomplete('罗马') };
  },
  'Gurjaras-0': () => ({ on: false, note: gurjaraContext(eco).complete ? `未计入：${GURJARA_BUSH_NOTE}` : srcIncomplete('瞿折罗') }),
  'Gurjaras-1': () => ({ on: false, note: gurjaraContext(eco).complete ? `未计入：${GURJARA_GARRISON_NOTE}` : srcIncomplete('瞿折罗') }),
  'Mapuche-1': () => ({ on: false, note: mapucheContext(eco).complete ? `未计入：${MAPUCHE_TRAIN_NOTE}` : srcIncomplete('马普切') }),
  'Chinese-2': (b) => {
    const on = chineseContext(eco).complete && currentSimSupport(eco, b.civ, buildOrders).supported;
    return { on, note: on ? `已计入人口容量；${CHINESE_OPENING_NOTE}；视野未模拟` : srcIncomplete('中国') };
  },
  'Jurchens-0': () => ({ on: false, note: jurchenContext(eco).complete ? `未计入：${JURCHEN_DECAY_NOTE}` : srcIncomplete('女真') }),
  'Jurchens-3': () => ({ on: false, note: jurchenContext(eco).complete ? `未计入：${JURCHEN_RESEARCH_NOTE}` : srcIncomplete('女真') }),
  'Sicilians-1': () => ({ on: false, note: '未计入：农田升级额外储量、耗尽和续种未模拟，也未估算节省的木材' }),
  'Khmer-1': (b) => {
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && khmerContext(eco).bonus;
    return { on, note: on ? `已计入；${KHMER_FARM_NOTE}` : UNSUPPORTED_SIM_NOTE };
  },
  'Slavs-0': (b) => {
    const c = slavicContext(eco);
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && !!c.physical && c.bonus;
    return { on, note: on ? `已计入；${SLAVIC_FARM_NOTE}` : UNSUPPORTED_SIM_NOTE };
  },
  'Georgians-0': (b) => {
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && georgianContext(eco).start;
    return { on, note: on ? '已计入起始免费骡车与逐次付费骡车；已模拟伐木骡车贴林前移和本区短暂停工；未模拟跨区自动复用' : UNSUPPORTED_SIM_NOTE };
  },
  'Armenians-1': (b) => {
    const on = currentSimSupport(eco, b.civ, buildOrders).supported && !!armenianContext(eco).research?.length;
    return { on, note: on ? ARMENIAN_RESEARCH_NOTE : UNSUPPORTED_SIM_NOTE };
  },
  // issue 2623：印加房屋(70)与聚落(2556)各 +5 人口上限计入开局模拟
  'Incas-0': (b) => {
    const bld = eco.buildingPop?.civAdd?.Incas?.buildings;
    const on = bld?.['70'] === 5 && bld?.['2556'] === 5 && currentSimSupport(eco, b.civ, buildOrders).supported;
    return { on, note: on ? '房屋与聚落人口上限 +5 计入开局模拟' : UNSUPPORTED_SIM_NOTE };
  },
};

export function evalBonusSimSlice(): BonusSimSlice {
  const defaultScope = simScope(eco, buildOrders);
  const allAuto = Object.values(construction.civs).map((c) => new Set(c.automatic.map((r) => r.id)));
  const commonRules = new Set([...allAuto[0]!].filter((id) => allAuto.every((s) => s.has(id))));
  const gatherCache = new Map<string, ReturnType<typeof gatherModel>['applied']>();
  const gatherLines = (b: CivBonusEnt) => {
    let a = gatherCache.get(b.civ);
    if (!a) gatherCache.set(b.civ, (a = gatherModel(4, b.civ, { farmTiles: 1 }).applied));
    return typeof b.idx === 'number' && gatherBonusIdx(b.civ).includes(b.idx) ? a.filter((l) => l.source === b.zh) : [];
  };
  const bonusTechsFor = (b: CivBonusEnt) => {
    if (b.id === 'Armenians-1') return { techs: [...ARMENIAN_RESEARCH_IDS], treeOnly: false };
    const dat = b.dat.map((d) => d.tech).filter((t) => t > 0);
    const g = gatherLines(b);
    const extra = EXTRA_ECO_TECHS[b.id] ?? [];
    const techs = [...new Set([...dat, ...g.flatMap((l) => l.techs), ...extra])];
    const hasTreeEcoOrBt = b.dat.some((d) => d.tech < 0 && (d.eco.length > 0 || d.rules.some((r) => r.fx.some((f) => f.s === 'bt'))));
    return { techs, treeOnly: techs.length === 0 && (hasTreeEcoOrBt || g.length > 0) };
  };

  const simLines: Record<string, BonusSimLineData> = {};
  const constructionFlags: Record<string, BonusConstructionFlag> = {};

  for (const b of allCivBonuses(civs)) {
    const cc = construction.civs[b.civ];
    const builder = (c: Cmd) => c.A === 118 || (c.A === -1 && c.B === cc?.units[118]?.class);
    if (b.team) {
      if (b.src === 'eco' && cc && cc.team.length > 0) {
        const used = cc.team.some((c) => c.C === 101 || (c.C === 13 && builder(c)));
        constructionFlags[b.id] = { team: used ? 'used' : 'unused' };
      }
      simLines[b.id] = {
        on: false,
        note: simSupport(b.civ) ? '开局模拟暂不计入团队加成' : '暂不支持该文明，整页按通用文明计算；开局模拟暂不计入团队加成',
      };
      continue;
    }
    const { techs, treeOnly } = bonusTechsFor(b);
    const special = SPECIAL_SIM_LINES[b.id];
    if (special) {
      simLines[b.id] = special(b);
    } else {
      const currentScope = BONUS_USAGE_CIVS.includes(b.civ) ? simScope(eco, buildOrders, b.civ) : defaultScope;
      const rows = (eco.civEco[b.civ] ?? []).filter((r) => {
        const t = (r as { tech?: number }).tech;
        return r.source !== 'team' && t !== undefined && techs.includes(t);
      });
      const kinds = rows.map((r) => ({ r, ks: r.effects.map((e) => classifyCivEffect(e, r as { source?: string; tech?: number }, currentScope).kind) }));
      const relevant = kinds.some(({ ks }) => ks.some((k) => k !== 'irrelevant'));
      if (!simSupport(b.civ)) {
        if (relevant || treeOnly) simLines[b.id] = { on: false, note: UNSUPPORTED_SIM_NOTE };
      } else if (rows.some((r) => techAtomicOk(r, currentScope)) && kinds.some(({ r, ks }) => techAtomicOk(r, currentScope) && ks.includes('handled'))) {
        simLines[b.id] = {
          on: true,
          note: HANDLED_SIM_NOTES[b.id] ?? (b.civ === 'Tatars' && b.idx === 0 && techs.includes(704) ? '已计入牧羊产量与工作率配对；羊总量和耗尽未模拟' : '已计入'),
        };
      } else if (relevant) {
        simLines[b.id] = { on: false, note: '本条效果待核实，未计入' };
      } else if (treeOnly) {
        simLines[b.id] = TREE_SIM[b.id] ?? { on: null, note: '本条属于科技树汇总效果，未逐条核对是否计入' };
      }
    }

    const techSet = new Set(techs);
    const rules = (cc?.automatic ?? []).filter((r) => techSet.has(r.id) && !commonRules.has(r.id));
    const treeBuilderRate =
      b.dat.some((d) => d.tech < 0 && d.rules.some((r) => r.b === 1 && r.fx.some((f) => f.s === 'bt'))) &&
      (cc?.tree ?? []).some((c) => c.C === 13 && builder(c));
    const hasBuilder = rules.some((r) => r.commands.some((c) => c.C === 13 && builder(c))) || treeBuilderRate;
    const hasBuildTime = !hasBuilder && rules.some((r) => r.commands.some((c) => c.C === 101));
    if (hasBuilder) constructionFlags[b.id] = { builder: true };
    else if (hasBuildTime) constructionFlags[b.id] = { buildTime: true };
  }

  const khmer0On = currentSimSupport(eco, 'Khmer', buildOrders).supported && khmerContext(eco).noPrerequisites;
  const mayansTree = eco.civEco.Mayans?.find((row) => row.source === 'tree');
  const mayans1On = currentSimSupport(eco, 'Mayans', buildOrders).supported && !!mayansTree && techAtomicOk(mayansTree, defaultScope);

  return {
    bonusUsageCivs: BONUS_USAGE_CIVS,
    armenianResearchIds: [...ARMENIAN_RESEARCH_IDS],
    simLines,
    khmer0Line: { on: khmer0On, note: khmer0On ? KHMER_PREREQUISITE_NOTE : UNSUPPORTED_SIM_NOTE },
    mayans1Line: { on: mayans1On, note: mayans1On ? '已计入资源产量与工作率配对；储量和耗尽未模拟' : UNSUPPORTED_SIM_NOTE },
    construction: constructionFlags,
  };
}
