/**
 * issue 2586：混编页精选 7 组 1v1 高光战术预设、动态帝王满战斗科技派生与单步撤销快照辅助。
 * 产品定案（选项 A）：预设 2 为罗马 36 重型弩炮 vs 法兰克 28 游侠（窄口反转），预设 5 省略攻城科技 489。
 */
import type { Core } from '../../../data';
import { militaryTechAge } from '../../../domain/availabilityAge';
import type { MixedBuildingInput, MixedDuelInput, MixedSideInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE } from '../../../domain/mixedFight';
import type { SimContext } from '../../../domain/simulator';
import { isPresetSelectableMixedTech, resolveMixedSide } from './mixedDuel';
import type { MixedSteadyOriginSession } from './mixedQuickLoadBridge';

export interface MixedPresetSideSpec {
  readonly civ: string;
  readonly rows: readonly { readonly uid: string; readonly qty: string }[];
  readonly buildings?: readonly MixedBuildingInput[];
  readonly omitTechIds?: readonly string[];
}

export interface MixedHighlightPreset {
  readonly id: string;
  readonly name: string;
  readonly conditionTag: string;
  readonly summary: string;
  readonly fieldCountLabel: string;
  readonly note?: string;
  readonly a: MixedPresetSideSpec;
  readonly b: MixedPresetSideSpec;
  readonly elevation?: 'a' | 'b';
  readonly terrain?: 'chokepoint';
  readonly staggered?: 'a' | 'b' | 'ab';
}

export const MIXED_HIGHLIGHT_PRESETS: readonly MixedHighlightPreset[] = [
  {
    id: 'high-ground-monaspa',
    name: '高地反杀',
    conditionTag: 'A 占高地',
    summary: '格鲁吉亚 36 精锐莫纳斯帕 vs 印度斯坦 33 帝王骆驼兵',
    fieldCountLabel: '野战 36 兵 vs 33 兵',
    a: { civ: 'Georgians', rows: [{ uid: '1805', qty: '36' }] },
    b: { civ: 'Hindustanis', rows: [{ uid: '207', qty: '33' }] },
    elevation: 'a',
  },
  {
    id: 'choke-scorpion',
    name: '窄口穿透',
    conditionTag: '窄口 4.0 格',
    summary: '罗马 36 重型弩炮 vs 法兰克 28 游侠',
    fieldCountLabel: '野战 36 兵 vs 28 兵',
    a: { civ: 'Romans', rows: [{ uid: '542', qty: '36' }] },
    b: { civ: 'Franks', rows: [{ uid: '569', qty: '28' }] },
    terrain: 'chokepoint',
  },
  {
    id: 'split-stagger-arb',
    name: '分侧散阵',
    conditionTag: '仅 A 散阵',
    summary: '不列颠 40 劲弩手 vs 凯尔特 25 长戟兵 + 6 中型投石车',
    fieldCountLabel: '野战 40 兵 vs 31 兵',
    a: { civ: 'Britons', rows: [{ uid: '492', qty: '40' }] },
    b: { civ: 'Celts', rows: [{ uid: '359', qty: '25' }, { uid: '550', qty: '6' }] },
    staggered: 'a',
  },
  {
    id: 'rear-aura-caocao',
    name: '后排光环',
    conditionTag: '平地开阔 · 曹操末行',
    summary: '魏 40 精锐虎豹骑 + 59 鲜卑掠骑兵 + 1 曹操 vs 法兰克 65 游侠',
    fieldCountLabel: '野战 100 兵 vs 65 兵',
    note: '曹操位于输入末行，近战站位仍在虎豹骑与鲜卑掠骑兵之后。',
    a: { civ: 'Wei', rows: [{ uid: '1951', qty: '40' }, { uid: '1952', qty: '59' }, { uid: '1954', qty: '1' }] },
    b: { civ: 'Franks', rows: [{ uid: '569', qty: '65' }] },
  },
  {
    id: 'bleed-reflect',
    name: '流血与反伤',
    conditionTag: '平地开阔',
    summary: '契丹 30 精锐辽刀兵 vs 条顿 22 精锐条顿骑士',
    fieldCountLabel: '野战 30 兵 vs 22 兵',
    a: { civ: 'Khitans', rows: [{ uid: '1922', qty: '30' }] },
    b: { civ: 'Teutons', rows: [{ uid: '554', qty: '22' }], omitTechIds: ['489'] },
  },
  {
    id: 'front-crenellations-castle',
    name: '阵前开垛口堡垒',
    conditionTag: '平地开阔 · 含阵前城堡',
    summary: '条顿 1 阵前城堡（驻 10 精锐条顿骑士）+ 20 精锐条顿骑士 vs 法兰克 40 游侠',
    fieldCountLabel: '野战 20 兵（另驻 10 名）vs 40 兵',
    a: {
      civ: 'Teutons',
      rows: [{ uid: '554', qty: '20' }],
      buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '554', qty: '10', entry: 'enter' }] }],
    },
    b: { civ: 'Franks', rows: [{ uid: '569', qty: '40' }] },
  },
  {
    id: 'fortified-church-push',
    name: '强化教堂推进',
    conditionTag: '平地开阔 · 存 3 圣物',
    summary: '格鲁吉亚 1 阵前强化教堂（存 3 圣物）+ 20 精锐莫纳斯帕 vs 法兰克 25 游侠',
    fieldCountLabel: '野战 20 兵（另存 3 圣物）vs 25 兵',
    a: {
      civ: 'Georgians',
      rows: [{ uid: '1805', qty: '20' }],
      buildings: [{ bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '3', entry: 'deposit' }] }],
    },
    b: { civ: 'Franks', rows: [{ uid: '569', qty: '25' }] },
  },
] as const;

export interface MixedPresetUndoSnapshot {
  readonly presetId: string;
  readonly presetName: string;
  readonly fieldSummary: string;
  readonly prevRaw: string;
  readonly prevInput: MixedDuelInput;
  readonly prevWasSubmitted: boolean;
  readonly prevHadRun: boolean;
  readonly prevBPending: boolean;
  readonly prevNotice: string | null;
  readonly prevSteadyOrigin: MixedSteadyOriginSession | null;
}

function buildPresetSide(ctx: SimContext, core: Core, spec: MixedPresetSideSpec, side: 'a' | 'b'): MixedSideInput {
  const baseSide: MixedSideInput = {
    civ: spec.civ,
    age: '4',
    techs: [],
    rows: spec.rows.map((r) => ({ uid: r.uid, qty: r.qty })),
    ...(spec.buildings?.length
      ? {
          buildings: spec.buildings.map((b) => ({
            bid: b.bid,
            pos: b.pos,
            ...(b.garrison?.length ? { garrison: b.garrison.map((g) => ({ ...g })) } : {}),
          })),
        }
      : {}),
  };
  const view = resolveMixedSide(ctx, core, baseSide, side);
  const omit = new Set(spec.omitTechIds ?? []);
  const techs = view.techs
    .filter((o) => isPresetSelectableMixedTech(o) && militaryTechAge(spec.civ, o.t.id, o.t.age) <= 4 && !omit.has(String(o.t.id)))
    .map((o) => String(o.t.id));
  return { ...baseSide, techs };
}

/** 按当前补丁数据动态派生预设完整帝王满战斗科技输入并做严格零错误校验。 */
export function buildMixedPresetInput(
  ctx: SimContext,
  core: Core,
  dataVersion: string,
  preset: MixedHighlightPreset,
): { readonly ok: true; readonly input: MixedDuelInput } | { readonly ok: false; readonly errors: readonly string[] } {
  const a = buildPresetSide(ctx, core, preset.a, 'a');
  const b = buildPresetSide(ctx, core, preset.b, 'b');
  const input: MixedDuelInput = {
    rule: MIXED_RULE,
    data: dataVersion,
    a,
    b,
    ...(preset.elevation ? { elevation: preset.elevation } : {}),
    ...(preset.terrain ? { terrain: preset.terrain } : {}),
    ...(preset.staggered ? { staggered: preset.staggered } : {}),
  };
  const va = resolveMixedSide(ctx, core, a, 'a');
  const vb = resolveMixedSide(ctx, core, b, 'b');
  const errors = [...va.errors, ...vb.errors].map((e) => e.message);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, input };
}
