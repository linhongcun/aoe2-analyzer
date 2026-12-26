/**
 * issue 2586 / issue 2635：混编页精选 12 组 1v1 高光战术预设（5 组趣味阵地新战例置顶 + 原 7 组保留）、动态帝王满战斗科技派生与单步撤销快照辅助。
 * 产品定案（选项 A）：既有预设罗马 36 重型弩炮 vs 法兰克 28 游侠（窄口反转），既有预设 5 省略攻城科技 489。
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
  readonly kite?: true;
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
    id: 'malians-tigui-tc-push',
    name: '蛮王前线城镇中心',
    conditionTag: '平地开阔 · 驻村满箭城镇中心',
    summary: '马里 1 阵前城镇中心（驻 10 村民）+ 16 重装骆驼兵 + 20 精锐飞刀女兵 vs 西班牙 4 重型冲车 + 20 游侠',
    fieldCountLabel: '野战 36 兵（另驻 10 村）vs 24 兵',
    a: {
      civ: 'Malians',
      rows: [{ uid: '330', qty: '16' }, { uid: '1015', qty: '20' }],
      buildings: [{ bid: '109', pos: 'front', garrison: [{ uid: '83', qty: '10' }] }],
    },
    b: { civ: 'Spanish', rows: [{ uid: '548', qty: '4' }, { uid: '569', qty: '20' }] },
  },
  {
    id: 'koreans-eupseong-fire-lancer-keep',
    name: '邑城火矛箭塔',
    conditionTag: '平地开阔 · 13 射程双塔',
    summary: '高丽 2 阵前大型箭塔（各驻 5 精锐火矛兵）+ 25 精锐火矛兵 vs 西班牙 4 重型冲车 + 20 游侠',
    fieldCountLabel: '野战 25 兵（另驻 10 名）vs 24 兵',
    a: {
      civ: 'Koreans',
      rows: [{ uid: '1903', qty: '25' }],
      buildings: [
        { bid: '235', pos: 'front', garrison: [{ uid: '1903', qty: '5' }] },
        { bid: '235', pos: 'front', garrison: [{ uid: '1903', qty: '5' }] },
      ],
    },
    b: { civ: 'Spanish', rows: [{ uid: '548', qty: '4' }, { uid: '569', qty: '20' }] },
  },
  {
    id: 'saxons-retainer-double-keep',
    name: '双箭塔盾墙扈从',
    conditionTag: '平地开阔 · 对手拉扯',
    summary: '撒克逊人 2 阵前大型箭塔（各驻 5 精锐扈从部队）+ 30 精锐扈从部队 vs 不列颠 25 长戟兵 + 30 劲弩手（拉扯）',
    fieldCountLabel: '野战 30 兵（另驻 10 名）vs 55 兵',
    note: '含箭矢随机掷骰，默认单局与多局均值可能存在自然差异。',
    a: {
      civ: 'Saxons',
      rows: [{ uid: '2706', qty: '30' }],
      buildings: [
        { bid: '235', pos: 'front', garrison: [{ uid: '2706', qty: '5' }] },
        { bid: '235', pos: 'front', garrison: [{ uid: '2706', qty: '5' }] },
      ],
    },
    b: { civ: 'Britons', rows: [{ uid: '359', qty: '25' }, { uid: '492', qty: '30' }], kite: true },
  },
  {
    id: 'spanish-supremacy-villager-keep',
    name: '霸权村民拆迁塔阵',
    conditionTag: '平地开阔 · 双塔驻村民',
    summary: '西班牙 2 阵前大型箭塔（各驻 5 村民）+ 60 村民 vs 西班牙 4 重型冲车 + 20 游侠',
    fieldCountLabel: '野战 60 村（另驻 10 村）vs 24 兵',
    a: {
      civ: 'Spanish',
      rows: [{ uid: '83', qty: '60' }],
      buildings: [
        { bid: '235', pos: 'front', garrison: [{ uid: '83', qty: '5' }] },
        { bid: '235', pos: 'front', garrison: [{ uid: '83', qty: '5' }] },
      ],
    },
    b: { civ: 'Spanish', rows: [{ uid: '548', qty: '4' }, { uid: '569', qty: '20' }] },
  },
  {
    id: 'byzantines-greek-fire-bbt',
    name: '希腊之火溅射炮塔',
    conditionTag: '平地开阔 · 双炮塔无驻军',
    summary: '拜占庭 2 阵前炮塔（无驻军）+ 24 精锐甲胄骑兵 vs 西班牙 4 重型冲车 + 20 游侠',
    fieldCountLabel: '野战 24 兵（另 2 座炮塔）vs 24 兵',
    a: {
      civ: 'Byzantines',
      rows: [{ uid: '553', qty: '24' }],
      buildings: [{ bid: '236', pos: 'front' }, { bid: '236', pos: 'front' }],
    },
    b: { civ: 'Spanish', rows: [{ uid: '548', qty: '4' }, { uid: '569', qty: '20' }] },
  },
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
    conditionTag: '平地开阔 · 1 教堂存 3 圣物（无箭塔）',
    summary: '格鲁吉亚 1 阵前强化教堂（存 3 圣物、无箭塔）+ 20 精锐莫纳斯帕 vs 法兰克 25 游侠',
    fieldCountLabel: '野战 20 兵（另存 3 圣物）vs 25 兵',
    note: '与趣味版（5 圣物＋斯万箭塔＋25 莫纳斯帕）配置不同，勿同名混淆。',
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
    ...(spec.kite ? { kite: true } : {}),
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
