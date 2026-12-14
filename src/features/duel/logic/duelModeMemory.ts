/** 单位 PK 四模式页内数值记忆与来源标识。只在页面实例持有，不写浏览器存档。 */
import { DUEL_MODE_NUMERIC_KEYS, DUEL_NUMERIC_BOUNDS, decodeDuelParams, type DuelNumericKey, type DuelParams } from '../../../domain/duelParams';
import { decodeMixedDuel, type MixedDuelInput } from '../../../domain/mixedDuelParams';
import { DEFAULT_MIN, DEFAULT_VILS } from '../../../domain/realCost';
import type { Mode } from '../../../domain/duelState';

export type DuelGroupSource = 'default' | 'link' | 'manual' | 'mixed';
export type DuelBudgetSource = 'default' | 'link' | 'manual';
export type DuelTimeSource = 'default' | 'link' | 'manual';
export type DuelMixedQtySource = 'default' | 'link' | 'manual' | 'group' | 'last-group' | 'budget' | 'time';
export type DuelMixedQtyIssue = 'under-budget' | 'under-time' | 'missing-price' | 'over-200' | null;

export interface DuelModeMemory {
  group: { na: number; nb: number; source: DuelGroupSource };
  equalMode: 'r' | 'w' | 't';
  budget: { value: number; source: DuelBudgetSource };
  time: { vils: number; mins: number; source: DuelTimeSource };
  mixedQty: {
    a: { qty: string; source: DuelMixedQtySource; issue?: DuelMixedQtyIssue };
    b: { qty: string; source: DuelMixedQtySource; issue?: DuelMixedQtyIssue };
  } | null;
  /** 进入/退出混编的页内导航目标，用于区分外部 PUSH 与页内模式转换。 */
  internalTarget: string | null;
  /** 已按当前复合导航签名对账过，StrictMode 双渲染与同一次导航的重复渲染严格幂等。 */
  reconciledSig: string | null;
  /** 上次路由原始查询；同一地址上的普通输入重渲染不得触发重建。 */
  lastRaw: string | null;
}

const validNum = (key: DuelNumericKey, raw: string | null): number | null => {
  if (raw === null || !/^[1-9]\d*$/.test(raw)) return null;
  const n = Number(raw);
  const b = DUEL_NUMERIC_BOUNDS[key];
  return Number.isSafeInteger(n) && n >= b.min && n <= b.max ? n : null;
};

const validRowQty = (raw: string | undefined): number | null => {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 && n <= 200 ? n : null;
};

export function createDuelModeMemory(): DuelModeMemory {
  return {
    group: { na: 10, nb: 10, source: 'default' },
    equalMode: 'r',
    budget: { value: 3000, source: 'default' },
    time: { vils: DEFAULT_VILS, mins: DEFAULT_MIN, source: 'default' },
    mixedQty: null,
    internalTarget: null,
    reconciledSig: null,
    lastRaw: null,
  };
}

/** 按目标地址重建记忆：只读当前模式自己的合法数值；混编首行另作链接来源。 */
export function seedDuelModeMemory(memory: DuelModeMemory, sp: URLSearchParams): void {
  const decoded = decodeDuelParams(sp);
  Object.assign(memory, createDuelModeMemory());
  memory.equalMode = decoded.mode === 'r' || decoded.mode === 'w' || decoded.mode === 't' ? decoded.mode : memory.equalMode;
  if (decoded.mode === 'n') {
    const na = validNum('na', sp.get('na'));
    const nb = validNum('nb', sp.get('nb'));
    const explicit = na !== null || nb !== null;
    memory.group = { na: na ?? 10, nb: nb ?? 10, source: explicit ? 'link' : 'default' };
  } else if (decoded.mode === 'r' || decoded.mode === 'w') {
    const bud = validNum('bud', sp.get('bud'));
    memory.budget = { value: bud ?? 3000, source: bud !== null ? 'link' : 'default' };
  } else if (decoded.mode === 't') {
    const vils = validNum('vil', sp.get('vil'));
    const mins = validNum('min', sp.get('min'));
    const explicit = vils !== null || mins !== null;
    memory.time = { vils: vils ?? DEFAULT_VILS, mins: mins ?? DEFAULT_MIN, source: explicit ? 'link' : 'default' };
  }
  if (sp.get('m') !== 'mix') return;
  const mixedInput = decodeMixedDuel(sp).input;
  const a = mixedInput.a;
  const b = mixedInput.b;
  const qa = a.rows[0] ? validRowQty(a.rows[0].qty) : null;
  const qb = b.rows[0] ? validRowQty(b.rows[0].qty) : null;
  const hasRows = Boolean(a.rows[0] && b.rows[0]);
  const linked = sp.has('ma') || sp.has('mb');
  const mixedSource = linked ? ('link' as const) : ('default' as const);
  memory.mixedQty = {
    a: { qty: a.rows[0]?.qty ?? '10', source: mixedSource },
    b: { qty: b.rows[0]?.qty ?? '10', source: mixedSource },
  };
  if (hasRows && qa !== null && qb !== null) memory.group = { na: qa, nb: qb, source: 'link' };
}

export function markDuelInternalNavigation(memory: DuelModeMemory, next: URLSearchParams): void {
  memory.internalTarget = next.toString();
}

/**
 * 渲染期同步前进/后退或外部 PUSH；页内 REPLACE 与标记过的混编往返不重建。
 * 严格幂等：按 location.key + history.state.idx + 目标地址 + navigationType 的复合签名去重，
 * 同一签名重复渲染多少次结果完全一致；internalTarget 只在真实命中目标地址时消费，
 * 导航尚未到达目标地址的中间渲染不会提前清空它。
 */
export function reconcileDuelModeMemory(memory: DuelModeMemory, sp: URLSearchParams, navigationType: string, locationKey?: string, historyIdx?: number | null): void {
  const raw = sp.toString();
  const sig = `${locationKey ?? 'default'}|${historyIdx ?? 'none'}|${raw}|${navigationType}`;
  if (memory.reconciledSig === sig) return;
  if (memory.internalTarget !== null && memory.internalTarget === raw) {
    memory.internalTarget = null;
    memory.reconciledSig = sig;
    memory.lastRaw = raw;
    return;
  }
  if (navigationType === 'POP' || navigationType === 'PUSH') {
    seedDuelModeMemory(memory, sp);
  }
  memory.reconciledSig = sig;
  memory.lastRaw = raw;
}

export function recordDuelNumericEdit(memory: DuelModeMemory, key: DuelNumericKey, parsed: number | null): void {
  if (parsed === null) {
    if (key === 'na' || key === 'nb') memory.group.source = 'manual';
    if (key === 'bud') memory.budget.source = 'manual';
    if (key === 'vil' || key === 'min') memory.time.source = 'manual';
    return;
  }
  if (key === 'na') memory.group = { ...memory.group, na: parsed, source: 'manual' };
  if (key === 'nb') memory.group = { ...memory.group, nb: parsed, source: 'manual' };
  if (key === 'bud') memory.budget = { value: parsed, source: 'manual' };
  if (key === 'vil') memory.time = { ...memory.time, vils: parsed, source: 'manual' };
  if (key === 'min') memory.time = { ...memory.time, mins: parsed, source: 'manual' };
}

/** 计算参数落地后同步记忆值（保留来源标识）；输入草稿激活期间不回写对应字段。 */
export function syncDuelModeMemoryValues(
  memory: DuelModeMemory,
  mode: Mode,
  values: { na: number; nb: number; bud: number; vils: number; mins: number },
  activeDrafts: Partial<Record<DuelNumericKey, string>>,
): void {
  if (mode === 'n' && activeDrafts.na === undefined && activeDrafts.nb === undefined) {
    memory.group = { ...memory.group, na: values.na, nb: values.nb };
  }
  if ((mode === 'r' || mode === 'w') && activeDrafts.bud === undefined) memory.budget = { ...memory.budget, value: values.bud };
  if (mode === 't' && activeDrafts.vil === undefined && activeDrafts.min === undefined) {
    memory.time = { ...memory.time, vils: values.vils, mins: values.mins };
  }
}

export function setDuelEqualModeMemory(memory: DuelModeMemory, mode: 'r' | 'w' | 't'): void {
  memory.equalMode = mode;
}

/** 混编退出时，双方首行均合法才成对写回群战记忆。 */
export function recordMixedFirstRowsAsGroup(memory: DuelModeMemory, input: MixedDuelInput): boolean {
  const qa = validRowQty(input.a.rows[0]?.qty);
  const qb = validRowQty(input.b.rows[0]?.qty);
  if (qa === null || qb === null) return false;
  memory.group = { na: qa, nb: qb, source: 'mixed' };
  return true;
}

export function setMixedEntryQuantities(
  memory: DuelModeMemory,
  mode: Mode,
  qtyA: number | null,
  qtyB: number | null,
  issues?: { a?: DuelMixedQtyIssue; b?: DuelMixedQtyIssue },
): void {
  const source: DuelMixedQtySource = mode === 'n' ? 'group' : mode === '1' ? (memory.group.source === 'default' ? 'default' : 'last-group') : mode === 't' ? 'time' : 'budget';
  const qtyText = (n: number | null) => (n === null ? '' : String(Math.max(0, Math.floor(n))));
  memory.mixedQty = {
    a: { qty: qtyText(qtyA), source, issue: issues?.a ?? null },
    b: { qty: qtyText(qtyB), source, issue: issues?.b ?? null },
  };
}


export function swapMixedQtyMemory(memory: DuelModeMemory): void {
  if (!memory.mixedQty) return;
  memory.mixedQty = { a: memory.mixedQty.b, b: memory.mixedQty.a };
}

/** 四模式整方互换时同步翻转页内记忆中的群战人数（保留来源标识）。 */
export function swapDuelGroupMemory(memory: DuelModeMemory): void {
  memory.group = { ...memory.group, na: memory.group.nb, nb: memory.group.na };
}

export function setMixedRowQtySource(memory: DuelModeMemory, side: 'a' | 'b', qty: string): void {
  if (!memory.mixedQty) {
    memory.mixedQty = {
      a: { qty: side === 'a' ? qty : '10', source: 'manual' },
      b: { qty: side === 'b' ? qty : '10', source: 'manual' },
    };
    return;
  }
  memory.mixedQty = { ...memory.mixedQty, [side]: { qty, source: 'manual', issue: null } };
}

/** 用页内记忆构造当前模式的规范数值；地址中已写明的合法现值优先，缺省才回落页内记忆。 */
export function memoryDecodedDuelParams(memory: DuelModeMemory, decoded: DuelParams, sp?: URLSearchParams): DuelParams {
  const present = (key: DuelNumericKey) => sp?.get(key) !== null && sp?.get(key) !== undefined;
  if (decoded.mode === 'n') {
    return { ...decoded, na: present('na') ? decoded.na : memory.group.na, nb: present('nb') ? decoded.nb : memory.group.nb };
  }
  if (decoded.mode === 'r' || decoded.mode === 'w') {
    return { ...decoded, bud: present('bud') ? decoded.bud : memory.budget.value };
  }
  if (decoded.mode === 't') {
    return { ...decoded, vils: present('vil') ? decoded.vils : memory.time.vils, mins: present('min') ? decoded.mins : memory.time.mins };
  }
  return decoded;
}

/** 不活跃数值不写入单兵种规范地址；刷新与冷开因此只按目标模式重建。 */
export function stripInactiveDuelNumericParams(params: URLSearchParams, mode: Mode): URLSearchParams {
  const active = new Set<string>(DUEL_MODE_NUMERIC_KEYS[mode]);
  for (const key of ['na', 'nb', 'bud', 'vil', 'min']) if (!active.has(key)) params.delete(key);
  return params;
}

export function duelGroupSourceText(source: DuelGroupSource): string {
  if (source === 'link') return '链接人数';
  if (source === 'manual') return '手填人数';
  if (source === 'mixed') return '混编首行';
  return '默认人数';
}

export function duelMixedQtySourceText(source: DuelMixedQtySource): string {
  if (source === 'link') return '链接带入';
  if (source === 'manual') return '手填人数';
  if (source === 'group') return '群战带入';
  if (source === 'last-group') return '上次群战';
  if (source === 'budget') return '预算换算';
  if (source === 'time') return '采集时间换算';
  return '默认人数';
}

export function mixedQtyIssueText(side: 'A' | 'B', issue: DuelMixedQtyIssue, qty: string): string | null {
  if (issue === 'under-budget') return `${side} 方当前预算无法换算出兵力，请填写首行数量。`;
  if (issue === 'under-time') return `${side} 方当前采集时间不足一批，请填写首行数量。`;
  if (issue === 'missing-price') return `${side} 方缺少训练价格，请填写首行数量。`;
  if (issue === 'over-200') return `${side} 方换算为 ${qty || '0'} 名，超过 200 名。请修改首行数量。`;
  return null;
}
