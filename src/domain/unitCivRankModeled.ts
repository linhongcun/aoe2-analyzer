/**
 * Issue 1494：单位各文明满科技对照已建模专属护甲类（armc）与克制伤害加成（bonus）增量派生与语义分段。
 * 纯领域子模块，无 React / UI / features 依赖；零硬编码单位、文明或科技 ID 白名单。
 */
import { MOUNTED_REDUCTION_CLASS } from './affects';
import { fmtTrim, RANK_EPS } from './civRankShared';
import { hasIgnoreArmor } from './damageCore';
import type { AutoOrigin } from './rankSource';
import { AGE_ZH } from './ratings';
import type { SimStep, SimTech } from './simulator';
import type { Effect, StatSet, Tech, Unit } from './types';

const INTERNAL_CLASS_RE = /^类别\d+$/;

export interface ModeledTagSegment {
  text: string;
  /** 本段之后是否需要间隔空格（对应 .ucr-seg-sp + 文本空格节点；顿号「、」后为 false）。 */
  spaceAfter: boolean;
}

export interface UnitCivRankModeledMech {
  /** 行内稳定去重与 React key（含 kind + sourceKey + 子键；跨文明共同项抑制统一按 label 判定）。 */
  key: string;
  kind: 'armc' | 'bonus-mul-all' | 'bonus-mul-subset' | 'bonus-add';
  sourceKind: 'civ' | 'tech-extra' | 'unique-tech' | 'own-team';
  originKey?: string;
  techId?: number;
  techZh?: string;
  /** 涉及的公开目标/护甲类别名（已过滤 /^类别\d+$/，按 u.atks / before.bonus 键序保留）。 */
  targets: string[];
  /** 行内标签展示纯文本（等价于 segments 拼接；亦作为跨文明全量共同项抑制的匹配键）。 */
  label: string;
  /** 360px 防溢出 .nw 语义分段数组。 */
  segments: ModeledTagSegment[];
  /** 桌面 hover title 与窄屏展开行 .ucr-detail-mech 共用的完整中文来源说明。 */
  detail: string;
}

type SourceKind = UnitCivRankModeledMech['sourceKind'];

interface ClassifiedSource {
  sourceKind: SourceKind;
  sourceKey: string;
  source: string;
  originKey?: string;
  techId?: number;
  techZh?: string;
}

interface TargetDelta {
  vs: string;
  mulRatio: number;
  hasMul: boolean;
  addDelta: number;
  hasAdd: boolean;
}

interface SourceBucket extends ClassifiedSource {
  armc: Map<string, TargetDelta>;
  bonus: Map<string, TargetDelta>;
}

const joinSegments = (segments: readonly ModeledTagSegment[]) => segments.map((s) => (s.spaceAfter ? `${s.text} ` : s.text)).join('');
const formatSigned = (n: number) => `${n > 0 ? '+' : ''}${fmtTrim(n, 1)}`;
const formatSignedPct = (ratio: number) => {
  const pct = (ratio - 1) * 100;
  return `${pct > 0 ? '+' : ''}${fmtTrim(pct, 1)}%`;
};

export function formatIgnoreArmorDetail(techZh: string): string {
  return `${techZh}：攻击无视目标近战/远程护甲（已计入模拟器与单位 PK）`;
}

export function hasMountedReductionArmc(mechs?: readonly UnitCivRankModeledMech[]): boolean {
  return Boolean(mechs?.some((m) => m.kind === 'armc' && m.targets.includes(MOUNTED_REDUCTION_CLASS)));
}

function classifyStep(step: SimStep, availById: ReadonlyMap<number, Tech>): ClassifiedSource | null {
  if (step.source.startsWith('文明加成：')) {
    return { sourceKind: 'civ', sourceKey: step.source, source: step.source };
  }
  if (step.source.startsWith('科技触发的文明加成：')) {
    const tech = step.techId !== undefined ? availById.get(step.techId) : undefined;
    return {
      sourceKind: 'tech-extra',
      sourceKey: `tech-extra:${step.techId ?? step.source}`,
      source: step.source,
      techId: step.techId,
      techZh: tech?.zh,
    };
  }
  if (step.source.startsWith('本方常驻团队加成：')) {
    return { sourceKind: 'own-team', sourceKey: step.source, source: step.source };
  }
  if (step.techId !== undefined) {
    const tech = availById.get(step.techId);
    if (tech?.type === 'UniqueTech') {
      return {
        sourceKind: 'unique-tech',
        sourceKey: `ut:${tech.id}`,
        source: step.source,
        techId: tech.id,
        techZh: tech.zh,
      };
    }
  }
  return null;
}

function buildArmcMechs(bucket: SourceBucket): UnitCivRankModeledMech[] {
  const out: UnitCivRankModeledMech[] = [];
  const prefix = bucket.techZh ? `${bucket.techZh}：` : `${bucket.source}；`;
  const techMeta = {
    ...(bucket.originKey ? { originKey: bucket.originKey } : {}),
    ...(bucket.techId !== undefined ? { techId: bucket.techId } : {}),
    ...(bucket.techZh ? { techZh: bucket.techZh } : {}),
  };
  for (const entry of bucket.armc.values()) {
    if (entry.hasAdd && Math.abs(entry.addDelta) > RANK_EPS) {
      const signed = formatSigned(entry.addDelta);
      const segments: ModeledTagSegment[] = bucket.techZh
        ? [
            { text: `${entry.vs} ${signed} ·`, spaceAfter: true },
            { text: bucket.techZh, spaceAfter: false },
          ]
        : [{ text: `${entry.vs} ${signed}`, spaceAfter: false }];
      const detail =
        entry.vs === MOUNTED_REDUCTION_CLASS && entry.addDelta > 0
          ? `${prefix}护甲类别「${entry.vs}」${signed}（受带此攻击的骑乘单位命中时伤害 -${fmtTrim(entry.addDelta, 1)}，已计入模拟器与单位 PK）`
          : `${prefix}护甲类别「${entry.vs}」${signed}（已计入模拟器与单位 PK）`;
      out.push({
        key: `armc:${bucket.sourceKey}:${entry.vs}`,
        kind: 'armc',
        sourceKind: bucket.sourceKind,
        ...techMeta,
        targets: [entry.vs],
        label: joinSegments(segments),
        segments,
        detail,
      });
    }
    if (entry.hasMul && Math.abs(entry.mulRatio - 1) > RANK_EPS) {
      const pctStr = formatSignedPct(entry.mulRatio);
      const segments: ModeledTagSegment[] = bucket.techZh
        ? [
            { text: `${entry.vs} ${pctStr} ·`, spaceAfter: true },
            { text: bucket.techZh, spaceAfter: false },
          ]
        : [{ text: `${entry.vs} ${pctStr}`, spaceAfter: false }];
      out.push({
        key: `armc-mul:${bucket.sourceKey}:${entry.vs}`,
        kind: 'armc',
        sourceKind: bucket.sourceKind,
        ...techMeta,
        targets: [entry.vs],
        label: joinSegments(segments),
        segments,
        detail: `${prefix}护甲类别「${entry.vs}」${pctStr}（已计入模拟器与单位 PK）`,
      });
    }
  }
  return out;
}

function buildBonusMechs(bucket: SourceBucket, basePositiveBonusKeys: readonly string[], ageLabel: string): UnitCivRankModeledMech[] {
  const out: UnitCivRankModeledMech[] = [];
  const techMeta = {
    ...(bucket.originKey ? { originKey: bucket.originKey } : {}),
    ...(bucket.techId !== undefined ? { techId: bucket.techId } : {}),
    ...(bucket.techZh ? { techZh: bucket.techZh } : {}),
  };
  const isUniqueTech = bucket.sourceKind === 'unique-tech' && Boolean(bucket.techZh);

  const mulGroups = new Map<string, string[]>();
  const addEntries: TargetDelta[] = [];
  for (const entry of bucket.bonus.values()) {
    if (entry.hasMul && Math.abs(entry.mulRatio - 1) > RANK_EPS) {
      const pctStr = formatSignedPct(entry.mulRatio);
      const list = mulGroups.get(pctStr);
      if (list) list.push(entry.vs);
      else mulGroups.set(pctStr, [entry.vs]);
    }
    if (entry.hasAdd && Math.abs(entry.addDelta) > RANK_EPS) addEntries.push(entry);
  }

  for (const [pctStr, targets] of mulGroups) {
    const isAll = mulGroups.size === 1 && basePositiveBonusKeys.length >= 2 && basePositiveBonusKeys.every((k) => targets.includes(k));
    if (isAll) {
      const segments: ModeledTagSegment[] = bucket.techZh
        ? [
            { text: '克制伤害', spaceAfter: true },
            { text: `${pctStr} ·`, spaceAfter: true },
            { text: bucket.techZh, spaceAfter: false },
          ]
        : [
            { text: '克制伤害', spaceAfter: true },
            { text: pctStr, spaceAfter: false },
          ];
      const detail = isUniqueTech
        ? `${bucket.techZh}：全部克制伤害 ${pctStr}（已计入模拟器与单位 PK）`
        : `${bucket.source}；${ageLabel}实算克制伤害 ${pctStr}（已计入模拟器与单位 PK）`;
      out.push({
        key: `bonus-mul-all:${bucket.sourceKey}:${pctStr}`,
        kind: 'bonus-mul-all',
        sourceKind: bucket.sourceKind,
        ...techMeta,
        targets,
        label: joinSegments(segments),
        segments,
        detail,
      });
    } else {
      const segments: ModeledTagSegment[] = targets.map((vs, idx) => {
        const prefix = idx === 0 ? '对' : '';
        const isLast = idx === targets.length - 1;
        return { text: isLast ? `${prefix}${vs}` : `${prefix}${vs}、`, spaceAfter: isLast };
      });
      if (bucket.techZh) {
        segments.push({ text: `${pctStr} ·`, spaceAfter: true }, { text: bucket.techZh, spaceAfter: false });
      } else {
        segments.push({ text: pctStr, spaceAfter: false });
      }
      const detail = isUniqueTech
        ? targets.length === 1
          ? `${bucket.techZh}：对${targets[0]}克制伤害 ${pctStr}（已计入模拟器与单位 PK）`
          : `${bucket.techZh}：对${targets.join('、')}克制伤害 ${pctStr}（仅作用于所列类别，已计入模拟器与单位 PK）`
        : `${bucket.source}；${ageLabel}实算对${targets.join('、')} ${pctStr}（已计入模拟器与单位 PK）`;
      out.push({
        key: `bonus-mul-subset:${bucket.sourceKey}:${pctStr}:${targets.join(',')}`,
        kind: 'bonus-mul-subset',
        sourceKind: bucket.sourceKind,
        ...techMeta,
        targets,
        label: joinSegments(segments),
        segments,
        detail,
      });
    }
  }

  if (addEntries.length > 0) {
    const parts = addEntries.map((e) => `对${e.vs} ${formatSigned(e.addDelta)}`);
    const targets = addEntries.map((e) => e.vs);
    const segments: ModeledTagSegment[] = parts.map((part, idx) => {
      const isLast = idx === parts.length - 1;
      if (!isLast) return { text: `${part}、`, spaceAfter: false };
      return bucket.techZh ? { text: `${part} ·`, spaceAfter: true } : { text: part, spaceAfter: false };
    });
    if (bucket.techZh) segments.push({ text: bucket.techZh, spaceAfter: false });
    const detail = isUniqueTech
      ? `${bucket.techZh}：${parts.join('、')}（已计入模拟器与单位 PK）`
      : bucket.sourceKind === 'own-team'
        ? `${bucket.source}；实算：${parts.join('、')}（已计入模拟器与单位 PK）`
        : `${bucket.source}；${ageLabel}实算：${parts.join('、')}（已计入模拟器与单位 PK）`;
    out.push({
      key: `bonus-add:${bucket.sourceKey}:${targets.join(',')}`,
      kind: 'bonus-add',
      sourceKind: bucket.sourceKind,
      ...techMeta,
      targets,
      label: joinSegments(segments),
      segments,
      detail,
    });
  }

  return out;
}

/** 统一追踪单文明 simulate() 轨迹中的无视护甲科技（ignoreArmorTech）与文明专属 armc/bonus 增量。 */
export function createUnitRankTraceCollector(u: Unit, avail: readonly SimTech[], age: number) {
  const intrinsicIgnoreArmor = hasIgnoreArmor(u.combatAbility);
  const availById = new Map<number, Tech>(avail.map((item) => [item.t.id, item.t]));
  const ageLabel = AGE_ZH[age] ?? `${age}时代`;
  const baseBonus: Record<string, number> = {};
  for (const [n, v] of u.atks) {
    if (n !== '近战' && n !== '穿刺') baseBonus[n] = v;
  }
  const basePositiveBonusKeys = Object.entries(baseBonus)
    .filter(([k, v]) => !INTERNAL_CLASS_RE.test(k) && v > RANK_EPS)
    .map(([k]) => k);
  const buckets = new Map<string, SourceBucket>();
  let ignoreArmorTech: string | undefined;
  let markedStep: { step: SimStep; origin: AutoOrigin } | undefined;
  const markOrigin = (step: SimStep, origin: AutoOrigin) => {
    markedStep = { step, origin };
  };

  const trace = (step: SimStep) => {
    const origin = markedStep?.step === step ? markedStep.origin : undefined;
    markedStep = undefined;
    if (!intrinsicIgnoreArmor) {
      const beforeOn = hasIgnoreArmor(step.before.ca);
      const afterOn = hasIgnoreArmor(step.after.ca);
      if (!beforeOn && afterOn && step.techId !== undefined) {
        ignoreArmorTech = availById.get(step.techId)?.zh;
      } else if (beforeOn && !afterOn) {
        ignoreArmorTech = undefined;
      }
    }
    if (step.effects && !step.effects.some((e) => e.s === 'armc' || e.s === 'bonus')) return;
    const classified = classifyStep(step, availById);
    if (!classified) return;
    if (origin) {
      classified.sourceKey = origin.key;
      classified.originKey = origin.key;
    }

    for (const field of ['armc', 'bonus'] as const) {
      const beforeMap = step.before[field];
      const afterMap = step.after[field];
      const keys = new Set([...Object.keys(beforeMap), ...Object.keys(afterMap)]);
      for (const k of keys) {
        if (INTERNAL_CLASS_RE.test(k)) continue;
        const beforeVal = beforeMap[k] ?? 0;
        const afterVal = afterMap[k] ?? 0;
        const diff = afterVal - beforeVal;
        if (Math.abs(diff) <= RANK_EPS) continue;
        const matchedFx = (step.effects ?? []).filter((e): e is Extract<Effect, { s: 'armc' | 'bonus' }> => e.s === field && e.vs === k);
        const isMul = matchedFx.length > 0 && matchedFx.every((e) => e.op === 'mul') && Math.abs(beforeVal) > RANK_EPS;
        let bucket = buckets.get(classified.sourceKey);
        if (!bucket) {
          bucket = { ...classified, armc: new Map(), bonus: new Map() };
          buckets.set(classified.sourceKey, bucket);
        }
        const fieldMap = bucket[field];
        let entry = fieldMap.get(k);
        if (!entry) {
          entry = { vs: k, mulRatio: 1, hasMul: false, addDelta: 0, hasAdd: false };
          fieldMap.set(k, entry);
        }
        if (isMul) {
          entry.mulRatio *= afterVal / beforeVal;
          entry.hasMul = true;
        } else {
          entry.addDelta += diff;
          entry.hasAdd = true;
        }
      }
    }
  };

  const finish = (finalStats: StatSet): { ignoreArmorTech?: string; modeledMechs?: UnitCivRankModeledMech[] } => {
    if (intrinsicIgnoreArmor || !hasIgnoreArmor(finalStats.ca)) ignoreArmorTech = undefined;
    const modeledMechs: UnitCivRankModeledMech[] = [];
    for (const bucket of buckets.values()) {
      modeledMechs.push(...buildArmcMechs(bucket), ...buildBonusMechs(bucket, basePositiveBonusKeys, ageLabel));
    }
    return {
      ...(ignoreArmorTech ? { ignoreArmorTech } : {}),
      ...(modeledMechs.length ? { modeledMechs } : {}),
    };
  };

  return { trace, markOrigin, finish };
}

/** 全部可训练文明行（>= 2 行）共同命中的同类标签自动抑制，避免未来数据刷屏；单文明时代不抑制。 */
export function suppressCommonModeledMechs(rows: { modeledMechs?: UnitCivRankModeledMech[] }[]): void {
  if (rows.length < 2) return;
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.modeledMechs?.length) continue;
    const seen = new Set<string>();
    for (const mech of row.modeledMechs) {
      if (seen.has(mech.label)) continue;
      seen.add(mech.label);
      counts.set(mech.label, (counts.get(mech.label) ?? 0) + 1);
    }
  }
  const common = new Set<string>();
  for (const [label, count] of counts) {
    if (count === rows.length) common.add(label);
  }
  if (!common.size) return;
  for (const row of rows) {
    if (!row.modeledMechs?.length) continue;
    const kept = row.modeledMechs.filter((m) => !common.has(m.label));
    if (kept.length) row.modeledMechs = kept;
    else delete row.modeledMechs;
  }
}
