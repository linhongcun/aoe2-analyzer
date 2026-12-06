/**
 * 外部骚扰草稿校验、领域入参校验、ev/b_ev URL 编解码与摘要工具（issue 1954）。
 * 纯领域模块：100% CORE-free、ECO-free、mapModels-free，由 buildHarassment.ts 统一导出。
 */
import {
  HARASSMENT_BOUNDS,
  HARASSMENT_TASKS,
  MAX_GOLD_RELOCATE_EVENTS,
  MAX_HARASSMENT_EVENTS,
  type GoldRelocateCampStrategy,
  type GoldRelocateEvent,
  type GoldRelocateTargetSite,
  type HarassmentEvent,
  type HarassmentTask,
} from './buildHarassmentTypes';

export const HARASSMENT_TASK_LABELS_ZH: Readonly<Record<HarassmentTask, string>> = {
  wood: '伐木',
  gold: '采金',
  berries: '浆果',
  farm: '农田',
  stone: '采石',
};

const TASK_TO_CODE: Readonly<Record<HarassmentTask, string>> = {
  wood: 'w',
  gold: 'g',
  berries: 'b',
  farm: 'f',
  stone: 's',
};

const CODE_TO_TASK: Readonly<Record<string, HarassmentTask>> = {
  w: 'wood',
  g: 'gold',
  b: 'berries',
  f: 'farm',
  s: 'stone',
};

const round1 = (x: number) => Math.round(x * 10) / 10;
const fmtTileNum = (x: number) => {
  const r = round1(x);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

export function formatHarassmentClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

/** 解析用户输入的时间文本：支持 MM:SS（如 10:30）或 0–3600 整数秒。 */
export function parseTimeInputSec(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const sec = Number(trimmed);
    return Number.isInteger(sec) && sec >= HARASSMENT_BOUNDS.atSec.min && sec <= HARASSMENT_BOUNDS.atSec.max ? sec : null;
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (secs > 59) return null;
  const total = mins * 60 + secs;
  return total >= HARASSMENT_BOUNDS.atSec.min && total <= HARASSMENT_BOUNDS.atSec.max ? total : null;
}

export function cloneHarassmentEvents(events?: readonly HarassmentEvent[]): HarassmentEvent[] {
  return events ? events.map((ev) => ({ ...ev })) : [];
}

export interface HarassmentEventDraftRow {
  readonly id: string;
  readonly type: 'raid_shelter' | 'gold_relocate';
  readonly atText: string;
  readonly task: HarassmentTask;
  readonly countText: string;
  readonly durationText: string;
  readonly campStrategy: GoldRelocateCampStrategy;
  readonly targetSite: GoldRelocateTargetSite;
  readonly secTilesText: string;
  readonly walkTilesText: string;
}

export interface HarassmentDraftRowErrors {
  readonly atText?: string;
  readonly countText?: string;
  readonly durationText?: string;
  readonly secTilesText?: string;
  readonly walkTilesText?: string;
}

export interface HarassmentDraftValidationResult {
  readonly valid: boolean;
  readonly rowErrors: readonly HarassmentDraftRowErrors[];
  readonly summaryErrors: readonly string[];
  readonly events: HarassmentEvent[];
}

function parseOptionalTileInput(raw: string): { ok: true; value: number | undefined } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (!/^\d+(?:\.\d)?$/.test(trimmed)) return { ok: false };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < HARASSMENT_BOUNDS.tiles.min || n > HARASSMENT_BOUNDS.tiles.max) return { ok: false };
  return { ok: true, value: round1(n) };
}

function parseIntInput(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** 校验页内草稿行（保留草稿不静默覆写，按 PRD D8 输出行内与汇总错项）。 */
export function validateHarassmentEventDrafts(
  drafts: readonly HarassmentEventDraftRow[],
  options: { readonly supportsThirdGold?: boolean } = {},
): HarassmentDraftValidationResult {
  const rowErrors: HarassmentDraftRowErrors[] = [];
  const summaryErrors: string[] = [];
  const events: HarassmentEvent[] = [];
  if (drafts.length > MAX_HARASSMENT_EVENTS) {
    summaryErrors.push(`单方案最多 ${MAX_HARASSMENT_EVENTS} 条外部骚扰事件。`);
  }
  let goldCount = 0;

  for (let i = 0; i < drafts.length; i++) {
    const row = drafts[i]!;
    const errs: { atText?: string; countText?: string; durationText?: string; secTilesText?: string; walkTilesText?: string } = {};
    const label = `事件 ${i + 1}`;
    const atSec = parseTimeInputSec(row.atText);
    if (atSec === null) {
      errs.atText = '触发时刻须为有效 MM:SS（如 10:30）或 0–3600 整数秒。';
      summaryErrors.push(`${label}：${errs.atText}`);
    }
    if (row.type === 'raid_shelter') {
      const count = parseIntInput(row.countText, HARASSMENT_BOUNDS.count.min, HARASSMENT_BOUNDS.count.max);
      if (count === null) {
        errs.countText = `受扰人数须为 ${HARASSMENT_BOUNDS.count.min}–${HARASSMENT_BOUNDS.count.max} 的整数。`;
        summaryErrors.push(`${label}：${errs.countText}`);
      }
      const durationSec = parseIntInput(row.durationText, HARASSMENT_BOUNDS.durationSec.min, HARASSMENT_BOUNDS.durationSec.max);
      if (durationSec === null) {
        errs.durationText = `驻留时长须为 ${HARASSMENT_BOUNDS.durationSec.min}–${HARASSMENT_BOUNDS.durationSec.max} 的整数秒。`;
        summaryErrors.push(`${label}：${errs.durationText}`);
      }
      if (atSec !== null && count !== null && durationSec !== null && HARASSMENT_TASKS.includes(row.task)) {
        events.push({ type: 'raid_shelter', atSec, task: row.task, count, durationSec });
      }
    } else {
      goldCount++;
      if (goldCount > MAX_GOLD_RELOCATE_EVENTS) {
        summaryErrors.push(`${label}：单方案最多 ${MAX_GOLD_RELOCATE_EVENTS} 条「主金被压转次金」事件。`);
      }
      const sec = parseOptionalTileInput(row.secTilesText);
      if (!sec.ok) {
        errs.secTilesText = `次金回 TC 单程须留空或为 ${HARASSMENT_BOUNDS.tiles.min}–${HARASSMENT_BOUNDS.tiles.max} 格（至多 1 位小数）。`;
        summaryErrors.push(`${label}：${errs.secTilesText}`);
      }
      const walk = parseOptionalTileInput(row.walkTilesText);
      if (!walk.ok) {
        errs.walkTilesText = `主金至次金转场单程须留空或为 ${HARASSMENT_BOUNDS.tiles.min}–${HARASSMENT_BOUNDS.tiles.max} 格（至多 1 位小数）。`;
        summaryErrors.push(`${label}：${errs.walkTilesText}`);
      }
      if (atSec !== null && sec.ok && walk.ok && goldCount <= MAX_GOLD_RELOCATE_EVENTS) {
        const targetSite: GoldRelocateTargetSite = row.targetSite === 'third' && options.supportsThirdGold ? 'third' : 'secondary';
        const ev: GoldRelocateEvent = {
          type: 'gold_relocate',
          atSec,
          campStrategy: row.campStrategy === 'walk_tc' ? 'walk_tc' : 'build_camp',
          ...(targetSite === 'third' ? { targetSite: 'third' } : {}),
          ...(sec.value !== undefined ? { secondaryGoldToTcTiles: sec.value } : {}),
          ...(walk.value !== undefined ? { relocateWalkTiles: walk.value } : {}),
        };
        events.push(ev);
      }
    }
    rowErrors.push(errs);
  }

  return {
    valid: summaryErrors.length === 0,
    rowErrors,
    summaryErrors,
    events: summaryErrors.length === 0 ? events : [],
  };
}

/** 校验领域入参中的 harassmentEvents（供 validateCustomBuildGoal 边界调用）。 */
export function validateHarassmentEvents(
  raw: unknown,
): { ok: true; value: HarassmentEvent[] | undefined } | { ok: false; reasonZh: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (!Array.isArray(raw)) return { ok: false, reasonZh: '外部骚扰事件必须是数组。' };
  if (raw.length > MAX_HARASSMENT_EVENTS) {
    return { ok: false, reasonZh: `单方案最多 ${MAX_HARASSMENT_EVENTS} 条外部骚扰事件。` };
  }
  const out: HarassmentEvent[] = [];
  let goldCount = 0;
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, reasonZh: `第 ${i + 1} 条骚扰事件格式无效。` };
    }
    const obj = item as Record<string, unknown>;
    const atSec = obj.atSec;
    if (typeof atSec !== 'number' || !Number.isInteger(atSec) || atSec < HARASSMENT_BOUNDS.atSec.min || atSec > HARASSMENT_BOUNDS.atSec.max) {
      return { ok: false, reasonZh: `第 ${i + 1} 条骚扰事件触发时刻越界（须为 0–3600 整数秒）。` };
    }
    if (obj.type === 'raid_shelter') {
      const task = obj.task;
      if (typeof task !== 'string' || !(HARASSMENT_TASKS as readonly string[]).includes(task)) {
        return { ok: false, reasonZh: `第 ${i + 1} 条停采躲 TC 事件工种不受支持。` };
      }
      const count = obj.count;
      const dur = obj.durationSec;
      if (typeof count !== 'number' || !Number.isInteger(count) || count < HARASSMENT_BOUNDS.count.min || count > HARASSMENT_BOUNDS.count.max) {
        return { ok: false, reasonZh: `第 ${i + 1} 条停采躲 TC 人数越界（0–80 整数）。` };
      }
      if (
        typeof dur !== 'number' ||
        !Number.isInteger(dur) ||
        dur < HARASSMENT_BOUNDS.durationSec.min ||
        dur > HARASSMENT_BOUNDS.durationSec.max
      ) {
        return { ok: false, reasonZh: `第 ${i + 1} 条停采躲 TC 驻留时长越界（0–600 整数秒）。` };
      }
      out.push({ type: 'raid_shelter', atSec, task: task as HarassmentTask, count, durationSec: dur });
    } else if (obj.type === 'gold_relocate') {
      goldCount++;
      if (goldCount > MAX_GOLD_RELOCATE_EVENTS) {
        return { ok: false, reasonZh: `单方案最多 ${MAX_GOLD_RELOCATE_EVENTS} 条「主金被压转次金」事件。` };
      }
      const strat = obj.campStrategy;
      if (strat !== 'build_camp' && strat !== 'walk_tc') {
        return { ok: false, reasonZh: `第 ${i + 1} 条主金转次金营地策略无效。` };
      }
      const site = obj.targetSite;
      if (site !== undefined && site !== 'secondary' && site !== 'third') {
        return { ok: false, reasonZh: `第 ${i + 1} 条主金转次金目标矿点无效。` };
      }
      const sec = obj.secondaryGoldToTcTiles;
      if (
        sec !== undefined &&
        (typeof sec !== 'number' || !Number.isFinite(sec) || sec < HARASSMENT_BOUNDS.tiles.min || sec > HARASSMENT_BOUNDS.tiles.max)
      ) {
        return { ok: false, reasonZh: `第 ${i + 1} 条次金回 TC 单程格数越界（1–60）。` };
      }
      const walk = obj.relocateWalkTiles;
      if (
        walk !== undefined &&
        (typeof walk !== 'number' || !Number.isFinite(walk) || walk < HARASSMENT_BOUNDS.tiles.min || walk > HARASSMENT_BOUNDS.tiles.max)
      ) {
        return { ok: false, reasonZh: `第 ${i + 1} 条主金至次金转场单程格数越界（1–60）。` };
      }
      out.push({
        type: 'gold_relocate',
        atSec,
        campStrategy: strat,
        ...(site === 'third' ? { targetSite: 'third' } : {}),
        ...(sec !== undefined ? { secondaryGoldToTcTiles: round1(sec) } : {}),
        ...(walk !== undefined ? { relocateWalkTiles: round1(walk) } : {}),
      });
    } else {
      return { ok: false, reasonZh: `第 ${i + 1} 条骚扰事件类型不受支持。` };
    }
  }
  return { ok: true, value: out.length > 0 ? out : undefined };
}

/** 编码事件数组为紧凑 URL 参数值（空数组返回 ''，调用方省略 ev 键）。 */
export function encodeHarassmentParam(events?: readonly HarassmentEvent[]): string {
  if (!events || events.length === 0) return '';
  const tokens: string[] = [];
  for (const ev of events) {
    if (ev.type === 'raid_shelter') {
      tokens.push(`rs:${ev.atSec}:${TASK_TO_CODE[ev.task]}:${ev.count}:${ev.durationSec}`);
    } else {
      const strat = ev.campStrategy === 'walk_tc' ? 't' : 'c';
      const site = ev.targetSite === 'third' ? '3' : '2';
      const sec = ev.secondaryGoldToTcTiles !== undefined ? fmtTileNum(ev.secondaryGoldToTcTiles) : '';
      const walk = ev.relocateWalkTiles !== undefined ? fmtTileNum(ev.relocateWalkTiles) : '';
      if (walk) tokens.push(`gr:${ev.atSec}:${strat}:${site}:${sec}:${walk}`);
      else if (sec) tokens.push(`gr:${ev.atSec}:${strat}:${site}:${sec}`);
      else if (site === '3') tokens.push(`gr:${ev.atSec}:${strat}:3`);
      else tokens.push(`gr:${ev.atSec}:${strat}`);
    }
  }
  return tokens.join(',');
}

const uniqPush = (list: string[], msg: string) => {
  if (!list.includes(msg)) list.push(msg);
};

/** 外部 URL 单项容错解码（PRD D8 + TRD §3.4）。 */
export function decodeHarassmentParam(
  raw: string | null | undefined,
  options: { readonly supportsThirdGold?: boolean } = {},
): { readonly events: HarassmentEvent[]; readonly notices: string[] } {
  const notices: string[] = [];
  if (raw === null || raw === undefined) return { events: [], notices };
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'none') return { events: [], notices };

  const events: HarassmentEvent[] = [];
  let goldCount = 0;
  let hadTruncated = false;

  for (const rawToken of trimmed.split(',')) {
    const token = rawToken.trim();
    if (!token) continue;
    const parts = token.split(':');
    const kind = parts[0];

    if (kind === 'rs') {
      if (parts.length !== 5) {
        uniqPush(notices, `外部骚扰项「${token}」格式无效，已移除该子项。`);
        continue;
      }
      const atSec = parseIntInput(parts[1]!, HARASSMENT_BOUNDS.atSec.min, HARASSMENT_BOUNDS.atSec.max);
      const task = CODE_TO_TASK[parts[2]!];
      const count = parseIntInput(parts[3]!, HARASSMENT_BOUNDS.count.min, HARASSMENT_BOUNDS.count.max);
      const durationSec = parseIntInput(parts[4]!, HARASSMENT_BOUNDS.durationSec.min, HARASSMENT_BOUNDS.durationSec.max);
      if (atSec === null || !task || count === null || durationSec === null) {
        uniqPush(notices, `外部骚扰项「${token}」参数无效或越界，已移除该子项。`);
        continue;
      }
      if (events.length >= MAX_HARASSMENT_EVENTS) {
        hadTruncated = true;
        continue;
      }
      events.push({ type: 'raid_shelter', atSec, task, count, durationSec });
      continue;
    }

    if (kind === 'gr') {
      if (parts.length < 3 || parts.length > 6) {
        uniqPush(notices, `外部骚扰项「${token}」格式无效，已移除该子项。`);
        continue;
      }
      const atSec = parseIntInput(parts[1]!, HARASSMENT_BOUNDS.atSec.min, HARASSMENT_BOUNDS.atSec.max);
      const stratCode = parts[2]!;
      const campStrategy: GoldRelocateCampStrategy | null = stratCode === 'c' ? 'build_camp' : stratCode === 't' ? 'walk_tc' : null;
      const siteCode = parts[3] ?? '2';
      let targetSite: GoldRelocateTargetSite | null = siteCode === '' || siteCode === '2' ? 'secondary' : siteCode === '3' ? 'third' : null;
      const secParsed = parseOptionalTileInput(parts[4] ?? '');
      const walkParsed = parseOptionalTileInput(parts[5] ?? '');
      if (atSec === null || !campStrategy || !targetSite || !secParsed.ok || !walkParsed.ok) {
        uniqPush(notices, `外部骚扰项「${token}」参数无效或越界，已移除该子项。`);
        continue;
      }
      if (goldCount >= MAX_GOLD_RELOCATE_EVENTS) {
        uniqPush(notices, '单方案最多 1 条「主金被压转次金」事件，已移除多余项。');
        continue;
      }
      if (events.length >= MAX_HARASSMENT_EVENTS) {
        hadTruncated = true;
        continue;
      }
      if (targetSite === 'third' && options.supportsThirdGold === false) {
        targetSite = 'secondary';
        uniqPush(notices, '当前地图不含墙外三金物理模型，已回落为次金并保留其余参数。');
      }
      goldCount++;
      events.push({
        type: 'gold_relocate',
        atSec,
        campStrategy,
        ...(targetSite === 'third' ? { targetSite: 'third' } : {}),
        ...(secParsed.value !== undefined ? { secondaryGoldToTcTiles: secParsed.value } : {}),
        ...(walkParsed.value !== undefined ? { relocateWalkTiles: walkParsed.value } : {}),
      });
      continue;
    }

    uniqPush(notices, `外部骚扰项「${token}」无法识别，已移除该子项。`);
  }

  if (hadTruncated) {
    uniqPush(notices, '单方案最多 4 条外部骚扰事件，已仅保留前 4 条。');
  }

  return { events, notices };
}

/** A/B 对照 B 侧增量键 b_ev 编码：相同返回 null（省略），B 清空返回 ''（写出 b_ev=）。 */
export function encodeHarassmentAbDiff(
  eventsA?: readonly HarassmentEvent[],
  eventsB?: readonly HarassmentEvent[],
): string | null {
  const encA = encodeHarassmentParam(eventsA);
  const encB = encodeHarassmentParam(eventsB);
  if (encA === encB) return null;
  return encB;
}

/** A/B 对照 B 侧 b_ev 解码：null 继承 A，空串或 none 清空为 []，其余按单项容错解码。 */
export function decodeHarassmentAbOverride(
  rawBEv: string | null,
  eventsA: readonly HarassmentEvent[],
  options: { readonly supportsThirdGold?: boolean } = {},
): { readonly events: HarassmentEvent[]; readonly notices: string[] } {
  if (rawBEv === null) {
    return { events: cloneHarassmentEvents(eventsA), notices: [] };
  }
  const trimmed = rawBEv.trim();
  if (trimmed === '' || trimmed === 'none') {
    return { events: [], notices: [] };
  }
  return decodeHarassmentParam(rawBEv, options);
}

/** 单条或整组骚扰事件的简洁中文摘要（绝不使用 Unicode 箭头符号）。 */
export function summarizeHarassmentEvent(ev: HarassmentEvent): string {
  const clock = formatHarassmentClock(ev.atSec);
  if (ev.type === 'raid_shelter') {
    return `${clock} ${HARASSMENT_TASK_LABELS_ZH[ev.task]}${ev.count}人躲TC ${ev.durationSec}秒`;
  }
  const siteLabel = ev.targetSite === 'third' ? '转墙外三金' : '转次金';
  const stratLabel = ev.campStrategy === 'walk_tc' ? '回TC' : '补新营';
  return `${clock} ${siteLabel}（${stratLabel}）`;
}

export function summarizeHarassmentEvents(events?: readonly HarassmentEvent[]): string {
  if (!events || events.length === 0) return '无骚扰';
  return events.map(summarizeHarassmentEvent).join('；');
}

export function eventToDraftRow(ev: HarassmentEvent, id: string): HarassmentEventDraftRow {
  if (ev.type === 'raid_shelter') {
    return {
      id,
      type: 'raid_shelter',
      atText: formatHarassmentClock(ev.atSec),
      task: ev.task,
      countText: String(ev.count),
      durationText: String(ev.durationSec),
      campStrategy: 'build_camp',
      targetSite: 'secondary',
      secTilesText: '',
      walkTilesText: '',
    };
  }
  return {
    id,
    type: 'gold_relocate',
    atText: formatHarassmentClock(ev.atSec),
    task: 'gold',
    countText: '4',
    durationText: '30',
    campStrategy: ev.campStrategy,
    targetSite: ev.targetSite ?? 'secondary',
    secTilesText: ev.secondaryGoldToTcTiles !== undefined ? fmtTileNum(ev.secondaryGoldToTcTiles) : '',
    walkTilesText: ev.relocateWalkTiles !== undefined ? fmtTileNum(ev.relocateWalkTiles) : '',
  };
}
