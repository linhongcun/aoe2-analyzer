import type { Fighter } from '../../../domain/duelFighter';
import type { Sim2dBuildingSummary } from '../../../domain/sim2d/types';
import type { MixedSideView } from './mixedDuel';
import type { MixedTechReceiptContext } from './mixedTechReceipt';

export type MixedRowRoleTag =
  | { readonly kind: 'single'; readonly label: '近战' | '远程' }
  | { readonly kind: 'unique-class'; readonly label: '近战在前' | '远程在后' }
  | { readonly kind: 'group'; readonly cls: '近战' | '远程'; readonly groupIndex: number };

export interface MixedRowMoveFeedback {
  readonly announcement: string;
  readonly preserveSeed: boolean;
}

export interface Sim2dDeployLine {
  readonly fighter: Pick<Fighter, 'name' | 'ranged'>;
}

export type Sim2dDeployItem =
  | {
      readonly kind: 'field';
      readonly layer: '近战' | '远程';
      readonly name: string;
      readonly origRowIndex: number;
    }
  | {
      readonly kind: 'building';
      readonly layer: '阵前' | '居中' | '阵后';
      readonly name: string;
      readonly buildingIndex: number;
      readonly garrisonInitial: number;
      readonly relicCount: number;
    };

export function isMixedAnalyticFallback(receiptCtx?: MixedTechReceiptContext): boolean {
  return Boolean(receiptCtx?.predictedOverCap || receiptCtx?.outcome?.engineKind === 'analytic-fallback');
}

export function sideHasFieldRowIssue(view: MixedSideView, side: 'a' | 'b'): boolean {
  if (view.rows.some((r) => !r.resolved)) return true;
  const prefix = `mix-${side}-`;
  return view.errors.some((e) => {
    if (!e.field.startsWith(prefix)) return false;
    const rest = e.field.slice(prefix.length);
    return rest === 'civ' || rest === 'age' || rest === 'rows' || rest.startsWith('unit-') || rest.startsWith('qty-');
  });
}

export function computeMixedRowRoleTags(view: MixedSideView, side: 'a' | 'b', analyticFallback: boolean): (MixedRowRoleTag | null)[] {
  const out = new Array<MixedRowRoleTag | null>(view.rows.length).fill(null);
  if (analyticFallback || sideHasFieldRowIssue(view, side)) return out;

  let meleeCount = 0;
  let rangedCount = 0;
  for (const row of view.rows) {
    if (row.resolved!.F.ranged) rangedCount++;
    else meleeCount++;
  }

  let meleeSeq = 0;
  let rangedSeq = 0;
  for (let i = 0; i < view.rows.length; i++) {
    const isRanged = view.rows[i]!.resolved!.F.ranged;
    const cls = isRanged ? '远程' : '近战';
    const sameClassCount = isRanged ? rangedCount : meleeCount;
    if (view.rows.length === 1) out[i] = { kind: 'single', label: cls };
    else if (sameClassCount === 1) out[i] = { kind: 'unique-class', label: isRanged ? '远程在后' : '近战在前' };
    else {
      const groupIndex = isRanged ? ++rangedSeq : ++meleeSeq;
      out[i] = { kind: 'group', cls, groupIndex };
    }
  }
  return out;
}

export function buildMixedRowMoveFeedback(params: {
  readonly label: string;
  readonly view: MixedSideView;
  readonly index: number;
  readonly target: number;
  readonly analyticFallback: boolean;
  readonly sideFieldInvalid: boolean;
}): MixedRowMoveFeedback {
  const { label, view, index, target, analyticFallback, sideFieldInvalid } = params;
  const moved = view.rows[index];
  const other = view.rows[target];
  if (sideFieldInvalid || !moved?.resolved || !other?.resolved) {
    return { announcement: `${label}第 ${index + 1} 行已移至第 ${target + 1} 行。`, preserveSeed: false };
  }
  const name = moved.resolved.F.name;
  if (analyticFallback) {
    return { announcement: `${label}${name}已移至第 ${target + 1} 行。快速解析按填写顺序估算。`, preserveSeed: false };
  }
  if (moved.resolved.F.ranged !== other.resolved.F.ranged) {
    return { announcement: `${label}${name}已移至第 ${target + 1} 行。2D 起始站位不变。`, preserveSeed: true };
  }
  const cls = moved.resolved.F.ranged ? '远程' : '近战';
  return { announcement: `${label}${name}已移至第 ${target + 1} 行。两行${cls}已交换前后位置。`, preserveSeed: false };
}

function deployBuildings(buildings: readonly Sim2dBuildingSummary[] | undefined, placement: 'front' | 'middle' | 'rear'): Sim2dDeployItem[] {
  const layer = placement === 'front' ? '阵前' : placement === 'middle' ? '居中' : '阵后';
  return (buildings ?? [])
    .filter((b) => b.placement === placement)
    .slice()
    .sort((x, y) => x.buildingIndex - y.buildingIndex)
    .map((b) => ({
      kind: 'building' as const,
      layer,
      name: b.name,
      buildingIndex: b.buildingIndex,
      garrisonInitial: b.garrisonInitial,
      relicCount: b.relicCount,
    }));
}

function deployFieldLines(lines: readonly Sim2dDeployLine[], ranged: boolean): Sim2dDeployItem[] {
  const out: Sim2dDeployItem[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.fighter.ranged !== ranged) continue;
    out.push({ kind: 'field', layer: ranged ? '远程' : '近战', name: line.fighter.name, origRowIndex: i });
  }
  return out;
}

export function buildSim2dDeployItems(lines: readonly Sim2dDeployLine[], buildings?: readonly Sim2dBuildingSummary[]): Sim2dDeployItem[] {
  return [
    ...deployBuildings(buildings, 'front'),
    ...deployFieldLines(lines, false),
    ...deployBuildings(buildings, 'middle'),
    ...deployFieldLines(lines, true),
    ...deployBuildings(buildings, 'rear'),
  ];
}

export interface MixedAuraFrontlineHint {
  readonly rowIndex: number;
  readonly targetRowIndex: number;
  readonly unitName: string;
  readonly title: string;
  readonly body: string;
  readonly actionLabel: string;
}

/**
 * issue 2586：纯数据驱动光环置后温和提醒。
 * 仅当活动行拥有 mode==='aura' 外放光环、属于近战、其后存在其他有效近战行，
 * 且本侧其他有效行存在至少 1 名匹配 targetUnits / targetClasses 的受惠友军时触发。
 */
export function detectMixedAuraFrontlineHint(
  view: MixedSideView,
  side: 'a' | 'b',
  rowIndex: number,
  analyticFallback: boolean,
): MixedAuraFrontlineHint | null {
  if (analyticFallback || sideHasFieldRowIssue(view, side)) return null;
  const row = view.rows[rowIndex];
  const u = row?.unit;
  if (!row?.resolved || !u || row.resolved.F.ranged) return null;
  const auraTasks = u.auraTasks?.filter((t) => t.mode === 'aura');
  if (!auraTasks?.length) return null;

  let lastMeleeIndex = -1;
  for (let i = 0; i < view.rows.length; i++) {
    const r = view.rows[i];
    if (r?.resolved && !r.resolved.F.ranged) lastMeleeIndex = i;
  }
  if (lastMeleeIndex <= rowIndex) return null;

  const hasBeneficiary = view.rows.some((allyRow, j) => {
    if (j === rowIndex || !allyRow.unit || !allyRow.resolved) return false;
    const ally = allyRow.unit;
    return auraTasks.some(
      (task) =>
        task.targetUnits?.includes(ally.id) ||
        Boolean(task.targetClasses && ally.datClass !== undefined && task.targetClasses.includes(ally.datClass)),
    );
  });
  if (!hasBeneficiary) return null;

  return {
    rowIndex,
    targetRowIndex: lastMeleeIndex,
    unitName: u.zh,
    title: '可以让光环源靠后',
    body: '外放光环单位当前排在近战靠前位置，较易过早阵亡导致光环中断。',
    actionLabel: '移至近战末行',
  };
}
