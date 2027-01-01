/**
 * 竞技场第 4 专题「反直帝：塔爆与破墙奇袭」56 国纯自身矩阵与 5 组 2D 实景复跑（issue 2662）。
 * 严禁导入 sim2d 执行引擎或 garrison_general.json；仅复用 buildStrategyMixedDuelHref 纯编解码。
 */
import dataSources from '../../data/sources/data_sources.json';
import { civs, type Core } from '../data';
import { calculateConstruction } from './construction';
import { MIXED_RULE } from './mixedFight';
import { gatherModel } from './realCost';
import {
  defaultBreachToolForCiv,
  defaultRaidUnitForCiv,
  getCivStartStone,
  resolveTrushStoneTechIds,
  BREACH_TOOL_LABEL,
  type AntiFiBreachTool,
} from './strategyArenaAntiFastImperial';
import { buildStrategyMixedDuelHref } from './strategyMixLink';
import { techUsableInAge } from './strategyMatrixHelpers';
import type { Trees } from './types';
import { unitCost } from './unitCost';

export interface AntiFiMatrix56Row {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly towerCostText: string;
  readonly build4Sec: number;
  readonly startStone: number;
  readonly stoneRate4: number;
  readonly mainUnitZh: string;
  readonly breachTool: AntiFiBreachTool;
  readonly breachToolZh: string;
}

export interface AntiFiFallbackEvidence {
  readonly id: string;
  readonly subject: string;
  readonly condition: string;
  readonly dataBasis: string;
  readonly version: string;
  readonly sourceLabel: string;
  readonly participates: 'calculated';
}

export interface AntiFiDuelCase {
  readonly index: 1 | 2 | 3 | 4 | 5;
  readonly key: string;
  readonly title: string;
  readonly matchup: string;
  readonly techAndCost: string;
  readonly stochastic: boolean;
  readonly buildingLabel: string;
  readonly buildingResult: string;
  readonly endResult: string;
  readonly extraNote: string;
  readonly batch10: string;
  readonly href: () => string | null;
}

function safeMixHref(input: Parameters<typeof buildStrategyMixedDuelHref>[0]): string | null {
  try {
    return buildStrategyMixedDuelHref(input, dataSources);
  } catch {
    return null;
  }
}

/** 5 组预校验 0 错 2D 实景复跑卡（第 3 组已清理无效化学 47，mb.techs=[]；倒塌与终局严格分离）。 */
export const ANTI_FI_DUEL_CASES: readonly AntiFiDuelCase[] = [
  {
    index: 1,
    key: 'tarkan-tc',
    title: '答刺罕强拆锥子箭城镇中心',
    matchup: '8 名匈奴答刺罕骑兵 vs 土耳其城堡城镇中心（驻 10 民）',
    techAndCost: '攻方含血统、畜牧与二阶攻防（960 资）；守方含箭羽与锥子箭',
    stochastic: false,
    buildingLabel: '建筑倒塌',
    buildingResult: '城镇中心 55.90 秒倒塌（受箭伤 540）',
    endResult: 'A 胜 · 终局 70.85 秒（活 4/8，余 372 HP）',
    extraNote: '确定性样本；无箭羽对照为 46.10 秒倒塌、55.65 秒终局活 7/8。',
    batch10: '确定性，10 次结果相同。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Huns', age: '3', techs: ['39', '67', '68', '81', '82', '435'], rows: [{ uid: '755', qty: '8' }] },
      b: { civ: 'Turks', age: '3', techs: ['199', '200'], rows: [], buildings: [{ bid: '109', pos: 'front', garrison: [{ uid: '83', qty: '10', entry: 'enter' }] }] },
    }),
  },
  {
    index: 2,
    key: 'knight-tc',
    title: '同升级骑士对照强拆城镇中心',
    matchup: '8 名匈奴骑士 vs 土耳其城堡城镇中心（驻 10 民）',
    techAndCost: '攻方同科技（1,080 资）；守方含箭羽与锥子箭',
    stochastic: false,
    buildingLabel: '建筑状态',
    buildingResult: '城镇中心未倒（余 1,149/2,400 HP，造伤 960）',
    endResult: 'B 胜 · 终局 64.95 秒（A 全灭 0/8，B 10 民零损）',
    extraNote: '多花 120 资仍无法拆毁锥子箭驻民城镇中心。',
    batch10: '确定性，10 次结果相同。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Huns', age: '3', techs: ['39', '67', '68', '81', '82', '435'], rows: [{ uid: '38', qty: '8' }] },
      b: { civ: 'Turks', age: '3', techs: ['199', '200'], rows: [], buildings: [{ bid: '109', pos: 'front', garrison: [{ uid: '83', qty: '10', entry: 'enter' }] }] },
    }),
  },
  {
    index: 3,
    key: 'tarkan-gunpowder',
    title: '答刺罕突袭刚落地直帝火药（核准版）',
    matchup: '8 名匈奴答刺罕骑兵 vs 土耳其帝王 8 火枪手 + 1 手推炮',
    techAndCost: '攻方满城堡科技（960 资）；守方无额外护甲（1,210 资，已移除无效化学科技）',
    stochastic: true,
    buildingLabel: '默认单局 · 种子 188329',
    buildingResult: '无建筑目标 · 38 次掷骰',
    endResult: 'A 胜 · 27.70 秒（活 7/8，余 594 HP）',
    extraNote: '随机命中交战，默认单局不并入 10 局均值。',
    batch10: 'A 胜 10/10 · 均时 28.65 秒（27.10–31.40 秒）· 均活 6.8/8（5–8）',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Huns', age: '3', techs: ['39', '67', '68', '81', '82', '435'], rows: [{ uid: '755', qty: '8' }] },
      b: { civ: 'Turks', age: '4', techs: [], rows: [{ uid: '5', qty: '8' }, { uid: '36', qty: '1' }] },
    }),
  },
  {
    index: 4,
    key: 'korea-tower-blind',
    title: '高丽封建裸塔盲区警示',
    matchup: '1 座高丽封建瞭望箭塔（驻 5 民）vs 土耳其 10 名织布机村民',
    techAndCost: '无近射孔；实证单塔必须贴脚木墙或双塔互保',
    stochastic: false,
    buildingLabel: '建筑倒塌',
    buildingResult: '箭塔 29.90 秒倒塌（进 1 格盲区前仅造 74.5 伤）',
    endResult: 'B 胜 · 终局 40.45 秒（A 全灭 0/6，B 活 9/10 民）',
    extraNote: '确定性样本，约 75 伤（精确 74.5）。',
    batch10: '确定性，10 次结果相同。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Koreans', age: '2', techs: [], rows: [], buildings: [{ bid: '79', pos: 'front', garrison: [{ uid: '83', qty: '5', entry: 'enter' }] }] },
      b: { civ: 'Turks', age: '2', techs: ['22'], rows: [{ uid: '83', qty: '10' }] },
    }),
  },
  {
    index: 5,
    key: 'bengali-elephant-tc',
    title: '孟加拉装甲战象拆城镇中心（需护航）',
    matchup: '3 头孟加拉城堡装甲战象 vs 土耳其锥子箭城镇中心（驻 10 民）',
    techAndCost: '攻方二阶防（645 资）；守方含箭羽与锥子箭',
    stochastic: false,
    buildingLabel: '建筑倒塌',
    buildingResult: '城镇中心 39.00 秒倒塌（达成拆除，仅吃 181 箭伤）',
    endResult: 'B 胜 · 终局 66.55 秒（无护航被 10 民砍死 0/3，B 活 9/10）',
    extraNote: '实证战象拆核后必须配近战护航防弹出村民反砍。',
    batch10: '确定性，10 次结果相同。',
    href: () => safeMixHref({
      rule: MIXED_RULE,
      a: { civ: 'Bengalis', age: '3', techs: ['81', '82'], rows: [{ uid: '1744', qty: '3' }] },
      b: { civ: 'Turks', age: '3', techs: ['199', '200'], rows: [], buildings: [{ bid: '109', pos: 'front', garrison: [{ uid: '83', qty: '10', entry: 'enter' }] }] },
    }),
  },
];

function fmtTowerCost(wood: number, stone: number): string {
  return `${wood} 木 ${stone} 石`;
}

/** 全 56 国纯自身反直帝矩阵派生（zero 守方/对手词，zero 裸数字 ID）。 */
export function buildAntiFiMatrix56(core: Core, trees: Trees): readonly AntiFiMatrix56Row[] {
  return civs.map((c) => {
    const towerId = c.en === 'Sicilians' ? 1665 : 79;
    const tower = core.buildingById[towerId]!;
    const tCost = unitCost(tower, c.en, 2, []).cost;
    const wood = Math.round(tCost.Wood ?? 0);
    const stone = Math.round(tCost.Stone ?? 0);
    const towerCostText = fmtTowerCost(wood, stone);
    const cRes = calculateConstruction({ core, trees }, {
      buildingId: towerId, civ: c.en, age: 2, techs: [], builders: '4',
      baseline: '1', hasTownCenter: true, task: '', walk: '3', farm: '0',
    });
    const build4Sec = cRes.target?.seconds ?? 40;
    const startStone = getCivStartStone(c.en);
    const stoneTechs = new Set(resolveTrushStoneTechIds(c.en, 0));
    const stoneRate4 = gatherModel(2, c.en, { walkTiles: 3, techIds: stoneTechs }).rate.stone * 240;

    const mainId = defaultRaidUnitForCiv(core, trees, c.en);
    const mainUnitZh = core.unitById[mainId]?.zh ?? '长剑士';
    const breachTool = defaultBreachToolForCiv(core, trees, c.en);
    const breachToolZh = BREACH_TOOL_LABEL[breachTool];

    const colAParts = [towerId === 1665 ? `城楼 ${towerCostText}` : `箭塔 ${towerCostText}`, `4 民 ${build4Sec.toFixed(1)} 秒`];
    if (startStone > 200) colAParts.push(`起石 ${startStone}`);
    if (c.en === 'Burgundians') colAParts.push('可双层采石');
    if (stoneTechs.has(278)) colAParts.push('采石术免费');
    if (c.en === 'Cumans') colAParts.push('封建冲车');
    if (c.en === 'Saracens') colAParts.push('封建步弓破墙');
    const colA = colAParts.join(' · ');

    const colBParts = [`主力：${mainUnitZh}`, `破墙：${breachToolZh}`];
    if (c.en === 'Danes') colBParts.push('拆建返 25% 对应资源');
    if (c.en === 'Khitans') colBParts.push('近攻翻倍无血统');
    if (c.en === 'Huns') colBParts.push('掠夺者马厩续兵');
    const colB = colBParts.join(' · ');

    const hasEarlySe = c.en === 'Jurchens' && techUsableInAge(core, trees, c.en, 377, 3);
    const colC = hasEarlySe
      ? '城堡提前攻城技师（爆破兵 1 名破城堡墙）'
      : c.en === 'Aztecs' || c.en === 'Burmese'
        ? '修道院与早攻支援'
        : c.en === 'Slavs' || c.en === 'Celts'
          ? '攻城武器前压加成'
          : `可用：${breachToolZh} / 爆破兵`;

    return {
      civEn: c.en,
      civZh: c.zh,
      cols: [colA, colB, colC],
      towerCostText,
      build4Sec,
      startStone,
      stoneRate4,
      mainUnitZh,
      breachTool,
      breachToolZh,
    };
  });
}

/** 为未出现在 highlights 的文明派生真实 DE 188329 基线依据，保证 56/56 行均有「依据」按钮。 */
export function buildAntiFiRowEvidence(row: AntiFiMatrix56Row): AntiFiFallbackEvidence {
  const bName = row.civEn === 'Sicilians' ? '城楼' : '瞭望箭塔';
  return {
    id: `row-base:${row.civEn}`,
    subject: `${row.civZh}反直帝基线`,
    condition: '封建塔爆与城堡破墙通用准入',
    dataBasis: `${bName} ${row.towerCostText}，4 民工期 ${row.build4Sec.toFixed(2)} 秒；起始石 ${row.startStone}；4 农无科采石 ${row.stoneRate4.toFixed(2)} 石/分；城堡主力 ${row.mainUnitZh}；破墙工具 ${row.breachToolZh}。`,
    version: 'DE Update 188329',
    sourceLabel: 'DE 188329 科技树与经济数据派生',
    participates: 'calculated',
  };
}
