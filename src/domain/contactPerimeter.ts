/**
 * 开阔平地 2D 共享接触周长、侧翼展开爬坡与多排近战槽位分配纯函数（issue 2008）。
 * 所有参数与几何方程与冻结 TRD v2 严格一致；零 React / UI / 数据 JSON 依赖。
 */
import type { Fighter } from './duelFighter';

const EPS = 1e-9;

export interface OpenFieldParams {
  /** 2D 混战松散堆叠半径系数 c_pack = 1 / sqrt(eta)，同步用于短近战纵深排距 */
  readonly cPack: number;
  /** 共享接触弧线寻路/挤占效率 e_path */
  readonly ePath: number;
  /** 双方占地半径相等（R_A = R_B）时的双向弧形接敌包角（rad） */
  readonly thetaEq: number;
  /** 包角随占地半径比 rho = R_min / R_max 的过渡指数 gamma */
  readonly wrapGamma: number;
  /** 凹凸面效率不对称系数 alpha_env（R_A = R_B 时 sigma = 0 自动归零） */
  readonly alphaEnv: number;
  /** 初接敌正面碰撞弦长（2 * R_min）的即时接敌效率 e_init */
  readonly eInit: number;
  /** 后排绕过己方正面至侧翼的路程绕行系数 k_detour */
  readonly kDetour: number;
}

export const OPEN_FIELD_PARAMS: OpenFieldParams = {
  cPack: 1.4,
  ePath: 0.85,
  thetaEq: 1.5 * Math.PI,
  wrapGamma: 1.0,
  alphaEnv: 0.45,
  eInit: 0.9,
  kDetour: 1.2,
};

export interface FootprintPool {
  alive: number;
  areaSum: number;
  effR: number;
  radius: number;
}

export interface PerimeterMetrics {
  rMin: number;
  rMax: number;
  rho: number;
  theta: number;
  sigma: number;
  rRing: number;
  eff: number;
  fullArc: number;
  initArc: number;
  fullCapRaw: number;
  initCapRaw: number;
}

export interface MeleeExpandState {
  alive: number;
  radiusX: number;
  radiusY: number;
  radius: number;
  speed: number;
  fighter: Pick<Fighter, 'ranged' | 'rng'>;
  meleeEngagedAt: number | null;
  flankStartAt: number | null;
  flankReadyAt: number | null;
  flankJoinedBeforeFrontCleared: boolean;
  activeExpandStartAt: number | null;
  activeExpandDur: number;
  reportExpandDuration: number;
  reportExpandRecorded: boolean;
}

export interface MeleeRankSlot {
  first: number;
  count: number;
  distance: number;
  minDist: number;
  leaving: boolean;
  leavingMin: boolean;
  flankCoop: boolean;
}

export interface MeleeRowEvalInput {
  row: MeleeExpandState;
  isFrontRow: boolean;
  frontIsMelee: boolean;
  frontMeleeEngaged: boolean;
  enemyFrontFlanked: boolean;
  setback: number;
  firstSurvivor: number;
  availArcBeforeRow: number;
  selfPool: FootprintPool;
  enemyPool: FootprintPool;
  sideInitArc: number;
  gap: number;
  time: number;
  closingSpeed: number;
  openingSpeed: number;
  schedule: (delay: number) => void;
}

export interface MeleeRowEvalResult {
  ranks: MeleeRankSlot[];
  expanding: boolean;
  flankCoopActive: boolean;
  reachedNow: boolean;
}

export function unitFootprintRadius(rx: number, ry: number): number {
  return Math.sqrt(rx * ry);
}

/** 短近战（rng > 0）2D 有效纵深排距（格）：与 2D 堆叠密度 c_pack 同源。 */
export function meleeRankPitch(radiusX: number, params: OpenFieldParams = OPEN_FIELD_PARAMS): number {
  return 2 * params.cPack * radiusX;
}

/** 唯一事实源：判定近战单位是否具备多排纵深叠射资格（排除 rx=0.50、pitch=1.40>1 的趸船/大帆船）。 */
export function canMeleeStackRanks(rng: number, radiusX: number, params: OpenFieldParams = OPEN_FIELD_PARAMS): boolean {
  return rng > EPS && rng + EPS >= meleeRankPitch(radiusX, params);
}

/** 聚合一方当前活跃接触阵型池：含全部存活近战行，若最前存活行为远程则一并纳入。 */
export function computeFootprintPool(
  rows: readonly { alive: number; radiusX: number; radiusY: number; fighter: Pick<Fighter, 'ranged'> }[],
  front: { alive: number; radiusX: number; radiusY: number; fighter: Pick<Fighter, 'ranged'> },
  params: OpenFieldParams = OPEN_FIELD_PARAMS,
): FootprintPool {
  let alive = 0;
  let areaSum = 0;
  for (const row of rows) {
    if (row.alive <= 0) continue;
    if (!row.fighter.ranged || row === front) {
      const r = unitFootprintRadius(row.radiusX, row.radiusY);
      alive += row.alive;
      areaSum += row.alive * r * r;
    }
  }
  if (alive <= 0) return { alive: 0, areaSum: 0, effR: 0.25, radius: 0 };
  const effR = Math.sqrt(areaSum / alive);
  const packScale = Math.sqrt(1 + (params.cPack * params.cPack - 1) * (1 - 1 / alive));
  return { alive, areaSum, effR, radius: packScale * Math.sqrt(areaSum) };
}

/** 连续、严格镜像对称的 2D 共享周长接触弧长与未取整容量（R_A = R_B 处零跳变）。 */
export function computePerimeterMetrics(
  selfPool: FootprintPool,
  enemyPool: FootprintPool,
  rowRadius: number,
  params: OpenFieldParams = OPEN_FIELD_PARAMS,
): PerimeterMetrics {
  const rSelf = selfPool.radius;
  const rEnemy = enemyPool.radius;
  const rMin = Math.min(rSelf, rEnemy);
  const rMax = Math.max(rSelf, rEnemy);
  const rho = rMax > EPS ? rMin / rMax : 1;
  const theta = params.thetaEq + (2 * Math.PI - params.thetaEq) * (1 - Math.pow(rho, params.wrapGamma));
  const sigma = rMax > EPS ? (rSelf - rEnemy) / rMax : 0;
  const eff = params.ePath * (1 + params.alphaEnv * sigma);
  const rRing = Math.max(selfPool.effR / Math.PI, rMin + sigma * selfPool.effR);
  const fullArc = eff * theta * rRing;
  const initArc = Math.min(fullArc, params.eInit * 2 * rMin);
  const denom = 2 * rowRadius;
  return {
    rMin,
    rMax,
    rho,
    theta,
    sigma,
    rRing,
    eff,
    fullArc,
    initArc,
    fullCapRaw: denom > EPS ? fullArc / denom : 1,
    initCapRaw: denom > EPS ? initArc / denom : 1,
  };
}

/** 前排近战从初接敌正面弧线展开至全周长所需时长（秒）。 */
export function computeFrontExpandDuration(
  alive: number,
  unitWidthArc: number,
  fullArc: number,
  curInitCap: number,
  curFullCap: number,
  speed: number,
  params: OpenFieldParams = OPEN_FIELD_PARAMS,
): number {
  if (curFullCap <= curInitCap || speed <= EPS) return 0;
  const targetArc = Math.min(alive * unitWidthArc, fullArc);
  const initArc = Math.min(targetArc, Math.max(unitWidthArc, curInitCap * unitWidthArc));
  const addedArc = Math.max(0, targetArc - initArc);
  return addedArc > EPS ? (0.5 * addedArc * params.kDetour) / speed : 0;
}

/** 后排近战绕过前排至侧翼空位的正行军延迟（秒）。 */
export function computeRearFlankDelay(setback: number, sideInitArc: number, speed: number, params: OpenFieldParams = OPEN_FIELD_PARAMS): number {
  if (speed <= EPS) return Infinity;
  return ((setback + 0.5 * sideInitArc) * params.kDetour) / speed;
}

/** 评估单行近战在当前时刻的可出手排数、展开状态与侧翼协同标志（直接更新行展开运行时状态）。 */
export function evaluateMeleeRow(input: MeleeRowEvalInput, params: OpenFieldParams = OPEN_FIELD_PARAMS): MeleeRowEvalResult {
  const {
    row,
    isFrontRow,
    frontIsMelee,
    frontMeleeEngaged,
    enemyFrontFlanked,
    setback,
    firstSurvivor,
    availArcBeforeRow,
    selfPool,
    enemyPool,
    sideInitArc,
    gap,
    time,
    closingSpeed,
    openingSpeed,
    schedule,
  } = input;
  const rng = row.fighter.rng;
  const unitWidthArc = 2 * row.radius;
  const canReachNow = isFrontRow ? gap - rng <= EPS : frontIsMelee ? frontMeleeEngaged && gap - rng <= EPS : gap - rng <= EPS;

  if (!canReachNow) {
    row.activeExpandStartAt = null;
    row.activeExpandDur = 0;
    row.flankStartAt = null;
    row.flankReadyAt = null;
    if (closingSpeed > EPS && (isFrontRow || !frontIsMelee) && gap - rng > EPS) {
      schedule((gap - rng) / closingSpeed);
    }
    return { ranks: [], expanding: false, flankCoopActive: false, reachedNow: false };
  }

  if (row.meleeEngagedAt === null) row.meleeEngagedAt = time;
  let width = 0;
  let expanding = false;
  let flankCoopActive = false;

  if (isFrontRow) {
    const rowPerim = computePerimeterMetrics(selfPool, enemyPool, row.radius, params);
    const curFullCap = Math.min(row.alive, Math.max(1, Math.floor(rowPerim.fullCapRaw + EPS)));
    const curInitCap = Math.min(curFullCap, Math.max(1, Math.floor(rowPerim.initCapRaw + EPS)));
    if (row.activeExpandStartAt === null) {
      row.activeExpandStartAt = time;
      const seamlessContinue = row.flankJoinedBeforeFrontCleared || (row.reportExpandRecorded && enemyFrontFlanked);
      if (seamlessContinue) {
        row.activeExpandDur = 0;
      } else {
        const dur = computeFrontExpandDuration(row.alive, unitWidthArc, rowPerim.fullArc, curInitCap, curFullCap, row.speed, params);
        row.activeExpandDur = dur;
        if (!row.reportExpandRecorded) {
          row.reportExpandDuration = dur;
          row.reportExpandRecorded = true;
        }
      }
    }
    const dur = row.activeExpandDur;
    if (dur <= EPS || curFullCap <= curInitCap) {
      width = curFullCap;
    } else {
      const p = Math.max(0, Math.min(1, (time - row.activeExpandStartAt) / dur));
      const interp = curInitCap + p * (curFullCap - curInitCap);
      width = Math.min(curFullCap, Math.max(curInitCap, Math.floor(interp + EPS)));
      if (width < curFullCap && p < 1 - EPS) {
        expanding = true;
        const nextP = (width + 1 - curInitCap) / (curFullCap - curInitCap);
        const nextT = row.activeExpandStartAt + dur * nextP;
        if (nextT - time > EPS) schedule(nextT - time);
      }
    }
  } else {
    const maxFlankSlots = Math.min(row.alive, Math.floor(availArcBeforeRow / unitWidthArc + EPS));
    if (maxFlankSlots <= 0) {
      row.flankStartAt = null;
      row.flankReadyAt = null;
    } else {
      if (row.flankStartAt === null) {
        row.flankStartAt = time;
        const travel = computeRearFlankDelay(setback, sideInitArc, row.speed, params);
        row.flankReadyAt = Number.isFinite(travel) ? time + travel : Infinity;
      }
      if (row.flankReadyAt !== null && time + EPS < row.flankReadyAt) {
        if (Number.isFinite(row.flankReadyAt)) schedule(row.flankReadyAt - time);
      } else {
        flankCoopActive = true;
        const joinAt = row.flankReadyAt ?? time;
        const flankArc = maxFlankSlots * unitWidthArc;
        const rampDur = maxFlankSlots > 1 && row.speed > EPS ? (0.5 * (flankArc - unitWidthArc) * params.kDetour) / row.speed : 0;
        if (rampDur <= EPS) {
          width = maxFlankSlots;
        } else {
          const p = Math.max(0, Math.min(1, (time - joinAt) / rampDur));
          const interp = 1 + p * (maxFlankSlots - 1);
          width = Math.min(maxFlankSlots, Math.max(1, Math.floor(interp + EPS)));
          if (width < maxFlankSlots && p < 1 - EPS) {
            const nextP = (width + 1 - 1) / (maxFlankSlots - 1);
            const nextT = joinAt + rampDur * nextP;
            if (nextT - time > EPS) schedule(nextT - time);
          }
        }
      }
    }
  }

  const ranks: MeleeRankSlot[] = [];
  if (width > 0) {
    const rankPitch = meleeRankPitch(row.radiusX, params);
    const maxRanksByReach = rng > EPS ? 1 + Math.floor((rng + EPS) / rankPitch) : 1;
    const rankCount = Math.min(Math.ceil(row.alive / width), maxRanksByReach);
    for (let rank = 0; rank < rankCount; rank++) {
      const rankDist = gap + rank * rankPitch;
      const remMax = rng - rankDist;
      if (remMax < -EPS) {
        if (closingSpeed > EPS && rng + EPS >= rank * rankPitch) schedule((rankDist - rng) / closingSpeed);
        break;
      }
      if (openingSpeed > EPS && remMax > EPS) schedule(remMax / openingSpeed);
      const leavingMax = openingSpeed > EPS && remMax <= EPS;
      ranks.push({
        first: firstSurvivor + rank * width,
        count: Math.min(width, row.alive - rank * width),
        distance: rankDist,
        minDist: rankDist,
        leaving: leavingMax,
        leavingMin: false,
        flankCoop: flankCoopActive,
      });
    }
  }
  return { ranks, expanding, flankCoopActive: flankCoopActive && ranks.some((r) => !r.leaving), reachedNow: true };
}
