/** Issue 1494：单位各文明满科技对照已建模专属护甲类（armc）与克制伤害加成（bonus）增量派生与语义分段。 */
import { MOUNTED_REDUCTION_CLASS } from './affects';
import { fmtTrim, RANK_EPS } from './civRankShared';
import { hasIgnoreArmor } from './damageCore';
import type { AutoOrigin } from './rankSource';
import { AGE_ZH } from './ratings';
import type { SimStep, SimTech } from './simulator';
import type { Effect, StatSet, Tech, Unit } from './types';

const INTERNAL_CLASS_RE = /^类别\d+$/;
export interface ModeledTagSegment { text: string; spaceAfter: boolean; }
export interface UnitCivRankModeledMech {
  key: string; kind: 'armc' | 'bonus-mul-all' | 'bonus-mul-subset' | 'bonus-add';
  sourceKind: 'civ' | 'tech-extra' | 'unique-tech' | 'own-team'; originKey?: string; techId?: number; techZh?: string;
  targets: string[]; label: string; segments: ModeledTagSegment[]; detail: string;
}

type SourceKind = UnitCivRankModeledMech['sourceKind'];
interface ClassifiedSource { sourceKind: SourceKind; sourceKey: string; source: string; originKey?: string; techId?: number; techZh?: string; }
interface TargetDelta { vs: string; mulRatio: number; hasMul: boolean; addDelta: number; hasAdd: boolean; }
interface SourceBucket extends ClassifiedSource { armc: Map<string, TargetDelta>; bonus: Map<string, TargetDelta>; }

const joinSegments = (segments: readonly ModeledTagSegment[]) => segments.map((s) => (s.spaceAfter ? `${s.text} ` : s.text)).join('');
const formatSigned = (n: number) => `${n > 0 ? '+' : ''}${fmtTrim(n, 1)}`;
const formatSignedPct = (ratio: number) => { const pct = (ratio - 1) * 100; return `${pct > 0 ? '+' : ''}${fmtTrim(pct, 1)}%`; };
const bucketMeta = (b: SourceBucket) => ({ ...(b.originKey ? { originKey: b.originKey } : {}), ...(b.techId !== undefined ? { techId: b.techId } : {}), ...(b.techZh ? { techZh: b.techZh } : {}) });

export const formatIgnoreArmorDetail = (techZh: string): string => `${techZh}：攻击无视目标近战/远程护甲（已计入模拟器与单位 PK）`;
export const hasMountedReductionArmc = (mechs?: readonly UnitCivRankModeledMech[]): boolean => Boolean(mechs?.some((m) => m.kind === 'armc' && m.targets.includes(MOUNTED_REDUCTION_CLASS)));

function classifyStep(step: SimStep, availById: ReadonlyMap<number, Tech>): ClassifiedSource | null {
  if (step.source.startsWith('文明加成：')) return { sourceKind: 'civ', sourceKey: step.source, source: step.source };
  if (step.source.startsWith('科技触发的文明加成：')) {
    const tech = step.techId !== undefined ? availById.get(step.techId) : undefined;
    return { sourceKind: 'tech-extra', sourceKey: `tech-extra:${step.techId ?? step.source}`, source: step.source, techId: step.techId, techZh: tech?.zh };
  }
  if (step.source.startsWith('本方常驻团队加成：')) return { sourceKind: 'own-team', sourceKey: step.source, source: step.source };
  const tech = step.techId !== undefined ? availById.get(step.techId) : undefined;
  return tech?.type === 'UniqueTech' ? { sourceKind: 'unique-tech', sourceKey: `ut:${tech.id}`, source: step.source, techId: tech.id, techZh: tech.zh } : null;
}

function buildArmcMechs(bucket: SourceBucket): UnitCivRankModeledMech[] {
  const out: UnitCivRankModeledMech[] = [], prefix = bucket.techZh ? `${bucket.techZh}：` : `${bucket.source}；`, meta = bucketMeta(bucket);
  const pushArmc = (key: string, vs: string, valText: string, detail: string) => {
    const segments: ModeledTagSegment[] = bucket.techZh ? [{ text: `${vs} ${valText} ·`, spaceAfter: true }, { text: bucket.techZh, spaceAfter: false }] : [{ text: `${vs} ${valText}`, spaceAfter: false }];
    out.push({ key, kind: 'armc', sourceKind: bucket.sourceKind, ...meta, targets: [vs], label: joinSegments(segments), segments, detail });
  };
  for (const e of bucket.armc.values()) {
    if (e.hasAdd && Math.abs(e.addDelta) > RANK_EPS) {
      const s = formatSigned(e.addDelta);
      const detail = e.vs === MOUNTED_REDUCTION_CLASS && e.addDelta > 0
        ? `${prefix}护甲类别「${e.vs}」${s}（受带此攻击的骑乘单位命中时伤害 -${fmtTrim(e.addDelta, 1)}，已计入模拟器与单位 PK）`
        : `${prefix}护甲类别「${e.vs}」${s}（已计入模拟器与单位 PK）`;
      pushArmc(`armc:${bucket.sourceKey}:${e.vs}`, e.vs, s, detail);
    }
    if (e.hasMul && Math.abs(e.mulRatio - 1) > RANK_EPS) {
      const p = formatSignedPct(e.mulRatio);
      pushArmc(`armc-mul:${bucket.sourceKey}:${e.vs}`, e.vs, p, `${prefix}护甲类别「${e.vs}」${p}（已计入模拟器与单位 PK）`);
    }
  }
  return out;
}

function buildBonusMechs(bucket: SourceBucket, basePositiveBonusKeys: readonly string[], ageLabel: string): UnitCivRankModeledMech[] {
  const out: UnitCivRankModeledMech[] = [], meta = bucketMeta(bucket), isUT = bucket.sourceKind === 'unique-tech' && Boolean(bucket.techZh);
  const mulGroups = new Map<string, string[]>(), addEntries: TargetDelta[] = [];
  for (const e of bucket.bonus.values()) {
    if (e.hasMul && Math.abs(e.mulRatio - 1) > RANK_EPS) {
      const p = formatSignedPct(e.mulRatio), list = mulGroups.get(p) ?? [];
      list.push(e.vs);
      mulGroups.set(p, list);
    }
    if (e.hasAdd && Math.abs(e.addDelta) > RANK_EPS) addEntries.push(e);
  }
  for (const [pctStr, targets] of mulGroups) {
    const isAll = mulGroups.size === 1 && basePositiveBonusKeys.length >= 2 && basePositiveBonusKeys.every((k) => targets.includes(k));
    if (isAll) {
      const segments: ModeledTagSegment[] = bucket.techZh
        ? [{ text: '克制伤害', spaceAfter: true }, { text: `${pctStr} ·`, spaceAfter: true }, { text: bucket.techZh, spaceAfter: false }]
        : [{ text: '克制伤害', spaceAfter: true }, { text: pctStr, spaceAfter: false }];
      const detail = isUT ? `${bucket.techZh}：全部克制伤害 ${pctStr}（已计入模拟器与单位 PK）` : `${bucket.source}；${ageLabel}实算克制伤害 ${pctStr}（已计入模拟器与单位 PK）`;
      out.push({ key: `bonus-mul-all:${bucket.sourceKey}:${pctStr}`, kind: 'bonus-mul-all', sourceKind: bucket.sourceKind, ...meta, targets, label: joinSegments(segments), segments, detail });
    } else {
      const segments: ModeledTagSegment[] = targets.map((vs, idx) => ({ text: `${idx === 0 ? '对' : ''}${vs}${idx === targets.length - 1 ? '' : '、'}`, spaceAfter: idx === targets.length - 1 }));
      segments.push(...(bucket.techZh ? [{ text: `${pctStr} ·`, spaceAfter: true }, { text: bucket.techZh, spaceAfter: false }] : [{ text: pctStr, spaceAfter: false }]));
      const detail = isUT
        ? targets.length === 1 ? `${bucket.techZh}：对${targets[0]}克制伤害 ${pctStr}（已计入模拟器与单位 PK）` : `${bucket.techZh}：对${targets.join('、')}克制伤害 ${pctStr}（仅作用于所列类别，已计入模拟器与单位 PK）`
        : `${bucket.source}；${ageLabel}实算对${targets.join('、')} ${pctStr}（已计入模拟器与单位 PK）`;
      out.push({ key: `bonus-mul-subset:${bucket.sourceKey}:${pctStr}:${targets.join(',')}`, kind: 'bonus-mul-subset', sourceKind: bucket.sourceKind, ...meta, targets, label: joinSegments(segments), segments, detail });
    }
  }
  if (addEntries.length) {
    const parts = addEntries.map((e) => `对${e.vs} ${formatSigned(e.addDelta)}`), targets = addEntries.map((e) => e.vs);
    const segments: ModeledTagSegment[] = parts.map((part, idx) =>
      idx < parts.length - 1 ? { text: `${part}、`, spaceAfter: false } : bucket.techZh ? { text: `${part} ·`, spaceAfter: true } : { text: part, spaceAfter: false },
    );
    if (bucket.techZh) segments.push({ text: bucket.techZh, spaceAfter: false });
    const detail = isUT ? `${bucket.techZh}：${parts.join('、')}（已计入模拟器与单位 PK）` : bucket.sourceKind === 'own-team' ? `${bucket.source}；实算：${parts.join('、')}（已计入模拟器与单位 PK）` : `${bucket.source}；${ageLabel}实算：${parts.join('、')}（已计入模拟器与单位 PK）`;
    out.push({ key: `bonus-add:${bucket.sourceKey}:${targets.join(',')}`, kind: 'bonus-add', sourceKind: bucket.sourceKind, ...meta, targets, label: joinSegments(segments), segments, detail });
  }
  return out;
}

export function createUnitRankTraceCollector(u: Unit, avail: readonly SimTech[], age: number) {
  const intrinsicIgnoreArmor = hasIgnoreArmor(u.combatAbility), availById = new Map<number, Tech>(avail.map((i) => [i.t.id, i.t]));
  const ageLabel = AGE_ZH[age] ?? `${age}时代`;
  const basePositiveBonusKeys = u.atks.filter(([n, v]) => n !== '近战' && n !== '穿刺' && !INTERNAL_CLASS_RE.test(n) && v > RANK_EPS).map(([n]) => n);
  const buckets = new Map<string, SourceBucket>();
  let ignoreArmorTech: string | undefined;
  let markedStep: { step: SimStep; origin: AutoOrigin } | undefined;

  return {
    markOrigin: (step: SimStep, origin: AutoOrigin) => { markedStep = { step, origin }; },
    trace: (step: SimStep) => {
      const origin = markedStep?.step === step ? markedStep.origin : undefined;
      markedStep = undefined;
      if (!intrinsicIgnoreArmor) {
        const beforeOn = hasIgnoreArmor(step.before.ca), afterOn = hasIgnoreArmor(step.after.ca);
        if (!beforeOn && afterOn && step.techId !== undefined) ignoreArmorTech = availById.get(step.techId)?.zh;
        else if (beforeOn && !afterOn) ignoreArmorTech = undefined;
      }
      if (step.effects && !step.effects.some((e) => e.s === 'armc' || e.s === 'bonus')) return;
      const classified = classifyStep(step, availById);
      if (!classified) return;
      if (origin) { classified.sourceKey = origin.key; classified.originKey = origin.key; }
      for (const field of ['armc', 'bonus'] as const) {
        const beforeMap = step.before[field], afterMap = step.after[field];
        for (const k of new Set([...Object.keys(beforeMap), ...Object.keys(afterMap)])) {
          if (INTERNAL_CLASS_RE.test(k)) continue;
          const bv = beforeMap[k] ?? 0, av = afterMap[k] ?? 0, diff = av - bv;
          if (Math.abs(diff) <= RANK_EPS) continue;
          const matchedFx = (step.effects ?? []).filter((e): e is Extract<Effect, { s: 'armc' | 'bonus' }> => e.s === field && e.vs === k);
          const isMul = matchedFx.length > 0 && matchedFx.every((e) => e.op === 'mul') && Math.abs(bv) > RANK_EPS;
          let bucket = buckets.get(classified.sourceKey);
          if (!bucket) { bucket = { ...classified, armc: new Map(), bonus: new Map() }; buckets.set(classified.sourceKey, bucket); }
          let entry = bucket[field].get(k);
          if (!entry) { entry = { vs: k, mulRatio: 1, hasMul: false, addDelta: 0, hasAdd: false }; bucket[field].set(k, entry); }
          if (isMul) { entry.mulRatio *= av / bv; entry.hasMul = true; }
          else { entry.addDelta += diff; entry.hasAdd = true; }
        }
      }
    },
    finish: (finalStats: StatSet): { ignoreArmorTech?: string; modeledMechs?: UnitCivRankModeledMech[] } => {
      if (intrinsicIgnoreArmor || !hasIgnoreArmor(finalStats.ca)) ignoreArmorTech = undefined;
      const modeledMechs = [...buckets.values()].flatMap((b) => [...buildArmcMechs(b), ...buildBonusMechs(b, basePositiveBonusKeys, ageLabel)]);
      return { ...(ignoreArmorTech ? { ignoreArmorTech } : {}), ...(modeledMechs.length ? { modeledMechs } : {}) };
    },
  };
}

export function suppressCommonModeledMechs(rows: { modeledMechs?: UnitCivRankModeledMech[] }[]): void {
  if (rows.length < 2) return;
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const label of new Set((row.modeledMechs ?? []).map((m) => m.label))) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const common = new Set([...counts.entries()].filter(([, c]) => c === rows.length).map(([l]) => l));
  if (!common.size) return;
  for (const row of rows) {
    if (!row.modeledMechs?.length) continue;
    const kept = row.modeledMechs.filter((m) => !common.has(m.label));
    if (kept.length) row.modeledMechs = kept;
    else delete row.modeledMechs;
  }
}
