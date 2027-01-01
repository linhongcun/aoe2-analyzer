/** 外部骚扰草稿校验、领域入参校验、ev/b_ev URL 编解码与摘要工具（issue 1954，纯领域模块）。 */
import { isPlainRecord, parseIntInRange, pushUnique } from '../shared/utils/queryCodec';
import {
  HARASSMENT_BOUNDS, HARASSMENT_TASKS, MAX_GOLD_RELOCATE_EVENTS, MAX_HARASSMENT_EVENTS,
  type GoldRelocateCampStrategy, type GoldRelocateEvent, type GoldRelocateTargetSite, type HarassmentEvent, type HarassmentTask,
} from './buildHarassmentTypes';

export const HARASSMENT_TASK_LABELS_ZH: Readonly<Record<HarassmentTask, string>> = { wood: '伐木', gold: '采金', berries: '浆果', farm: '农田', stone: '采石' };
const TASK_TO_CODE: Readonly<Record<HarassmentTask, string>> = { wood: 'w', gold: 'g', berries: 'b', farm: 'f', stone: 's' };
const CODE_TO_TASK: Readonly<Record<string, HarassmentTask>> = { w: 'wood', g: 'gold', b: 'berries', f: 'farm', s: 'stone' };

const round1 = (x: number) => Math.round(x * 10) / 10;
const fmtTileNum = (x: number) => { const r = round1(x); return Number.isInteger(r) ? String(r) : r.toFixed(1); };
const inIntBound = (v: unknown, b: { min: number; max: number }): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= b.min && v <= b.max;

export function formatHarassmentClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function parseTimeInputSec(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) return parseIntInRange(trimmed, HARASSMENT_BOUNDS.atSec.min, HARASSMENT_BOUNDS.atSec.max);
  const m = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!m || Number(m[2]) > 59) return null;
  const total = Number(m[1]) * 60 + Number(m[2]);
  return total >= HARASSMENT_BOUNDS.atSec.min && total <= HARASSMENT_BOUNDS.atSec.max ? total : null;
}

export const cloneHarassmentEvents = (events?: readonly HarassmentEvent[]): HarassmentEvent[] => (events ? events.map((ev) => ({ ...ev })) : []);

export interface HarassmentEventDraftRow {
  readonly id: string; readonly type: 'raid_shelter' | 'gold_relocate'; readonly atText: string; readonly task: HarassmentTask;
  readonly countText: string; readonly durationText: string; readonly campStrategy: GoldRelocateCampStrategy;
  readonly targetSite: GoldRelocateTargetSite; readonly secTilesText: string; readonly walkTilesText: string;
}
export interface HarassmentDraftRowErrors {
  readonly atText?: string; readonly countText?: string; readonly durationText?: string;
  readonly secTilesText?: string; readonly walkTilesText?: string;
}
export interface HarassmentDraftValidationResult {
  readonly valid: boolean; readonly rowErrors: readonly HarassmentDraftRowErrors[];
  readonly summaryErrors: readonly string[]; readonly events: HarassmentEvent[];
}

function parseOptionalTileInput(raw: string): { ok: true; value: number | undefined } | { ok: false } {
  const t = raw.trim();
  if (!t) return { ok: true, value: undefined };
  if (!/^\d+(?:\.\d)?$/.test(t)) return { ok: false };
  const n = Number(t);
  return Number.isFinite(n) && n >= HARASSMENT_BOUNDS.tiles.min && n <= HARASSMENT_BOUNDS.tiles.max ? { ok: true, value: round1(n) } : { ok: false };
}

export function validateHarassmentEventDrafts(
  drafts: readonly HarassmentEventDraftRow[], options: { readonly supportsThirdGold?: boolean } = {},
): HarassmentDraftValidationResult {
  const rowErrors: HarassmentDraftRowErrors[] = [], summaryErrors: string[] = [], events: HarassmentEvent[] = [];
  if (drafts.length > MAX_HARASSMENT_EVENTS) summaryErrors.push(`单方案最多 ${MAX_HARASSMENT_EVENTS} 条外部骚扰事件。`);
  let goldCount = 0;

  for (let i = 0; i < drafts.length; i++) {
    const row = drafts[i]!, label = `事件 ${i + 1}`;
    const errs: { atText?: string; countText?: string; durationText?: string; secTilesText?: string; walkTilesText?: string } = {};
    const addErr = (k: keyof typeof errs, msg: string) => { errs[k] = msg; summaryErrors.push(`${label}：${msg}`); };
    const atSec = parseTimeInputSec(row.atText);
    if (atSec === null) addErr('atText', '触发时刻须为有效 MM:SS（如 10:30）或 0–3600 整数秒。');

    if (row.type === 'raid_shelter') {
      const count = parseIntInRange(row.countText, HARASSMENT_BOUNDS.count.min, HARASSMENT_BOUNDS.count.max);
      if (count === null) addErr('countText', `受扰人数须为 ${HARASSMENT_BOUNDS.count.min}–${HARASSMENT_BOUNDS.count.max} 的整数。`);
      const durationSec = parseIntInRange(row.durationText, HARASSMENT_BOUNDS.durationSec.min, HARASSMENT_BOUNDS.durationSec.max);
      if (durationSec === null) addErr('durationText', `驻留时长须为 ${HARASSMENT_BOUNDS.durationSec.min}–${HARASSMENT_BOUNDS.durationSec.max} 的整数秒。`);
      if (atSec !== null && count !== null && durationSec !== null && HARASSMENT_TASKS.includes(row.task)) {
        events.push({ type: 'raid_shelter', atSec, task: row.task, count, durationSec });
      }
    } else {
      if (++goldCount > MAX_GOLD_RELOCATE_EVENTS) summaryErrors.push(`${label}：单方案最多 ${MAX_GOLD_RELOCATE_EVENTS} 条「主金被压转次金」事件。`);
      const sec = parseOptionalTileInput(row.secTilesText), walk = parseOptionalTileInput(row.walkTilesText);
      if (!sec.ok) addErr('secTilesText', `次金回 TC 单程须留空或为 ${HARASSMENT_BOUNDS.tiles.min}–${HARASSMENT_BOUNDS.tiles.max} 格（至多 1 位小数）。`);
      if (!walk.ok) addErr('walkTilesText', `主金至次金转场单程须留空或为 ${HARASSMENT_BOUNDS.tiles.min}–${HARASSMENT_BOUNDS.tiles.max} 格（至多 1 位小数）。`);
      if (atSec !== null && sec.ok && walk.ok && goldCount <= MAX_GOLD_RELOCATE_EVENTS) {
        events.push({
          type: 'gold_relocate', atSec, campStrategy: row.campStrategy === 'walk_tc' ? 'walk_tc' : 'build_camp',
          ...(row.targetSite === 'third' && options.supportsThirdGold ? { targetSite: 'third' as const } : {}),
          ...(sec.value !== undefined ? { secondaryGoldToTcTiles: sec.value } : {}),
          ...(walk.value !== undefined ? { relocateWalkTiles: walk.value } : {}),
        });
      }
    }
    rowErrors.push(errs);
  }
  return { valid: summaryErrors.length === 0, rowErrors, summaryErrors, events: summaryErrors.length === 0 ? events : [] };
}

export function validateHarassmentEvents(raw: unknown): { ok: true; value: HarassmentEvent[] | undefined } | { ok: false; reasonZh: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (!Array.isArray(raw)) return { ok: false, reasonZh: '外部骚扰事件必须是数组。' };
  if (raw.length > MAX_HARASSMENT_EVENTS) return { ok: false, reasonZh: `单方案最多 ${MAX_HARASSMENT_EVENTS} 条外部骚扰事件。` };
  const out: HarassmentEvent[] = [];
  let goldCount = 0;
  const badTile = (v: unknown) => v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < HARASSMENT_BOUNDS.tiles.min || v > HARASSMENT_BOUNDS.tiles.max);
  for (let i = 0; i < raw.length; i++) {
    const obj = raw[i], idx = i + 1;
    if (!isPlainRecord(obj)) return { ok: false, reasonZh: `第 ${idx} 条骚扰事件格式无效。` };
    if (!inIntBound(obj.atSec, HARASSMENT_BOUNDS.atSec)) return { ok: false, reasonZh: `第 ${idx} 条骚扰事件触发时刻越界（须为 0–3600 整数秒）。` };
    if (obj.type === 'raid_shelter') {
      if (typeof obj.task !== 'string' || !(HARASSMENT_TASKS as readonly string[]).includes(obj.task)) return { ok: false, reasonZh: `第 ${idx} 条停采躲 TC 事件工种不受支持。` };
      if (!inIntBound(obj.count, HARASSMENT_BOUNDS.count)) return { ok: false, reasonZh: `第 ${idx} 条停采躲 TC 人数越界（0–80 整数）。` };
      if (!inIntBound(obj.durationSec, HARASSMENT_BOUNDS.durationSec)) return { ok: false, reasonZh: `第 ${idx} 条停采躲 TC 驻留时长越界（0–600 整数秒）。` };
      out.push({ type: 'raid_shelter', atSec: obj.atSec, task: obj.task as HarassmentTask, count: obj.count, durationSec: obj.durationSec });
    } else if (obj.type === 'gold_relocate') {
      if (++goldCount > MAX_GOLD_RELOCATE_EVENTS) return { ok: false, reasonZh: `单方案最多 ${MAX_GOLD_RELOCATE_EVENTS} 条「主金被压转次金」事件。` };
      if (obj.campStrategy !== 'build_camp' && obj.campStrategy !== 'walk_tc') return { ok: false, reasonZh: `第 ${idx} 条主金转次金营地策略无效。` };
      if (obj.targetSite !== undefined && obj.targetSite !== 'secondary' && obj.targetSite !== 'third') return { ok: false, reasonZh: `第 ${idx} 条主金转次金目标矿点无效。` };
      if (badTile(obj.secondaryGoldToTcTiles)) return { ok: false, reasonZh: `第 ${idx} 条次金回 TC 单程格数越界（1–60）。` };
      if (badTile(obj.relocateWalkTiles)) return { ok: false, reasonZh: `第 ${idx} 条主金至次金转场单程格数越界（1–60）。` };
      out.push({
        type: 'gold_relocate', atSec: obj.atSec, campStrategy: obj.campStrategy,
        ...(obj.targetSite === 'third' ? { targetSite: 'third' as const } : {}),
        ...(obj.secondaryGoldToTcTiles !== undefined ? { secondaryGoldToTcTiles: round1(obj.secondaryGoldToTcTiles as number) } : {}),
        ...(obj.relocateWalkTiles !== undefined ? { relocateWalkTiles: round1(obj.relocateWalkTiles as number) } : {}),
      });
    } else return { ok: false, reasonZh: `第 ${idx} 条骚扰事件类型不受支持。` };
  }
  return { ok: true, value: out.length > 0 ? out : undefined };
}

export function encodeHarassmentParam(events?: readonly HarassmentEvent[]): string {
  if (!events?.length) return '';
  return events.flatMap((ev) => {
    if (ev.type === 'raid_shelter') {
      return Object.hasOwn(TASK_TO_CODE, ev.task) ? [`rs:${ev.atSec}:${TASK_TO_CODE[ev.task]}:${ev.count}:${ev.durationSec}`] : [];
    }
    const strat = ev.campStrategy === 'walk_tc' ? 't' : 'c', site = ev.targetSite === 'third' ? '3' : '2';
    const sec = ev.secondaryGoldToTcTiles !== undefined ? fmtTileNum(ev.secondaryGoldToTcTiles) : '';
    const walk = ev.relocateWalkTiles !== undefined ? fmtTileNum(ev.relocateWalkTiles) : '';
    return [walk ? `gr:${ev.atSec}:${strat}:${site}:${sec}:${walk}` : sec ? `gr:${ev.atSec}:${strat}:${site}:${sec}` : site === '3' ? `gr:${ev.atSec}:${strat}:3` : `gr:${ev.atSec}:${strat}`];
  }).join(',');
}

export function decodeHarassmentParam(
  raw: string | null | undefined, options: { readonly supportsThirdGold?: boolean } = {},
): { readonly events: HarassmentEvent[]; readonly notices: string[] } {
  const notices: string[] = [];
  const trimmed = raw?.trim() ?? '';
  if (!trimmed || trimmed === 'none') return { events: [], notices };
  const events: HarassmentEvent[] = [];
  let goldCount = 0, hadTruncated = false;

  for (const rawToken of trimmed.split(',')) {
    const token = rawToken.trim();
    if (!token) continue;
    const parts = token.split(':'), kind = parts[0];
    if (kind === 'rs') {
      if (parts.length !== 5) { pushUnique(notices, `外部骚扰项「${token}」格式无效，已移除该子项。`); continue; }
      const atSec = parseIntInRange(parts[1], HARASSMENT_BOUNDS.atSec.min, HARASSMENT_BOUNDS.atSec.max);
      const rawTask = parts[2]!;
      const task = Object.hasOwn(CODE_TO_TASK, rawTask) ? CODE_TO_TASK[rawTask] : undefined;
      const count = parseIntInRange(parts[3], HARASSMENT_BOUNDS.count.min, HARASSMENT_BOUNDS.count.max);
      const durationSec = parseIntInRange(parts[4], HARASSMENT_BOUNDS.durationSec.min, HARASSMENT_BOUNDS.durationSec.max);
      if (atSec === null || !task || count === null || durationSec === null) { pushUnique(notices, `外部骚扰项「${token}」参数无效或越界，已移除该子项。`); continue; }
      if (events.length >= MAX_HARASSMENT_EVENTS) { hadTruncated = true; continue; }
      events.push({ type: 'raid_shelter', atSec, task, count, durationSec });
    } else if (kind === 'gr') {
      if (parts.length < 3 || parts.length > 6) { pushUnique(notices, `外部骚扰项「${token}」格式无效，已移除该子项。`); continue; }
      const atSec = parseIntInRange(parts[1], HARASSMENT_BOUNDS.atSec.min, HARASSMENT_BOUNDS.atSec.max);
      const campStrategy: GoldRelocateCampStrategy | null = parts[2] === 'c' ? 'build_camp' : parts[2] === 't' ? 'walk_tc' : null;
      const siteCode = parts[3] ?? '2';
      let targetSite: GoldRelocateTargetSite | null = siteCode === '' || siteCode === '2' ? 'secondary' : siteCode === '3' ? 'third' : null;
      const secParsed = parseOptionalTileInput(parts[4] ?? ''), walkParsed = parseOptionalTileInput(parts[5] ?? '');
      if (atSec === null || !campStrategy || !targetSite || !secParsed.ok || !walkParsed.ok) { pushUnique(notices, `外部骚扰项「${token}」参数无效或越界，已移除该子项。`); continue; }
      if (goldCount >= MAX_GOLD_RELOCATE_EVENTS) { pushUnique(notices, '单方案最多 1 条「主金被压转次金」事件，已移除多余项。'); continue; }
      if (events.length >= MAX_HARASSMENT_EVENTS) { hadTruncated = true; continue; }
      if (targetSite === 'third' && options.supportsThirdGold === false) {
        targetSite = 'secondary';
        pushUnique(notices, '当前地图不含墙外三金物理模型，已回落为次金并保留其余参数。');
      }
      goldCount++;
      events.push({
        type: 'gold_relocate', atSec, campStrategy,
        ...(targetSite === 'third' ? { targetSite: 'third' as const } : {}),
        ...(secParsed.value !== undefined ? { secondaryGoldToTcTiles: secParsed.value } : {}),
        ...(walkParsed.value !== undefined ? { relocateWalkTiles: walkParsed.value } : {}),
      } satisfies GoldRelocateEvent);
    } else pushUnique(notices, `外部骚扰项「${token}」无法识别，已移除该子项。`);
  }
  if (hadTruncated) pushUnique(notices, '单方案最多 4 条外部骚扰事件，已仅保留前 4 条。');
  return { events, notices };
}

export function encodeHarassmentAbDiff(eventsA?: readonly HarassmentEvent[], eventsB?: readonly HarassmentEvent[]): string | null {
  const encA = encodeHarassmentParam(eventsA), encB = encodeHarassmentParam(eventsB);
  return encA === encB ? null : encB;
}

export function decodeHarassmentAbOverride(
  rawBEv: string | null, eventsA: readonly HarassmentEvent[], options: { readonly supportsThirdGold?: boolean } = {},
): { readonly events: HarassmentEvent[]; readonly notices: string[] } {
  if (rawBEv === null) return { events: cloneHarassmentEvents(eventsA), notices: [] };
  const t = rawBEv.trim();
  return t === '' || t === 'none' ? { events: [], notices: [] } : decodeHarassmentParam(rawBEv, options);
}

export function summarizeHarassmentEvent(ev: HarassmentEvent): string {
  const clock = formatHarassmentClock(ev.atSec);
  if (ev.type === 'raid_shelter') return Object.hasOwn(HARASSMENT_TASK_LABELS_ZH, ev.task) ? `${clock} ${HARASSMENT_TASK_LABELS_ZH[ev.task]}${ev.count}人躲TC ${ev.durationSec}秒` : '';
  return `${clock} ${ev.targetSite === 'third' ? '转墙外三金' : '转次金'}（${ev.campStrategy === 'walk_tc' ? '回TC' : '补新营'}）`;
}

export const summarizeHarassmentEvents = (events?: readonly HarassmentEvent[]): string =>
  events?.length ? events.map(summarizeHarassmentEvent).join('；') : '无骚扰';

export function eventToDraftRow(ev: HarassmentEvent, id: string): HarassmentEventDraftRow {
  if (ev.type === 'raid_shelter') {
    return { id, type: 'raid_shelter', atText: formatHarassmentClock(ev.atSec), task: ev.task, countText: String(ev.count), durationText: String(ev.durationSec), campStrategy: 'build_camp', targetSite: 'secondary', secTilesText: '', walkTilesText: '' };
  }
  return {
    id, type: 'gold_relocate', atText: formatHarassmentClock(ev.atSec), task: 'gold', countText: '4', durationText: '30',
    campStrategy: ev.campStrategy, targetSite: ev.targetSite ?? 'secondary',
    secTilesText: ev.secondaryGoldToTcTiles !== undefined ? fmtTileNum(ev.secondaryGoldToTcTiles) : '',
    walkTilesText: ev.relocateWalkTiles !== undefined ? fmtTileNum(ev.relocateWalkTiles) : '',
  };
}
