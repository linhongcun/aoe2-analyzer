/** Fixed DE188329 source admission for the current templates with no livestock garrison. */
import type { BuildOrder } from './buildOrder';
import type { EcoData, EffectRow } from './buildSim';
import { admitBonusRows, canonicalEqual, datCmd, MILLS, rawDatTech, stripEffectLabels, type RawDatTech } from './civEcoSourceHelpers';

export type GurjaraRawTech = RawDatTech;
export const GURJARA_SOURCE_REASON = '瞿折罗起始果丛或磨坊驻畜缺少完整已核来源，未计入';
export const GURJARA_ACTION_REASON = '瞿折罗驻畜或新增动作尚未模拟，未支持此方案';
export const GURJARA_OPENING_NOTE = '当前模板未驻畜；驻畜收益、额外果丛及耗尽未模拟';
export const GURJARA_KNIGHT_NOTE = '瞿折罗没有骑士；骑士方案仅供通用模板经济估算';
export const GURJARA_BUSH_NOTE = '资源不耗尽模型未计额外果丛收益，也未将果丛折算为起始库存';
export const GURJARA_GARRISON_NOTE = '当前8套模板未驻畜，未计算驻畜收益';
export const GURJARA_MODEL_NOTE =
  '普通起始为3名村民和1名骆驼斥候，人口4/5，库存不变。沿用本站资源不耗尽与固定距离模型；没有自动驻畜、被动食物或额外果丛库存收益，未模拟家畜实体、逐笔收入或客户端逐帧行为。';
const IDS = [856, 857];
const ACTIONS = new Set(['gather', 'build', 'train', 'research', 'upgrade', 'ageUp', 'lure', 'marketTrade']);

function expected(id: number): { raw: GurjaraRawTech; effects: EffectRow['effects'] } | null {
  if (!IDS.includes(id)) return null;
  const g = id === 856;
  return {
    raw: rawDatTech(
      id,
      42,
      g ? 871 : 872,
      g ? [] : [639, 307],
      g ? 0 : 2,
      g
        ? [...MILLS.map((m) => datCmd(0, m, -1, 30, 16)), ...MILLS.map((m) => datCmd(0, m, -1, 2, 10)), datCmd(1, 254, 0, -1, 15)]
        : [datCmd(1, 234, 0, -1, 1), datCmd(7, 1549, 619, 2, 0)],
    ),
    effects: [{ kind: 'res', res: g ? 254 : 234, op: 'set', v: g ? 15 : 1 }],
  };
}

const validRow = (row: EffectRow): boolean => {
  const source = Array.isArray(row.effects) ? expected(row.tech ?? -1) : null;
  return (
    !!source &&
    row.source === 'bonus' &&
    row.age === 1 &&
    canonicalEqual(row.requires, source.raw.requires) &&
    canonicalEqual(row.gurjaraTech, source.raw) &&
    canonicalEqual(stripEffectLabels(row.effects), source.effects)
  );
};

export const hasGurjaraMarker = (row: EffectRow): boolean => 'gurjaraTech' in row || IDS.includes(row.tech ?? -1);
export function gurjaraContext(eco: EcoData) {
  const rows = eco.civEco.Gurjaras ?? [];
  const admitted = admitBonusRows(rows, IDS, validRow);
  const complete = admitted.size === IDS.length && rows.every((row) => !('gurjaraTech' in row) || IDS.includes(row.tech ?? -1));
  return { admitted, complete, reasons: complete ? [] : [GURJARA_SOURCE_REASON] };
}
export const gurjaraOrdersSupported = (orders: readonly BuildOrder[]): boolean =>
  orders.every((order) => order.steps.every((step) => step.actions.every((action) => ACTIONS.has(action.type))));
export const gurjaraRowAllowed = (row: EffectRow, civ?: string, context?: ReturnType<typeof gurjaraContext>): boolean =>
  !hasGurjaraMarker(row) || (civ === 'Gurjaras' && context?.admitted.get(row.tech ?? -1) === row);
export function gurjaraRowClass(
  row: EffectRow,
  civ?: string,
  context?: ReturnType<typeof gurjaraContext>,
): { kind: 'irrelevant' | 'unhandled'; reason: string } | null {
  if (!hasGurjaraMarker(row)) return null;
  if (!gurjaraRowAllowed(row, civ, context)) return { kind: 'unhandled', reason: GURJARA_SOURCE_REASON };
  return { kind: 'irrelevant', reason: row.tech === 856 ? GURJARA_GARRISON_NOTE : GURJARA_BUSH_NOTE };
}
export const gurjaraNotes = (eco: EcoData, boId?: string): string[] =>
  gurjaraContext(eco).complete ? [GURJARA_OPENING_NOTE, ...(boId === 'fast-castle-knights' ? [GURJARA_KNIGHT_NOTE] : [])] : [];
