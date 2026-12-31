/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」56 国定量比较表构建器（issue 2725）。
 * 严禁导入 sim2d-runtime 或 React；严格 2 列（列 1 拆车耗时 / 列 2 单座产速强制 neutral: true），
 * 互斥三栏 A 6 + B 5 + C 45 = 56 零重零漏，C 栏帝王五级零空洞回落（含重装骑马弩兵 2701）+ 11 项边角单位客观注记。
 */
import { civs, type Core } from '../data';
import { makeSimContext } from './simulator';
import {
  buildTargetFighter,
  evaluateAntiRamCombat,
  evaluateVanillaBaseline,
  resolveCivAntiRamRole,
  resolveTargetSpec,
  type FlankAntiRamState,
} from './strategyArenaFlankAntiRam';
import {
  computeAntiRamProductionLedger,
  computeImperialResearchLedger,
} from './strategyArenaFlankAntiRamEco';
import type {
  StrategyCivComparisonBadge,
  StrategyCivComparisonModel,
  StrategyCivComparisonRow,
  StrategyEvidenceDisclosureItem,
} from './strategyComparisonTypes';
import type { StrategyInvalidField } from './strategyRoute';
import type { Trees } from './types';

const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDmg = (n: number) => String(Number(n.toFixed(2)));

/** C 栏 11 项边角单位客观注记（全部写入对应文明展开依据，对齐 PRD 2.2 / UX 状态规格 #2）。 */
const C_EDGE_UNIT_NOTES: Readonly<Record<string, string>> = {
  Armenians: '边角核验：复合弓箭手无视护甲会被冲车与冲象抵抗，每箭仅 1 伤，无法单兵硬拆。',
  Incas: '边角核验：印加投石手为纯穿刺且仅对步兵有加成，打高远甲冲车同样仅 1 伤。',
  Spanish: '边角核验：西班牙征服者为纯穿刺火药单位，打轻冲与重冲受高远甲压制，仅适合游走清护航兵。',
  Portuguese: '边角核验：葡萄牙风琴炮带攻城武器护甲类，会吃轻冲 +40 / 重冲 +65 反克，不可单兵贴脸硬顶。',
  Khitans: '边角核验：契丹骆驼投石机偏中后期高成本攻城支援，非前中期单兵远程防冲车常规主线。',
  Mapuche: '边角核验：马普切掷石绳骑兵为穿刺远程，无对冲车额外穿透，前中期仍须配近战或城堡。',
  Jurchens: '边角核验：女真掷弹兵对高远甲冲车穿透有限且属帝王/高成本火药线，非前中期通用纯弓替代。',
  Turks: '边角核验：土耳其苏丹亲兵为穿刺火药单位，高远甲冲车仍大幅压缩其单发伤害，须配近战或手推炮。',
  Burmese: '边角核验：缅甸飞镖骑兵虽高穿刺伤，但面对冲车 180/195 远甲仍被压至保底，不具备单兵拆车能力。',
  Wu: '边角核验：吴火焰弓箭手偏对建筑与常规目标，单发仍受冲车高远甲限制，无法独自硬拆冲车。',
  Khmer: '边角核验：高棉重弩战象属跨系高成本城堡象兵，非标准单兵步弓参照；切重弩战象需单独筹备经济与防僧侣。',
};

const RELEVANCE_ORDER: Readonly<Record<string, number>> = {
  Bengalis: 100,
  Mongols: 99,
  Chinese: 98,
  Bohemians: 97,
  Cumans: 96,
  Varangians: 95,
  Malians: 94,
  Saracens: 93,
  Franks: 92,
  Gurjaras: 91,
  Shu: 90,
  Armenians: 50,
  Britons: 48,
  Mayans: 47,
  Vietnamese: 46,
};

export function buildFlankAntiRamComparisonModel(opts: {
  readonly state: FlankAntiRamState;
  readonly age: 3 | 4;
  readonly core: Core;
  readonly trees: Trees;
  readonly invalidFields?: readonly StrategyInvalidField[];
  readonly evidenceByCiv: ReadonlyMap<string, readonly StrategyEvidenceDisclosureItem[]>;
}): StrategyCivComparisonModel {
  const { state, age, core, trees, invalidFields = [], evidenceByCiv } = opts;
  const invalidParams = new Set(invalidFields.map((f) => f.param));
  const tgtBad = invalidParams.has('tgt') || invalidParams.has('age');

  const simCtx = makeSimContext(core.techs, trees);
  const targetSpec = resolveTargetSpec(state.tgt, age);
  const targetFighter = buildTargetFighter(simCtx, core, targetSpec);
  const baseline = evaluateVanillaBaseline(simCtx, core, age, targetFighter);

  const rows: StrategyCivComparisonRow[] = civs.map((c) => {
    const role = resolveCivAntiRamRole(core, trees, c.en, age);
    const combat = evaluateAntiRamCombat(simCtx, core, c.en, age, role.combatUnitId, role.trainUnitId, targetFighter);
    // 表内产速列恒按 1 座建筑计算，不随左栏 state.bld 放大
    const prod1 = computeAntiRamProductionLedger(core, trees, c.en, age, role.trainUnitId, role.buildingId, 1);
    const research = computeImperialResearchLedger(core, trees, c.en);

    const ttkRaw = combat.oneWayRes.time;
    const isHussite = c.en === 'Bohemians';
    const fullStr = fmtDmg(combat.perVolleyFull);
    const expStr = fmtDmg(combat.perVolleyExpected);
    const dmgPart = Math.abs(combat.perVolleyFull - combat.perVolleyExpected) > 1e-6
      ? `每轮全中 ${fullStr} 伤（期望 ${expStr}）`
      : `每轮 ${fullStr} 伤`;
    const subNoteParts = [`${dmgPart} · ${role.mechShort}`];
    if (isHussite) subNoteParts.push('理论满输出 · 忌贴脸须集群或拉扯');

    const unitLabel = combat.unit.zh;
    const mechText = role.shuCastlePending
      ? `${unitLabel}（城堡按弩手算，帝王解锁弩箭匣）`
      : `${unitLabel} · ${role.mechShort}`;

    const badges: StrategyCivComparisonBadge[] = prod1.available
      ? [
          { label: prod1.noFoodCost ? '不耗粮' : '耗粮', kind: prod1.noFoodCost ? 'side-yield' : 'neutral' },
          { label: role.buildingId === 82 ? '城堡' : '靶场', kind: role.buildingId === 82 ? 'system' : 'neutral' },
        ]
      : [{ label: role.buildingId === 82 ? '城堡' : '靶场', kind: role.buildingId === 82 ? 'system' : 'neutral' }];

    const atkSummary = Object.entries(combat.fighter.attack)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${k} ${v}`)
      .join(' / ');
    const edgeNote = C_EDGE_UNIT_NOTES[c.en];
    const saxonStcNote = c.en === 'Saxons'
      ? '撒克逊徒步士兵折价默认按开局保底 1 座 TC（-5%）计入；控 0–4 座 TC/城堡时单靶场需 10–8 民（城堡）/ 13–10 民（帝王）。'
      : '';
    const hussiteNote = isHussite
      ? ` 自身带攻城武器护甲，${targetSpec.shortLabel}打它有 +${combat.targetSiegeBonusAgainstSelf} 伤害，表内仅作理论满输出参考。`
      : '';
    const extraResearchText = research.note ?? `帝王全套战斗研究约 ${research.total.toLocaleString('zh-CN')} 资（一次投入，不计入训练价）。`;
    const prodEvidenceText = prod1.available
      ? `单座${prod1.buildingZh}训练 ${fmt1(prod1.trainSecSingle)} 秒（${fmt2(prod1.perMinSingle)} 名/分，${prod1.noFoodCost ? '训练不耗粮' : `耗粮 ${Math.round(prod1.foodCost)}`}）。`
      : `单座${prod1.buildingZh}产线暂不可用（${prod1.unavailableReason ?? '请核对解锁科技'}）。`;

    const calcEvidence: StrategyEvidenceDisclosureItem = {
      id: `far-row:${c.en}:${age}:${state.tgt}`,
      subject: `${c.zh} · ${unitLabel}（${age === 4 ? '帝王' : '城堡'}）`,
      condition: `满科单兵对白板${targetSpec.label}（首发零时刻静态拆车）· 单座${prod1.buildingZh}`,
      dataBasis: [
        `面板：${Math.round(combat.fighter.hp)} HP，近/远甲 ${combat.fighter.armor['近战'] ?? 0}/${combat.fighter.armor['穿刺'] ?? 0}，攻击（${atkSummary}），射程 ${combat.fighter.rng}，周期 ${fmt2(combat.cycleRof)} 秒。`,
        `拆车：${dmgPart}，1v1 需 ${ttkRaw !== null ? `${fmt1(ttkRaw)} 秒` : '无法单挑'}；${prodEvidenceText}`,
        extraResearchText,
        saxonStcNote,
        hussiteNote ? hussiteNote.trim() : '',
        edgeNote ?? '',
      ].filter(Boolean).join(' '),
      version: 'DE Update 188329',
      sourceLabel: 'DE 188329 战斗与生产数据派生',
      participates: 'calculated',
    };

    const hlItems = evidenceByCiv.get(c.en) ?? [];
    const evidenceItems: StrategyEvidenceDisclosureItem[] = [calcEvidence, ...hlItems];

    return {
      civEn: c.en,
      civZh: c.zh,
      py: c.py,
      pyi: c.pyi,
      mechanism: mechText,
      conditionNote: isHussite ? '理论满输出参考 · 忌 1v1 贴脸站桩' : undefined,
      featured: role.featured,
      groupKeys: [role.column],
      relevanceScore: RELEVANCE_ORDER[c.en] ?? (role.column === 'A' ? 90 : role.column === 'B' ? 85 : 10),
      cells: {
        ttk: tgtBad
          ? { kind: 'na', notApplicableReason: '目标或时代待修正' }
          : ttkRaw === null || !Number.isFinite(ttkRaw)
            ? { kind: 'na', notApplicableReason: '当前单位无法单挑该目标' }
            : {
                kind: 'numeric',
                primary: {
                  key: 'ttkSec',
                  rawValue: ttkRaw,
                  formattedValue: `${fmt1(ttkRaw)} 秒`,
                  unit: '秒',
                  decimals: 1,
                  direction: 'lower-better',
                  baselineId: 'far-vanilla',
                  deltaRaw: ttkRaw - baseline.timeSec,
                },
                subNote: subNoteParts.join(' · '),
              },
        rate: invalidParams.has('age')
          ? { kind: 'na', notApplicableReason: '时代待修正' }
          : !prod1.available
            ? { kind: 'na', notApplicableReason: prod1.unavailableReason ?? '当前产线暂不可用' }
            : {
                kind: 'numeric',
                primary: {
                  key: 'ratePerMin',
                  rawValue: prod1.perMinSingle,
                  formattedValue: `${fmt2(prod1.perMinSingle)} 名/分`,
                  unit: '名/分',
                  decimals: 2,
                  direction: 'neutral',
                  baselineId: null,
                  deltaRaw: null,
                  neutral: true,
                  neutralReason: '产速越高，供给压力越大。',
                },
                subNote: `${prod1.noFoodCost ? '不耗粮' : '耗粮'} · ${prod1.buildingZh}`,
              },
      },
      sideBadges: badges,
      evidenceItems,
    };
  });

  const ageZh = age === 4 ? '帝王时代' : '城堡时代';
  return {
    title: '56 国拆车对照',
    subtitle: '点文明代入己方，其他条件不变。展开依据查看面板与短板。',
    activeConditionLine: `当前对照：${ageZh} · 白板${targetSpec.label}（单兵静态首发零时刻）· 产速恒按 1 座建筑`,
    axisOrScopeLine: 'A 栏 6 国（双形态与远程近战）、B 栏 5 国（多弹丸与攻城穿透）、C 栏 45 国（常规纯弓对照，帝王五级回落含重装骑马弩兵，零空洞）。产速越高，供给压力越大，故不标优劣。',
    baselines: [{
      id: 'far-vanilla',
      label: `白板${baseline.unitZh}基准`,
      conditionSummary: tgtBad
        ? '目标或时代待修正'
        : `无文明加成满科${baseline.unitZh}（周期 ${fmt1(baseline.cycleRof)} 秒）对白板${targetSpec.shortLabel}：${fmt1(baseline.timeSec)} 秒（静态首发零时刻）`,
      valuesByMetric: { ttkSec: tgtBad ? null : baseline.timeSec },
      formattedByMetric: { ttkSec: tgtBad ? '待修正' : `${fmt1(baseline.timeSec)} 秒` },
    }],
    columns: [
      {
        key: 'ttk',
        label: '1v1 拆车耗时',
        hint: '与白板相比',
        primaryKind: 'numeric',
        primaryMetricKey: 'ttkSec',
        unit: '秒',
        decimals: 1,
        direction: 'lower-better',
        sortable: true,
      },
      {
        key: 'rate',
        label: '单座建筑产速',
        hint: '名/分 · 仅作参考',
        primaryKind: 'numeric',
        primaryMetricKey: 'ratePerMin',
        unit: '名/分',
        decimals: 2,
        direction: 'neutral',
        neutral: true,
        neutralReason: '产速越高，供给压力越大。',
        sortable: false,
      },
    ],
    allFilterLabel: '全部 (56)',
    featuredFilterLabel: '相关加成 (11)',
    groupFilters: [
      { key: 'A', label: 'A 双形态与远程近战 (6)' },
      { key: 'B', label: 'B 多弹丸与攻城穿透 (5)' },
      { key: 'C', label: 'C 常规纯弓对照 (45)' },
    ],
    rows,
    initialVisibleCount: 7,
    ...(tgtBad
      ? { scopeBanner: { message: '部分条件待修正，受影响比较列已暂停。', status: 'ready' as const } }
      : {}),
  };
}
