/** 前置拍堡/拍塔时间账（见 mapForwardDrop）与中场 5 圣物端到端时间账。 */
import { calculateTravelTime, isValidAge } from './mapTravelCore';
import type { MapAnalysisContext, RelicControlInput, RelicControlLedgerResult, RelicInvestment, RelicPaybackSummary } from './mapAnalysisTypes';
import { resolveRelicEscortUnit } from './mapModel';
import { calculateRelicIncome, validRelicIncomeData, type RelicIncomeConfig } from './relicIncome';
import { RESOURCE_KEYS } from './shared/formatNumbers';

export { calculateForwardDropLedger } from './mapForwardDrop';

const MONK_UNIT_ID = 125;
const MONK_CARRYING_RELIC_UNIT_ID = 286;

const CARRYING_RELIC_RULE_NOTE = '携圣物僧侣（286）未单列于单位目录，返程行军沿用普通僧侣（125）同移速口径（含文明与狂热加成）。';
const DEPOSIT_START_RULE_NOTE = '圣物收益自首件圣物送回修道院交存后开始累计；端到端回本包含首件往返采集时间。';
const CROSS_RESOURCE_NOTE = '黄金回本仅折算黄金投入，食物、木材与石料投入单列展示，不跨资源按市场汇率折算；勃艮第圣物食物收益单独核算食物回本。';

function validateInvestment(investment: RelicInvestment | undefined): string | null {
  if (!investment) return null;
  for (const key of RESOURCE_KEYS) {
    const val = investment[key];
    if (val !== undefined && (!Number.isFinite(val) || val < 0)) return '圣物控制投入资源须为非负有限数。';
  }
  return null;
}

function resourcePayback(invest: number, perMin: number | null, firstSec: { min: number; typical: number; max: number } | null) {
  const post = invest > 0 && perMin !== null && perMin > 0 ? invest / perMin : null;
  return { post, endToEnd: post !== null && firstSec !== null ? { min: post + firstSec.min / 60, typical: post + firstSec.typical / 60, max: post + firstSec.max / 60 } : null };
}

function buildRelicPayback(
  investment: RelicInvestment | undefined, goldPerMinute: number | null, foodPerMinute: number | null,
  firstRelicCollectionSec: { min: number; typical: number; max: number } | null,
): RelicPaybackSummary {
  const goldInvestment = investment?.Gold ?? 0;
  const nonGoldInvestment: Partial<Record<'Food' | 'Wood' | 'Stone', number>> = {};
  for (const key of ['Food', 'Wood', 'Stone'] as const) {
    const val = investment?.[key];
    if (typeof val === 'number' && val > 0) nonGoldInvestment[key] = val;
  }
  const gold = resourcePayback(goldInvestment, goldPerMinute, firstRelicCollectionSec);
  const food = resourcePayback(investment?.Food ?? 0, foodPerMinute, firstRelicCollectionSec);
  return {
    goldInvestment, nonGoldInvestment, postDepositGoldPaybackMinutes: gold.post, endToEndGoldPaybackMinutes: gold.endToEnd,
    postDepositFoodPaybackMinutes: food.post, endToEndFoodPaybackMinutes: food.endToEnd, crossResourceNote: CROSS_RESOURCE_NOTE,
  };
}

export function calculateRelicControlLedger(ctx: MapAnalysisContext, input: RelicControlInput): RelicControlLedgerResult {
  const age = input.age ?? 3, isGeneric = input.civ === 'Generic' || input.civ === '';
  const calcConfig: RelicIncomeConfig = {
    civ: isGeneric ? 'Generic' : input.civ, count: String(input.relicCount), minutes: String(input.holdMinutes),
    target: '0', grandTrunkRoad: input.grandTrunkRoad ?? false, atheism: input.atheism ?? 'none',
  };
  const income = calculateRelicIncome(calcConfig, input.relicData, isGeneric ? { allowGeneric: true } : undefined);
  const extraErrors = [...(!isValidAge(age) ? ['时代须为黑暗至帝王时代。'] : []), ...(validateInvestment(input.investment) ? ['圣物控制投入资源须为非负有限数。'] : [])];
  const outboundLeg = { unitId: MONK_UNIT_ID, civ: input.civ, age, distance: input.distances.outboundToRelic, techIds: input.monkTechIds };
  const monkSpeed = calculateTravelTime(ctx, { mode: 'one_way', outbound: outboundLeg }).outbound.effectiveSpeed;
  const monkRoundTrip = calculateTravelTime(ctx, {
    mode: 'round_trip', outbound: outboundLeg,
    returnLeg: { unitId: MONK_CARRYING_RELIC_UNIT_ID, civ: input.civ, age, distance: input.distances.returnToMonastery ?? input.distances.outboundToRelic, ...(monkSpeed !== null ? { effectiveSpeedOverride: monkSpeed } : {}) },
  });
  const monkAvailableAtAge = age >= 3;
  const firstRelicCollectionSec = monkAvailableAtAge && monkRoundTrip.status === 'known' ? monkRoundTrip.gameSeconds : null;
  const escortUnit = resolveRelicEscortUnit(input.civ, age, ctx.core, ctx.trees);
  const escortTravel = escortUnit.unitId !== null
    ? calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: escortUnit.unitId, civ: input.civ, age, distance: input.distances.escortToRelic ?? input.distances.outboundToRelic, techIds: input.escortTechIds } })
    : null;
  const civHighlights = {
    burmeseRelicsVisibleAtStart: input.civ === 'Burmese',
    armenianFreeRelicNote: input.civ === 'Armenians' ? '亚美尼亚建造强化教堂后自动获得 1 件免费圣物，统计数量时请计入已存放总数，勿重复叠加。' : null,
    opponentHunsAtheismWarning: input.opponentCiv === 'Huns' ? '对手为匈奴，帝王时代无神论（Atheism）会使圣物产金与产食效率减半，请结合无神论状态核对收益。' : null,
    lithuanianAttackBonus: input.civ === 'Lithuanians' && income.lithuanian && validRelicIncomeData(input.relicData)
      ? { bonus: income.lithuanian.bonus, cap: income.lithuanian.cap, thresholds: income.lithuanian.thresholds, applicableUnitIds: input.relicData.lithuanians.units.map((u) => u.id) }
      : null,
  };
  const errors = [...income.errors, ...extraErrors];
  const status = errors.length > 0 || income.status === 'invalid' ? 'invalid' : income.status;
  return {
    status, civ: input.civ, age, relicCount: input.relicCount, holdMinutes: input.holdMinutes,
    collection: { monkAvailableAtAge, monkOutboundUnitId: MONK_UNIT_ID, monkReturnUnitId: MONK_CARRYING_RELIC_UNIT_ID, carryingRelicRuleNote: CARRYING_RELIC_RULE_NOTE, depositStartRuleNote: DEPOSIT_START_RULE_NOTE, monkRoundTrip, firstRelicCollectionSec, escortUnit, escortTravel },
    income, civHighlights,
    payback: status === 'invalid' ? null : buildRelicPayback(input.investment, status === 'valid' ? income.resources.Gold.perMinute : null, status === 'valid' ? income.resources.Food.perMinute : null, firstRelicCollectionSec),
    relicIncomeConfig: isGeneric ? null : calcConfig, errors,
    warnings: [...income.warnings, ...(monkAvailableAtAge ? [] : ['僧侣须城堡时代方可训练；当前仅展示护送探路与预设已存放圣物收益。'])],
  };
}
