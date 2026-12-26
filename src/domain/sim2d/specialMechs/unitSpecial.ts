/**
 * issue 2580：统一零分配特色机制查表原语。
 * 启动期按原槽序与槽内战斗 garrison 组序一次性展平为只读数组，运行时查表 O(1) 无堆分配。
 * 严格隔离实体边界：野战读 field[rowIndex]，弹出驻军读 garrison[garrisonGroupIndex]，下马派生物与建筑恒返回 undefined。
 */
import type { Sim2dInput, Sim2dRowSpecialConfig, Sim2dRuntimeUnit } from '../types';

export interface Sim2dSpecialLookup {
  readonly fieldA: readonly (Sim2dRowSpecialConfig | undefined)[];
  readonly fieldB: readonly (Sim2dRowSpecialConfig | undefined)[];
  /** 按 input.buildings.{a,b} 原始槽位顺序及槽内战斗 garrison 组顺序展平，下标严格等于 u.garrisonGroupIndex */
  readonly garrisonA: readonly (Sim2dRowSpecialConfig | undefined)[];
  readonly garrisonB: readonly (Sim2dRowSpecialConfig | undefined)[];
}

function flattenSideGarrisonSpecials(input: Sim2dInput, side: 'a' | 'b'): (Sim2dRowSpecialConfig | undefined)[] {
  const out: (Sim2dRowSpecialConfig | undefined)[] = [];
  const slots = input.buildings?.[side];
  if (slots?.length) {
    for (let i = 0; i < slots.length; i++) {
      const groups = slots[i]!.garrison;
      if (!groups?.length) continue;
      for (let g = 0; g < groups.length; g++) {
        out.push(groups[g]!.special);
      }
    }
  }
  // issue 2628：冲车驻军特殊配置按原野战行序紧接建筑驻军组之后展平，下标严格对齐 garrisonGroupIndex。
  const rows = side === 'a' ? input.a : input.b;
  for (let r = 0; r < rows.length; r++) {
    if (rows[r]!.ramGarrison) out.push(rows[r]!.ramGarrison!.special);
  }
  return out;
}

export function createSpecialLookup(input: Sim2dInput): Sim2dSpecialLookup {
  return {
    fieldA: input.a.map((r) => r.special),
    fieldB: input.b.map((r) => r.special),
    garrisonA: flattenSideGarrisonSpecials(input, 'a'),
    garrisonB: flattenSideGarrisonSpecials(input, 'b'),
  };
}

export function unitSpecialConfig(
  lookup: Sim2dSpecialLookup,
  u: Sim2dRuntimeUnit,
): Sim2dRowSpecialConfig | undefined {
  if (u.entityKind === 'building') return undefined;
  if (!u.isDynamicSpawn) {
    return (u.side === 'a' ? lookup.fieldA : lookup.fieldB)[u.rowIndex];
  }
  if (u.spawnKind === 'garrison' && u.garrisonGroupIndex !== undefined) {
    return (u.side === 'a' ? lookup.garrisonA : lookup.garrisonB)[u.garrisonGroupIndex];
  }
  return undefined;
}
