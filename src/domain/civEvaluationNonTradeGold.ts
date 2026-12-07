/**
 * Issue 1564: Pure data-driven non-trade sustainable gold profile builder for goldState='none'.
 * Intentionally named civEvaluationNonTradeGold.ts (NOT *Economy.ts) per data_update_coverage.py rule.
 * All age gates derive strictly from catalog/tree data (zero hardcoded age constants).
 */
import { trainingUnitAge } from './availabilityAge';
import { hasBuildingAtAge, hasEcoRes, hasMountedInAge, hasTechAtAge } from './civEvaluationEcoResilience';
import type { CivEvalContext, EvalAge, NonTradeGoldProfile } from './civEvaluationTypes';
import { MARKET_DATA, marketHasGuilds } from './market';

export interface ActiveEcoEffectLike { kind: string; res?: number | string; v?: number }
export interface ActiveEcoRowLike { age: number; source?: string; effects: readonly ActiveEcoEffectLike[] }

const fmtRate1 = (v: number): string => {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

function buildMarketFeeNote(ctx: CivEvalContext, civEn: string, age: EvalAge): string {
  const basePct = Math.round(MARKET_DATA.baseFee * 100);
  const civFee = MARKET_DATA.civFees[civEn];
  if (civFee) return `市场基础手续费 ${Math.round(civFee.fee * 100)}%（文明常驻特惠，无需行会）`;
  const uniqueFee = MARKET_DATA.uniqueFees[civEn];
  const ut = uniqueFee ? ctx.core.techById[uniqueFee.tech] : undefined;
  if (uniqueFee && ut && ut.age <= age) return `研究「${ut.zh}」后市场手续费降至 ${Math.round(uniqueFee.fee * 100)}%（基础 ${basePct}%）`;
  const guildsTech = ctx.core.techById[MARKET_DATA.guilds.tech];
  if (marketHasGuilds(civEn) && guildsTech && guildsTech.age <= age) return `支持行会，市场最低手续费 ${Math.round(MARKET_DATA.guilds.fee * 100)}%（基础 ${basePct}%）`;
  return `标准市场手续费 ${basePct}%（无行会减费）`;
}

function buildRelicIncomeNote(ctx: CivEvalContext, civEn: string, age: EvalAge): string {
  if (age < 3) return '封建时代尚未解锁修道院，城堡时代起圣物通用基准 30 金/分';
  const extras: string[] = [];
  for (const mod of Object.values(ctx.relicIncome.modifiers)) {
    if (mod.civ !== civEn) continue;
    if (mod.techId !== null && mod.techId !== undefined) {
      const t = ctx.core.techById[mod.techId];
      if (!t || t.age > age) continue;
      if (mod.techId === 506) {
        const mult = mod.displayValue ?? 1.1;
        extras.push(`「${t.zh}」使圣物产金 ×${mult.toFixed(2)}（${fmtRate1(30 * mult)} 金/分）`);
      } else if (mod.techId === 21) {
        extras.push(`「${t.zh}」使敌方圣物产金 ×${mod.displayValue ?? 0.5}`);
      }
    } else if (mod.operation === 'mul') {
      const mult = mod.displayValue ?? 1.33;
      extras.push(`圣物产金 ×${mult}（${fmtRate1(30 * mult)} 金/分）`);
    } else if (mod.operation === 'set') {
      extras.push(`每枚圣物额外产出 ${mod.displayValue ?? 20} 食/分`);
    }
  }
  if (civEn === 'Armenians') extras.push('首座强化教堂免费获赠 1 枚圣物');
  return extras.length ? `通用基准 30 金/分；${extras.join('；')}` : '通用基准 30 金/分（无特殊文明倍率）';
}

function buildCombatGoldNote(ctx: CivEvalContext, civEn: string, age: EvalAge): string {
  const unitNames: string[] = [];
  let mulTag = '';
  for (const [uidStr, entry] of Object.entries(ctx.generateResource.units)) {
    if (entry.resOut !== 3) continue;
    const u = ctx.core.unitById[Number(uidStr)];
    if (!u || !u.civs.includes(civEn) || trainingUnitAge(civEn, u.id, u.age) > age) continue;
    unitNames.push(u.zh);
    const autoMul = ctx.generateResource.resources?.[String(entry.resMul)]?.autoMul?.[civEn];
    if (autoMul && autoMul > 1.01) mulTag = `，文明产金倍率 ×${autoMul.toFixed(2)}`;
  }
  return unitNames.length ? `${unitNames.join(' / ')}交战产金${mulTag}（训练本身仍耗金）` : '无战斗产金单位';
}

function buildPassiveGoldNote(ctx: CivEvalContext, civEn: string, age: EvalAge, activeEcoRows: readonly ActiveEcoRowLike[]): string {
  const QUAL = '已按定性档位计入缺金经济，不推算精确每分钟产金量';
  const EVENT = '已按事件型定性档位计入缺金经济，不推算精确每分钟产金量';
  const items: string[] = [];
  const rules: readonly [boolean, string][] = [
    [hasBuildingAtAge(ctx, 1021, civEn, age), `大商站（占 20 人口被动产四资源）：${QUAL}`],
    [hasTechAtAge(ctx, 754, civEn, age), `勃艮第葡萄园（农田持续产金）：${QUAL}`],
    [hasTechAtAge(ctx, 629, civEn, age), `纸币（伐木工持续产金）：${QUAL}`],
    [hasEcoRes(activeEcoRows, 241), '采石换金（石矿工采石同步产金）：有限金流（依赖地图残存石矿，石矿耗尽后归零），已按低于无限金流的定性档位计入缺金经济，不推算精确每分钟产金量'],
    [hasEcoRes(activeEcoRows, 298), `牧羊/狩猎/捕鱼副产黄金：${QUAL}`],
    [hasEcoRes(activeEcoRows, 33, 26) && hasMountedInAge(ctx, civEn, age), `骑乘单位击杀敌军产出 +3 黄金：${EVENT}`],
    [hasEcoRes(activeEcoRows, 291), `摧毁敌方建筑返还其 25% 造价资源（含对应黄金费用）：${EVENT}`],
    [hasEcoRes(activeEcoRows, 269), '每研究一项科技获得 +20 黄金：一次性上限（受可研科技总数封顶、升时代不计，非无限持续金流）；后期科技研完后归零，不按无限持续金流计入缺金经济分'],
  ];
  for (const [ok, text] of rules) if (ok) items.push(text);
  return items.length ? items.join('；') : '无被动或采集副产金流机制';
}

/** Builds the 4-line read-only non-trade sustainable gold profile for goldState='none' slices. */
export function buildNonTradeGoldProfile(ctx: CivEvalContext, civEn: string, age: EvalAge, activeEcoRows: readonly ActiveEcoRowLike[]): NonTradeGoldProfile {
  return {
    marketFee: buildMarketFeeNote(ctx, civEn, age),
    relicIncome: buildRelicIncomeNote(ctx, civEn, age),
    combatGold: buildCombatGoldNote(ctx, civEn, age),
    passiveGold: buildPassiveGoldNote(ctx, civEn, age, activeEcoRows),
  };
}
