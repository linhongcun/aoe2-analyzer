/** 阶段一前缀快照缓存、Mod 浅拷贝与严格数学合法匹配器（单次求解私有，零跨调用可变状态）。 */
import type { BuildOrder, Task } from './buildOrder';
import type { baseMods } from './buildSimEffects';

export const MAX_TOTAL_STAGE1_SNAPSHOTS = 80;

export interface Stage1CheckpointMeta {
  readonly isTerminalTimeout: boolean;
  readonly nextStepTrigger: string | null;
  readonly stepKeys: readonly string[];
  readonly queuePrefix: readonly Task[];
  readonly queueCursor: number;
  readonly queueExhausted: boolean;
  readonly clickVilsByAge: Readonly<Record<number, number | undefined>>;
  readonly maxBornForAgeCheck: readonly number[];
  readonly checkedNoNextClick: boolean;
  readonly finalVils: number;
  readonly maxTimeSec: number;
  readonly tick: number;
  readonly nextStep: number;
  readonly born: number;
  readonly age: number;
}

export interface Stage1PrefixCache {
  readonly buckets: Map<string, Stage1CheckpointMeta[]>;
  readonly prep: Map<string, unknown>;
  totalSnapshots: number;
  readonly maxTotalSnapshots: number;
  readonly disablePrefixBuckets?: boolean;
  lastHitKind?: 'miss' | 'mid' | 'terminal';
}

export interface Stage1SimHint {
  readonly cache: Stage1PrefixCache;
  readonly bpKey: string;
  readonly stepKeys?: readonly string[];
  readonly captureAllowed: boolean;
}

export function createStage1PrefixCache(maxTotalSnapshots = MAX_TOTAL_STAGE1_SNAPSHOTS): Stage1PrefixCache {
  return { buckets: new Map(), prep: new Map(), totalSnapshots: 0, maxTotalSnapshots };
}

export function computePreparedScopeKey(bo: BuildOrder): string {
  const ids = new Set<string>();
  for (let i = 0; i < bo.steps.length; i++) {
    const actions = bo.steps[i]!.actions;
    for (let j = 0; j < actions.length; j++) {
      const a = actions[j]!;
      if (a.type === 'build') ids.add(`b:${a.building}`);
      else if (a.type === 'research') ids.add(`r:${a.tech}`);
      else if (a.type === 'train' || a.type === 'upgrade') ids.add(`u:${a.unit}`);
    }
  }
  return [...ids].sort().join(',');
}

const cloneRec = <T>(r: Record<string, T>): Record<string, T> => {
  const out: Record<string, T> = {};
  for (const k in r) out[k] = r[k]!;
  return out;
};

const cloneNestedRec = <T extends Record<string, unknown>>(r: Record<string, T>): Record<string, T> => {
  const out: Record<string, T> = {};
  for (const k in r) out[k] = { ...r[k]! };
  return out;
};

type ModsObj = ReturnType<typeof baseMods>;

const cloneTechCostMods = (src: ModsObj['techCost']): ModsObj['techCost'] => {
  const out: ModsObj['techCost'] = {};
  for (const key of Object.keys(src)) {
    const id = Number(key);
    const row = src[id];
    if (!row) continue;
    const clonedRow: typeof row = {};
    for (const resKey of Object.keys(row) as (keyof typeof row)[]) {
      const mod = row[resKey];
      if (mod) clonedRow[resKey] = { ...mod };
    }
    out[id] = clonedRow;
  }
  return out;
};

const cloneTechTimeMods = (src: ModsObj['techTime']): ModsObj['techTime'] => {
  const out: ModsObj['techTime'] = {};
  for (const key of Object.keys(src)) {
    const id = Number(key);
    const mod = src[id];
    if (mod) out[id] = { ...mod };
  }
  return out;
};

export function cloneModsObj(src: ModsObj): ModsObj {
  return {
    ...src,
    rate: cloneRec(src.rate),
    carry: cloneRec(src.carry),
    timeMul: cloneRec(src.timeMul),
    unitSpeed: cloneRec(src.unitSpeed),
    tcRate: cloneRec(src.tcRate),
    costMul: cloneNestedRec(src.costMul),
    costAdd: cloneNestedRec(src.costAdd),
    buildingWoodCost: { ...src.buildingWoodCost },
    mayanWallCost: { ...src.mayanWallCost },
    mayanProductivity: cloneRec(src.mayanProductivity),
    techCost: cloneTechCostMods(src.techCost),
    techTime: cloneTechTimeMods(src.techTime),
    start: { ...src.start },
    grant: { ...src.grant },
    depositBonus: { ...src.depositBonus },
  };
}

export function findBestStage1Checkpoint<T extends Stage1CheckpointMeta>(
  bucket: readonly T[],
  input: {
    readonly bo: BuildOrder;
    readonly stepKeyList: readonly string[];
    readonly fullQueue: readonly Task[];
    readonly finalVils: number;
    readonly maxTimeSec: number;
    readonly clickVilsByAge: Readonly<Record<number, number | undefined>>;
  },
): T | null {
  const { bo, stepKeyList, fullQueue, finalVils, maxTimeSec, clickVilsByAge } = input;
  const nSteps = bo.steps.length;
  let bestCp: T | null = null;
  for (let bi = bucket.length - 1; bi >= 0; bi--) {
    const cp = bucket[bi]!;
    if (cp.nextStep > nSteps || cp.maxTimeSec !== maxTimeSec) continue;
    if (bestCp && !cp.isTerminalTimeout && cp.tick <= bestCp.tick) continue;
    if (finalVils !== cp.finalVils && cp.born >= Math.min(finalVils, cp.finalVils)) continue;
    if (cp.queueExhausted) {
      if (fullQueue.length !== cp.queueCursor) continue;
    } else if (cp.queueCursor > fullQueue.length) {
      continue;
    }
    let qOk = true;
    for (let qi = 0; qi < cp.queueCursor; qi++) {
      if (fullQueue[qi] !== cp.queuePrefix[qi]) {
        qOk = false;
        break;
      }
    }
    if (!qOk) continue;
    let ageOk = true;
    for (let a = 2; a <= 4; a++) {
      if (cp.checkedNoNextClick && a > cp.age && clickVilsByAge[a] !== cp.clickVilsByAge[a]) {
        ageOk = false;
        break;
      }
      if (cp.maxBornForAgeCheck[a]! >= 0 && clickVilsByAge[a] !== cp.clickVilsByAge[a]) {
        if (clickVilsByAge[a] === undefined || cp.clickVilsByAge[a] === undefined) {
          ageOk = false;
          break;
        }
        const minCv = Math.min(clickVilsByAge[a]!, cp.clickVilsByAge[a]!);
        if (cp.maxBornForAgeCheck[a]! >= minCv) {
          ageOk = false;
          break;
        }
      }
    }
    if (!ageOk) continue;
    let stOk = true;
    for (let si = 0; si < cp.nextStep; si++) {
      if (stepKeyList[si] !== cp.stepKeys[si]) {
        stOk = false;
        break;
      }
    }
    if (!stOk) continue;
    if (cp.isTerminalTimeout) {
      const curTrig =
        cp.nextStep < nSteps
          ? JSON.stringify([bo.steps[cp.nextStep]!.vils, bo.steps[cp.nextStep]!.phase, bo.steps[cp.nextStep]!.waitForBuilt])
          : null;
      if (curTrig !== cp.nextStepTrigger) continue;
      return cp;
    }
    bestCp = cp;
  }
  return bestCp;
}
