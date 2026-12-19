/** 把 BuildTimeline 整理成时间线界面要画的行和摘要（纯函数，不碰 React）。 */
import { TC_BUSY_ZH, type Anomaly, type BuildTimeline, type ErrBand, type Res } from '../../domain/buildSim';
import { floorSec, formatClock } from '../../domain/formatTime';
import { AGE_SHORT_ZH, RES_ZH as RESOURCE_NAMES } from '../../domain/ratings';
import { parseEnumParam, parseIntParam } from '../../domain/shared/queryCodec';
import { villagerGroups } from './timelineFollowups';

export type RowKey = 'tc' | 'food' | 'wood' | 'gold' | 'stone' | 'military';
export interface Seg { from: number; to: number; label: string; kind: 'villager' | 'ageup' | Res | 'military'; step?: number }
export interface AgeMark { age: 'feudal' | 'castle' | 'imperial'; nameZh: string; clickAt: number; reachAt: number; errSec: ErrBand; vils: number; pop: { used: number; cap: number } }
export interface Bottleneck {
  type: Anomaly['type']; from: number; to: number; sec: number; label: string; reasonZh: string; step: number;
  resource?: Res; shortfall?: number; busy?: Anomaly['busy']; total?: number;
}
export interface TimelineView { end: number; rows: Record<RowKey, Seg[]>; ages: AgeMark[]; bottlenecks: Bottleneck[]; top: Bottleneck | null; timeout: boolean; tOut: number; tcIdleTotal: number }
export interface RowSeg<T> { a: T; start: number; end: number }

export const AGE_ZH = { feudal: AGE_SHORT_ZH[2]!, castle: AGE_SHORT_ZH[3]!, imperial: AGE_SHORT_ZH[4]! } as const;
export const RES_ZH: Record<Res, string> = { food: RESOURCE_NAMES.Food!, wood: RESOURCE_NAMES.Wood!, gold: RESOURCE_NAMES.Gold!, stone: RESOURCE_NAMES.Stone! };
export const ROW_SEG_MAX = 3;
export const mmss = formatClock;
export const rowTime = (s: { startAt: number; researchAt?: number }) => s.researchAt ?? s.startAt;

const PRIO: Record<Anomaly['type'], number> = { pop_block: 0, prereq_wait: 1, timeout: 2, idle_tc: 3, resource_short: 4, tc_busy: 5 };
const AGE_N_ZH: Record<number, string> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };
const KIND_ZH: Record<Anomaly['type'], string> = { tc_busy: '城镇中心忙', idle_tc: '城镇中心闲置', pop_block: '卡人口', prereq_wait: '等前置建筑', resource_short: '缺资源', timeout: '超时' };
const dur = (a: Pick<Anomaly, 'waitSec' | 'from' | 'to'>) => a.waitSec ?? a.to - a.from;
const sameKind = (b: Pick<Bottleneck, 'type' | 'resource' | 'busy'>) => `${b.type}|${b.resource ?? ''}|${b.busy ?? ''}`;

export const pickReason = <T extends Pick<Anomaly, 'type' | 'waitSec' | 'from' | 'to'>>(list: readonly T[]): T | null =>
  [...list].sort((a, b) => PRIO[a.type] - PRIO[b.type] || dur(b) - dur(a))[0] ?? null;

export function rowSegments<T extends Pick<Anomaly, 'type' | 'waitSec' | 'from' | 'to'>>(list: readonly T[], clip?: { from: number; to: number }): RowSeg<T>[] {
  const groups: { from: number; to: number; items: T[] }[] = [];
  for (const a of [...list].sort((x, y) => x.from - y.from || x.to - y.to)) {
    const g = groups[groups.length - 1];
    if (g && (a.from < g.to - 0.05 || (a.to - a.from <= 0.05 && a.from <= g.to + 0.05))) {
      g.items.push(a);
      g.to = Math.max(g.to, a.to);
    } else groups.push({ from: a.from, to: a.to, items: [a] });
  }
  const segs = groups.map((g) => ({ a: pickReason(g.items)!, start: g.from, end: g.to }));
  return clip
    ? segs.map((x) => ({ ...x, start: Math.max(x.start, clip.from), end: Math.min(x.end, clip.to) })).filter((x, k) => x.end - x.start > 0.05 || (k === 0 && segs.length === 1))
    : segs;
}

export const segLabel = (x: RowSeg<Anomaly>, tOut = Infinity) => bottleneckLabel({ ...x.a, waitSec: x.end - x.start }, tOut);

export function bottleneckLabel(a: Anomaly, tOut = Infinity): string {
  const d = mmss(dur(a));
  if (a.type === 'pop_block') return a.to >= tOut - 1e-6 ? `卡人口 · 约 ${mmss(a.from)} 起` : `卡人口 · 约 ${d}`;
  if (a.type === 'idle_tc') return `城镇中心闲置 · 约 ${d}`;
  if (a.type === 'prereq_wait') {
    if (!a.researchSite && a.age === undefined && a.need === undefined && a.reasonZh) return dur(a) > 1e-9 ? `等${a.missing?.[0] ?? '前置'} · 约 ${d}` : a.reasonZh;
    return `等前置建筑 · 约 ${d}`;
  }
  if (a.type === 'tc_busy') return `${TC_BUSY_ZH[a.busy ?? 'vil']} · 约 ${d}`;
  if (a.type === 'resource_short') return `${a.resource ? RES_ZH[a.resource] : '资源'}差 ${a.shortfall ?? '?'} · 约 ${d}`;
  return '60 分钟内到不了';
}

export function prereqDetail(a: Pick<Anomaly, 'age' | 'need' | 'missing' | 'researchSite'> & { reasonZh?: string }): string {
  if (a.researchSite) return `研究前需等${a.researchSite}建成`;
  if (a.age === undefined && a.need === undefined && a.reasonZh) return a.reasonZh;
  const age = a.age ?? 3;
  return `升${AGE_N_ZH[age]}需先建完 ${a.need ?? 2} 座${AGE_N_ZH[age - 1]}建筑${a.missing?.length ? `（还差：${a.missing.join('、')}）` : ''}`;
}

export function pickSummaryBottleneck(list: readonly Bottleneck[]): Bottleneck | null {
  const byTime = [...list].sort((a, b) => a.from - b.from || PRIO[a.type] - PRIO[b.type]);
  const pop = byTime.find((b) => b.type === 'pop_block');
  if (pop) return { ...pop, total: pop.sec };
  const timeout = byTime.find((b) => b.type === 'timeout');
  if (timeout) return { ...timeout, total: 0 };
  const groups = new Map<string, { first: Bottleneck; total: number }>();
  for (const b of byTime) {
    const g = groups.get(sameKind(b));
    if (g) g.total += b.sec;
    else groups.set(sameKind(b), { first: b, total: b.sec });
  }
  let best: { first: Bottleneck; total: number } | null = null;
  for (const g of groups.values()) if (!best || floorSec(g.total) > floorSec(best.total)) best = g;
  return best ? { ...best.first, total: best.total } : null;
}

export function summaryParts(b: Bottleneck | null, targetZh: string): { reason: string; time: string | null } {
  if (!b) return { reason: '没有卡点', time: null };
  if (b.type === 'timeout') return { reason: `60 分钟内到不了${targetZh}`, time: null };
  if (b.type === 'pop_block') return { reason: '卡人口', time: `约 ${formatClock(b.from)} 起` };
  const kind = b.type === 'resource_short' ? (b.resource ? `卡在${RES_ZH[b.resource]}` : '缺资源') : b.type === 'tc_busy' ? TC_BUSY_ZH[b.busy ?? 'vil'] : KIND_ZH[b.type];
  return { reason: kind, time: `约 ${formatClock(b.total ?? b.sec)}` };
}

export function summaryText(b: Bottleneck | null, targetZh: string): { main: string; sub: string } {
  const { reason, time } = summaryParts(b, targetZh);
  return { main: time ? `${reason} ${time}` : reason, sub: b ? `第 ${b.step + 1} 步` : '' };
}

export const rangeText = (t: number, e: { early: number; late: number }) => (floorSec(t - e.early) === floorSec(t + e.late) ? null : `${mmss(t - e.early)}–${mmss(t + e.late)}`);
export const rangeLabel = (t: number, e: { early: number; late: number }) => { const r = rangeText(t, e); return r ? `误差 ${r}` : null; };

export function buildView(tl: BuildTimeline, unitName: (id: string) => string): TimelineView {
  const steps = [...tl.steps].sort((a, b) => a.startAt - b.startAt || a.index - b.index);
  const tOut = tl.anomalies.find((a) => a.type === 'timeout')?.from ?? Infinity;
  const finite = tl.steps.filter((s) => s.doneAt < tOut - 1e-6);
  const end = Math.max(60, ...finite.map((s) => s.doneAt), ...tl.ageUps.map((a) => a.reachAt + a.errSec.late)) + 30;

  const resRow = (r: Res): Seg[] => {
    const out: Seg[] = [];
    steps.forEach((s, i) => {
      const n = s.villagers[r], to = steps[i + 1]?.startAt ?? end;
      if (!n || to <= s.startAt) return;
      const last = out[out.length - 1], label = r === 'stone' ? `${n} 人采石` : String(n);
      if (last && last.label === label && Math.abs(last.to - s.startAt) < 1e-6) last.to = to;
      else out.push({ from: s.startAt, to, label, kind: r, step: s.index });
    });
    return out;
  };

  const bengaliEvents =
    tl.civ === 'Bengalis' && tl.bonusVillagerEvents?.length &&
    tl.bonusVillagerEvents.every(
      (ev) => [847, 848, 849].includes(ev.tech) && ev.trigger === ev.tech - 746 && Number.isSafeInteger(ev.count) && ev.count > 0 && ev.count % 2 === 0 &&
        tl.ageUps.some((age) => ({ feudal: 101, castle: 102, imperial: 103 })[age.age] === ev.trigger && Math.abs(age.reachAt - ev.at) < 1e-6),
    ) ? tl.bonusVillagerEvents : null;
  const bonusEvs = tl.civ === 'Wei' && tl.villagerEvents && tl.bonusVillagerEvents ? tl.bonusVillagerEvents : bengaliEvents && tl.villagerEvents ? bengaliEvents : null;
  const vilsAt = (t: number) =>
    bonusEvs && tl.villagerEvents
      ? 3 + tl.villagerEvents.filter((ev) => ev.to <= t + 1e-6).length + bonusEvs.filter((ev) => ev.at <= t + 1e-6).reduce((n, ev) => n + ev.count, 0)
      : steps.filter((s) => s.startAt <= t + 1e-6).reduce((m, s) => Math.max(m, s.vils), steps[0]?.vils ?? 0);

  const tc: Seg[] = [];
  if (tl.villagerEvents) {
    tc.push(
      ...villagerGroups(tl).map((g) => ({ from: g[0]!.from, to: g.at(-1)!.to, label: `村民 ×${g.length} · 约 ${mmss(g[0]!.from)}–${mmss(g.at(-1)!.to)}`, kind: 'villager' as const, step: g[0]!.step })),
      ...tl.ageUps.map((a) => ({ from: a.clickAt, to: a.reachAt, label: `升${AGE_ZH[a.age]}`, kind: 'ageup' as const })),
    );
    tc.sort((a, b) => a.from - b.from);
  } else {
    let cur = 0;
    for (const a of tl.ageUps) {
      if (a.clickAt > cur) tc.push({ from: cur, to: a.clickAt, label: `村民 ×${vilsAt(a.clickAt) - vilsAt(cur)} · 约 ${mmss(cur)}–${mmss(a.clickAt)}`, kind: 'villager' });
      tc.push({ from: a.clickAt, to: a.reachAt, label: `升${AGE_ZH[a.age]}`, kind: 'ageup' });
      cur = a.reachAt;
    }
    const lastDone = Math.min(end, Math.max(...tl.steps.map((s) => s.doneAt)));
    if (lastDone > cur + 1) {
      const n = vilsAt(lastDone) - vilsAt(cur);
      tc.push({ from: cur, to: lastDone, label: n > 0 ? `村民 ×${n} · 约 ${mmss(cur)}–${mmss(lastDone)}` : '', kind: 'villager' });
    }
  }

  const military: Seg[] = tl.steps
    .filter((s) => s.action === 'train' && s.entity?.kind === 'unit' && s.entity.id !== '83')
    .map((s) => ({ from: s.startAt, to: Math.min(end, Math.max(s.doneAt, s.startAt + 1)), label: unitName(s.entity!.id), kind: 'military' as const, step: s.index }));

  const ages: AgeMark[] = tl.ageUps.map((a) => {
    const at = steps.filter((s) => s.startAt <= a.reachAt + 1e-6).pop() ?? steps[0]!;
    const arrival = bengaliEvents?.find((ev) => ev.trigger === { feudal: 101, castle: 102, imperial: 103 }[a.age] && Math.abs(ev.at - a.reachAt) < 1e-6);
    return { age: a.age, nameZh: AGE_ZH[a.age], clickAt: a.clickAt, reachAt: a.reachAt, errSec: a.errSec, vils: vilsAt(a.reachAt), pop: arrival?.pop ?? at.pop };
  });

  const seen = new Set<string>();
  const bottlenecks: Bottleneck[] = [];
  for (const s of tl.steps) {
    for (const a of s.anomalies) {
      const k = `${a.type}|${a.from}|${a.to}|${a.resource ?? ''}`;
      if (seen.has(k)) continue;
      seen.add(k);
      bottlenecks.push({
        type: a.type, from: a.from, to: a.to, sec: dur(a), label: bottleneckLabel(a, tOut), reasonZh: a.reasonZh, step: s.index,
        ...(a.resource ? { resource: a.resource } : {}), ...(a.shortfall !== undefined ? { shortfall: a.shortfall } : {}), ...(a.busy ? { busy: a.busy } : {}),
      });
    }
  }
  bottlenecks.sort((a, b) => a.from - b.from || PRIO[a.type] - PRIO[b.type]);
  const top = pickSummaryBottleneck(bottlenecks);
  return { end, rows: { tc, food: resRow('food'), wood: resRow('wood'), gold: resRow('gold'), stone: resRow('stone'), military }, ages, bottlenecks, top, timeout: top?.type === 'timeout', tOut, tcIdleTotal: tl.tcIdleTotal };
}

export interface TimelineQuery { bo: string | null; civ: string; dist: number; house: boolean; step: number | null; variant: 'aggr' | 'cons' | null }

export function parseQuery(sp: URLSearchParams, boIds: string[], civIds: string[], stepCount: (bo: string) => number = () => Infinity): TimelineQuery {
  const bo = sp.get('bo'), civ = sp.get('civ'), st = sp.get('step');
  const okBo = bo && boIds.includes(bo) ? bo : null;
  const n = st !== null && /^\d+$/.test(st) && Number(st) >= 1 ? Number(st) - 1 : null;
  const variant = parseEnumParam<'aggr' | 'cons' | ''>(sp.get('var'), ['aggr', 'cons'] as const, '');
  return {
    bo: okBo,
    civ: civ && civIds.includes(civ) ? civ : '',
    dist: parseIntParam(sp.get('dist'), 1, 10, 4),
    house: sp.get('house') !== '0',
    step: n !== null && okBo && n < stepCount(okBo) ? n : null,
    variant: variant || null,
  };
}

export type NotePart = { text: string; skip?: true };
export function noteParts(note: string, houseText: readonly string[] | undefined, noHouses: boolean): NotePart[] {
  if (!noHouses || !houseText?.length) return note ? [{ text: note }] : [];
  const out: NotePart[] = [];
  let rest = note;
  for (const f of [...houseText].sort((a, b) => note.indexOf(a) - note.indexOf(b))) {
    const k = rest.indexOf(f);
    if (k < 0) continue;
    if (k > 0) out.push({ text: rest.slice(0, k) });
    out.push({ text: f, skip: true });
    rest = rest.slice(k + f.length);
  }
  if (rest) out.push({ text: rest });
  return out;
}

export function noHouseCompareText(c: { earlierSec: number; startWoodDelta: number; woodNet: number }, ageZh: string): string {
  const t = c.earlierSec >= 0 ? `早 ${mmss(c.earlierSec)}` : `晚 ${mmss(-c.earlierSec)}`;
  const w = c.woodNet >= 0 ? `省 ${Math.round(c.woodNet)}` : `多花 ${Math.round(-c.woodNet)}`;
  const start = c.startWoodDelta < 0 ? `起始少 ${-c.startWoodDelta} 木` : c.startWoodDelta > 0 ? `起始多 ${c.startWoodDelta} 木` : '起始木材相同';
  return `比通用：到达${ageZh} ${t} · 木材按净值${w}（${start}）`;
}
