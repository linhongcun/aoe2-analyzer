/**
 * 沙盘外部骚扰 3 选预设适配器（issue 2004 / issue 2005 冻结共享契约）。
 * 零修改 src/domain/buildHarassment.ts，纯特征层适配器（零 ECO / CORE 冷载依赖），
 * 供 SandboxHarassmentPanel、customBuildCodec、useTimelineHarassment 与 CustomBuildAdvancedSection 共享。
 */
import {
  decodeHarassmentParam,
  encodeHarassmentParam,
  HARASSMENT_PRESETS,
  type HarassmentPresetDef,
} from '../../domain/buildHarassment';
import type { HarassmentEvent } from '../../domain/buildHarassmentTypes';

export type HarassmentPresetId = HarassmentPresetDef['id'];

export const LEGACY_HARASSMENT_NOTICE = '旧链接中的自定义骚扰参数已下线，仅保留受支持的骚扰预设。';

const PRESET_BY_ID: ReadonlyMap<HarassmentPresetId, HarassmentPresetDef> = new Map(
  HARASSMENT_PRESETS.map((preset) => [preset.id, preset]),
);

const isGoldRelocatePreset = (id: HarassmentPresetId): boolean =>
  id === 'gold-relocate-camp-1200' || id === 'gold-relocate-tc-1200';

/** 严格匹配单条骚扰事件是否命中受支持的 3 套预设之一（归并解码器省略的 targetSite: undefined）。 */
export function matchHarassmentPresetId(event: HarassmentEvent): HarassmentPresetId | null {
  if (event.type === 'raid_shelter') {
    if (event.atSec === 630 && event.task === 'wood' && event.count === 4 && event.durationSec === 30) {
      return 'scout-wood-1030';
    }
    return null;
  }
  if (
    event.atSec === 720 &&
    (event.targetSite ?? 'secondary') === 'secondary' &&
    event.secondaryGoldToTcTiles === undefined &&
    event.relocateWalkTiles === undefined
  ) {
    return event.campStrategy === 'walk_tc' ? 'gold-relocate-tc-1200' : 'gold-relocate-camp-1200';
  }
  return null;
}

/** 按 HARASSMENT_PRESETS 固定顺序返回当前已激活的预设 ID 列表（去重且互斥归一）。 */
export function activeHarassmentPresetIds(events: readonly HarassmentEvent[]): HarassmentPresetId[] {
  const active = new Set<HarassmentPresetId>();
  let hasGold = false;
  for (const ev of events) {
    const id = matchHarassmentPresetId(ev);
    if (!id || active.has(id)) continue;
    if (isGoldRelocatePreset(id)) {
      if (hasGold) continue;
      hasGold = true;
    }
    active.add(id);
  }
  return HARASSMENT_PRESETS.map((p) => p.id).filter((id) => active.has(id));
}

/** 将任意骚扰事件数组过滤收敛至合法 3 选预设集合（去重、互斥保首条，按预设表顺序浅拷贝输出）。 */
export function filterHarassmentToPresets(events: readonly HarassmentEvent[]): {
  readonly events: HarassmentEvent[];
  readonly dropped: boolean;
} {
  const kept = new Set<HarassmentPresetId>();
  let hasGold = false;
  let dropped = false;
  for (const ev of events) {
    const id = matchHarassmentPresetId(ev);
    if (!id) {
      dropped = true;
      continue;
    }
    if (kept.has(id)) {
      dropped = true;
      continue;
    }
    if (isGoldRelocatePreset(id)) {
      if (hasGold) {
        dropped = true;
        continue;
      }
      hasGold = true;
    }
    kept.add(id);
  }
  const normalized = HARASSMENT_PRESETS.filter((p) => kept.has(p.id)).map((p) => ({ ...p.event }));
  return { events: normalized, dropped };
}

/**
 * 解码 URL ev= 参数并按 3 选预设白名单收敛。
 * 内部固定传 supportsThirdGold: true，确保 gr:720:c:3 在全地图一致剥离降级，绝不静默转次金。
 */
export function decodePresetHarassmentParam(raw: string | null | undefined): {
  readonly events: HarassmentEvent[];
  readonly notices: string[];
  readonly shouldCleanUrl: boolean;
  readonly cleanEncoded: string;
} {
  const decoded = decodeHarassmentParam(raw, { supportsThirdGold: true });
  const filtered = filterHarassmentToPresets(decoded.events);
  const hadLegacyOrInvalid = filtered.dropped || decoded.notices.length > 0;
  return {
    events: filtered.events,
    notices: hadLegacyOrInvalid ? [LEGACY_HARASSMENT_NOTICE] : [],
    shouldCleanUrl: hadLegacyOrInvalid,
    cleanEncoded: encodeHarassmentParam(filtered.events),
  };
}

/** 切换单枚预设：斥候冲林独立开关，两种转次金互斥二选一，按 HARASSMENT_PRESETS 顺序浅拷贝输出。 */
export function toggleHarassmentPreset(
  current: readonly HarassmentEvent[],
  presetId: HarassmentPresetId,
): HarassmentEvent[] {
  const nextIds = new Set<HarassmentPresetId>(activeHarassmentPresetIds(current));
  if (nextIds.has(presetId)) {
    nextIds.delete(presetId);
  } else {
    if (isGoldRelocatePreset(presetId)) {
      nextIds.delete('gold-relocate-camp-1200');
      nextIds.delete('gold-relocate-tc-1200');
    }
    nextIds.add(presetId);
  }
  return HARASSMENT_PRESETS.filter((p) => nextIds.has(p.id)).map((p) => ({ ...p.event }));
}

/** 返回已启用预设的中文胶囊标签列表（按固定预设顺序）。 */
export function summarizeActiveHarassmentPills(events: readonly HarassmentEvent[]): string[] {
  return activeHarassmentPresetIds(events)
    .map((id) => PRESET_BY_ID.get(id)?.titleZh)
    .filter((zh): zh is string => Boolean(zh));
}
