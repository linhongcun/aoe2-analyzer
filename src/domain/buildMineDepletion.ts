/**
 * 墙内安全矿源累计毛实采追踪、四态阈值判定与 +60 分钟有界稳态外推（issue 1868）。
 * 纯领域模块：100% CORE-free，独立于 stock 库存，严格排除初始库存、市场交易、副产金、科技返金、赠资与圣物。
 */

export type MineResource = 'gold' | 'stone';
export type MineDepletionStatus = 'safe' | 'approaching' | 'depleted' | 'insufficient_evidence';

export const MINE_APPROACHING_RATIO = 0.8;
export const MINE_EXTRAPOLATION_MAX_MINUTES = 60;

const EPS = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

export interface MineCapsInput {
  readonly gold: number | null;
  readonly stone: number | null;
}

export interface MineralExtractionTrack {
  readonly minedGross: number;
  readonly minedNet: number;
  readonly cap: number | null;
  readonly firstDepletedAt: number | null;
  /** 仅在开局步骤期内触顶时记录 0-based 步骤下标；在自定义落地观察窗内触顶为 null（防误标到前置步骤行）。 */
  readonly firstDepletedStep: number | null;
  readonly depletedInSteadyWindow: boolean;
  readonly grossByStep: readonly number[];
}

export interface NonMineMineralNotes {
  readonly startingGoldDelta: number;
  readonly startingStoneDelta: number;
  /** 时代晋升赠金（如埃塞俄比亚封建/城堡/帝王每次 +100 金，排除西班牙升时代 -20 抵消项） */
  readonly ageUpGoldTotal: number;
  readonly polishStoneGoldTotal: number;
  readonly varangianGoldTotal: number;
  readonly spanishTechGoldTotal: number;
  readonly marketGoldNet: number;
  readonly marketStoneNet: number;
}

export interface BuildMineralExtraction {
  readonly gold: MineralExtractionTrack;
  readonly stone: MineralExtractionTrack;
  readonly nonMineNotes: NonMineMineralNotes;
}

export type MineExtrapolation =
  | { readonly kind: 'no_miners'; readonly landingMiners: 0; readonly drainPerMin: 0 }
  | {
      readonly kind: 'depletes_within_60m';
      readonly landingMiners: number;
      readonly drainPerMin: number;
      readonly sustainableMinutes: number;
      readonly estimatedDepletedAt: number;
    }
  | {
      readonly kind: 'safe_beyond_60m';
      readonly landingMiners: number;
      readonly drainPerMin: number;
      readonly remainingAfter60m: number;
    };

export interface MineResourceEvaluation {
  readonly resource: MineResource;
  readonly status: MineDepletionStatus;
  readonly minedGross: number;
  readonly minedNet: number;
  readonly cap: number | null;
  readonly ratio: number | null;
  readonly remaining: number | null;
  readonly deficit: number;
  readonly depletedAt: number | null;
  readonly depletedStep: number | null;
  readonly depletedInSteadyWindow: boolean;
  readonly extrapolation: MineExtrapolation | null;
}

export interface BuildMineDepletionReport {
  readonly mapId: string;
  readonly mapName: string;
  readonly gold: MineResourceEvaluation;
  readonly stone: MineResourceEvaluation;
  readonly nonMineNotes: NonMineMineralNotes;
  readonly hasExtrapolation: boolean;
}

interface MutableTrack {
  minedGross: number;
  minedNet: number;
  cap: number | null;
  firstDepletedAt: number | null;
  firstDepletedStep: number | null;
  depletedInSteadyWindow: boolean;
  grossByStep: number[];
}

export interface MineExtractionTracker {
  record(res: MineResource, grossDelta: number, netDelta: number, at: number, step: number | null, inSteadyTail: boolean): void;
  snapshotStep(stepIndex: number): void;
  addAgeUpGold(amount: number): void;
  addPolishStoneGold(amount: number): void;
  addVarangianGold(amount: number): void;
  addSpanishTechGold(amount: number): void;
  setMarketNet(goldNet: number, stoneNet: number): void;
  finish(): BuildMineralExtraction;
}

function normalizeCap(cap: number | null | undefined): number | null {
  if (typeof cap !== 'number' || !Number.isFinite(cap) || cap <= 0) return null;
  return cap;
}

export function createMineExtractionTracker(
  caps: MineCapsInput,
  nSteps: number,
  startingDeltas: { readonly gold: number; readonly stone: number } = { gold: 0, stone: 0 },
): MineExtractionTracker {
  const makeTrack = (cap: number | null | undefined): MutableTrack => ({
    minedGross: 0,
    minedNet: 0,
    cap: normalizeCap(cap),
    firstDepletedAt: null,
    firstDepletedStep: null,
    depletedInSteadyWindow: false,
    grossByStep: Array<number>(Math.max(0, nSteps)).fill(0),
  });
  const tracks: Record<MineResource, MutableTrack> = {
    gold: makeTrack(caps.gold),
    stone: makeTrack(caps.stone),
  };
  let ageUpGoldTotal = 0;
  let polishStoneGoldTotal = 0;
  let varangianGoldTotal = 0;
  let spanishTechGoldTotal = 0;
  let marketGoldNet = 0;
  let marketStoneNet = 0;

  return {
    record(res, grossDelta, netDelta, at, step, inSteadyTail) {
      if (!(grossDelta > 0)) return;
      const track = tracks[res];
      track.minedGross += grossDelta;
      track.minedNet += Math.max(0, netDelta);
      if (track.cap !== null && track.firstDepletedAt === null && track.minedGross >= track.cap - EPS) {
        track.firstDepletedAt = r1(at);
        track.firstDepletedStep = inSteadyTail ? null : step;
        track.depletedInSteadyWindow = inSteadyTail;
      }
    },
    snapshotStep(stepIndex) {
      if (stepIndex < 0 || stepIndex >= tracks.gold.grossByStep.length) return;
      tracks.gold.grossByStep[stepIndex] = r2(tracks.gold.minedGross);
      tracks.stone.grossByStep[stepIndex] = r2(tracks.stone.minedGross);
    },
    addAgeUpGold(amount) {
      if (amount > 0) ageUpGoldTotal += amount;
    },
    addPolishStoneGold(amount) {
      if (amount > 0) polishStoneGoldTotal += amount;
    },
    addVarangianGold(amount) {
      if (amount > 0) varangianGoldTotal += amount;
    },
    addSpanishTechGold(amount) {
      if (amount > 0) spanishTechGoldTotal += amount;
    },
    setMarketNet(goldNet, stoneNet) {
      marketGoldNet = goldNet;
      marketStoneNet = stoneNet;
    },
    finish() {
      const finalize = (tr: MutableTrack): MineralExtractionTrack => ({
        minedGross: r2(tr.minedGross),
        minedNet: r2(tr.minedNet),
        cap: tr.cap,
        firstDepletedAt: tr.firstDepletedAt,
        firstDepletedStep: tr.firstDepletedStep,
        depletedInSteadyWindow: tr.depletedInSteadyWindow,
        grossByStep: tr.grossByStep,
      });
      return {
        gold: finalize(tracks.gold),
        stone: finalize(tracks.stone),
        nonMineNotes: {
          startingGoldDelta: r2(startingDeltas.gold),
          startingStoneDelta: r2(startingDeltas.stone),
          ageUpGoldTotal: r2(ageUpGoldTotal),
          polishStoneGoldTotal: r2(polishStoneGoldTotal),
          varangianGoldTotal: r2(varangianGoldTotal),
          spanishTechGoldTotal: r2(spanishTechGoldTotal),
          marketGoldNet: r2(marketGoldNet),
          marketStoneNet: r2(marketStoneNet),
        },
      };
    },
  };
}

export interface EvaluateMineResourceInput {
  readonly resource: MineResource;
  readonly track: MineralExtractionTrack;
  readonly capOverride?: number | null;
  readonly allowExtrapolation: boolean;
  readonly observationEndAt?: number;
  readonly landingMiners?: number;
  readonly grossDrainPerVilPerMin?: number;
}

export function evaluateMineResource(input: EvaluateMineResourceInput): MineResourceEvaluation {
  const cap = normalizeCap(input.capOverride !== undefined ? input.capOverride : input.track.cap);
  const minedGross = Math.max(0, input.track.minedGross);
  const minedNet = Math.max(0, input.track.minedNet);

  if (cap === null) {
    return {
      resource: input.resource,
      status: 'insufficient_evidence',
      minedGross,
      minedNet,
      cap: null,
      ratio: null,
      remaining: null,
      deficit: 0,
      depletedAt: null,
      depletedStep: null,
      depletedInSteadyWindow: false,
      extrapolation: null,
    };
  }

  const ratio = minedGross / cap;
  if (minedGross >= cap - EPS) {
    const rawDeficit = minedGross - cap;
    return {
      resource: input.resource,
      status: 'depleted',
      minedGross,
      minedNet,
      cap,
      ratio,
      remaining: 0,
      deficit: rawDeficit > EPS ? r2(rawDeficit) : 0,
      depletedAt: input.track.firstDepletedAt,
      depletedStep: input.track.firstDepletedStep,
      depletedInSteadyWindow: input.track.depletedInSteadyWindow,
      extrapolation: null,
    };
  }

  const status: MineDepletionStatus = ratio >= MINE_APPROACHING_RATIO - EPS ? 'approaching' : 'safe';
  const remaining = Math.max(0, r2(cap - minedGross));

  let extrapolation: MineExtrapolation | null = null;
  if (input.allowExtrapolation) {
    const miners = Math.max(0, Math.floor(input.landingMiners ?? 0));
    const ratePerVil = input.grossDrainPerVilPerMin ?? 0;
    const drainPerMin = miners * ratePerVil;
    if (miners <= 0 || !(drainPerMin > EPS)) {
      extrapolation = { kind: 'no_miners', landingMiners: 0, drainPerMin: 0 };
    } else {
      const sustainableMinutes = remaining / drainPerMin;
      if (sustainableMinutes <= MINE_EXTRAPOLATION_MAX_MINUTES + EPS) {
        const obsEnd = input.observationEndAt ?? 0;
        extrapolation = {
          kind: 'depletes_within_60m',
          landingMiners: miners,
          drainPerMin: r2(drainPerMin),
          sustainableMinutes: r1(sustainableMinutes),
          estimatedDepletedAt: r1(obsEnd + sustainableMinutes * 60),
        };
      } else {
        extrapolation = {
          kind: 'safe_beyond_60m',
          landingMiners: miners,
          drainPerMin: r2(drainPerMin),
          remainingAfter60m: Math.max(0, r2(remaining - drainPerMin * MINE_EXTRAPOLATION_MAX_MINUTES)),
        };
      }
    }
  }

  return {
    resource: input.resource,
    status,
    minedGross,
    minedNet,
    cap,
    ratio,
    remaining,
    deficit: 0,
    depletedAt: null,
    depletedStep: null,
    depletedInSteadyWindow: false,
    extrapolation,
  };
}

export interface EvaluateBuildMineDepletionInput {
  readonly mapId: string;
  readonly mapName: string;
  readonly extraction: BuildMineralExtraction;
  readonly allowExtrapolation: boolean;
  readonly observationEndAt?: number;
  readonly landingMiners?: { readonly gold: number; readonly stone: number };
  readonly grossDrainPerVilPerMin?: { readonly gold: number; readonly stone: number };
  readonly capOverrides?: Partial<MineCapsInput>;
}

export function evaluateBuildMineDepletion(input: EvaluateBuildMineDepletionInput): BuildMineDepletionReport {
  const gold = evaluateMineResource({
    resource: 'gold',
    track: input.extraction.gold,
    capOverride: input.capOverrides?.gold,
    allowExtrapolation: input.allowExtrapolation,
    observationEndAt: input.observationEndAt,
    landingMiners: input.landingMiners?.gold,
    grossDrainPerVilPerMin: input.grossDrainPerVilPerMin?.gold,
  });
  const stone = evaluateMineResource({
    resource: 'stone',
    track: input.extraction.stone,
    capOverride: input.capOverrides?.stone,
    allowExtrapolation: input.allowExtrapolation,
    observationEndAt: input.observationEndAt,
    landingMiners: input.landingMiners?.stone,
    grossDrainPerVilPerMin: input.grossDrainPerVilPerMin?.stone,
  });
  return {
    mapId: input.mapId,
    mapName: input.mapName,
    gold,
    stone,
    nonMineNotes: input.extraction.nonMineNotes,
    hasExtrapolation: input.allowExtrapolation && (gold.extrapolation !== null || stone.extrapolation !== null),
  };
}
