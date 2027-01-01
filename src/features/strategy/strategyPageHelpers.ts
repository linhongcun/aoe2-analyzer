/**
 * StrategyPage 辅助常量与纯派生函数（issue 2659 / issue 2681 自 StrategyPage 拆出，严禁反引 StrategyPage）。
 */
import { civByEn, type Core } from '../../data';
import { MAP_STRATEGIES, type StrategyTopicContent } from '../../data/mapStrategies';
import { formatRevealBreakdownZh, resolveMapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import type { MapMatchSize, MapPhysicalModel } from '../../domain/mapModelTypes';
import {
  STRATEGY_MAP_REGISTRY,
  type StrategyAge,
  type StrategyInvalidField,
  type StrategyMapId,
  type StrategyTopicSlug,
} from '../../domain/strategyRoute';
import type { Trees } from '../../domain/types';
import { setStrategyAdapterRuntimeCtx } from './strategyAdapterRegistry';
import type {
  StrategyLoadFailureBanner,
  StrategyPhysicalCardItem,
  StrategyTopicAdapter,
  StrategyTopicDataDeps,
  StrategyTopicRenderModel,
  StrategyTopicSharedContext,
} from './strategyWorkbenchContract';

export interface SavedTopicEntry {
  readonly size: MapMatchSize;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly extra: Readonly<Record<string, string | undefined>>;
}

export type DraftErrorsByScope = Readonly<Record<string, Readonly<Record<string, StrategyInvalidField>>>>;

export function updateDraftErrorBucket(
  prev: DraftErrorsByScope,
  sk: string,
  key: string,
  field: StrategyInvalidField | null,
): DraftErrorsByScope {
  const bucket = prev[sk];
  if (field === null) {
    if (!bucket || !(key in bucket)) return prev;
    const nextBucket = { ...bucket };
    delete nextBucket[key];
    if (Object.keys(nextBucket).length === 0) {
      const next = { ...prev };
      delete next[sk];
      return next;
    }
    return { ...prev, [sk]: nextBucket };
  }
  return { ...prev, [sk]: { ...(bucket ?? {}), [key]: field } };
}

export function dropDraftErrorBuckets(prev: DraftErrorsByScope, scopes: readonly string[]): DraftErrorsByScope {
  let next: Record<string, Readonly<Record<string, StrategyInvalidField>>> | null = null;
  for (const sk of scopes) {
    if (!(sk in prev)) continue;
    if (!next) next = { ...prev };
    delete next[sk];
  }
  return next ?? prev;
}

function unitUsableInAgeLight(core: Core, trees: Trees, civ: string, unitId: number, age: StrategyAge): boolean {
  const u = core.unitById[unitId];
  if (!u || !u.civs.includes(civ)) return false;
  const blocks = Object.hasOwn(trees.t, civ) ? trees.t[civ] : undefined;
  if (!Array.isArray(blocks)) return false;
  let earliest = Infinity;
  for (const block of blocks) {
    for (const cell of block[3]) {
      if (cell[2] === 'u' && cell[3] === unitId && cell[4] === 1) {
        const rowAge = Math.floor(cell[0] / 2) + 1;
        if (rowAge < earliest) earliest = rowAge;
      }
    }
  }
  return earliest !== Infinity && Math.max(u.age, earliest) <= age;
}

function buildingUsableInAgeLight(core: Core, trees: Trees, civ: string, buildingId: number, age: StrategyAge): boolean {
  const b = core.buildingById[buildingId];
  if (!b || !b.civs.includes(civ)) return false;
  const blocks = Object.hasOwn(trees.t, civ) ? trees.t[civ] : undefined;
  const block = Array.isArray(blocks) ? blocks.find((entry) => entry[0] === buildingId) : undefined;
  const reqAge = block ? Math.floor(block[1] / 2) + 1 : b.age;
  return reqAge <= age;
}

export function resolveColdTopicDefaultExtra(
  map: StrategyMapId,
  topic: StrategyTopicSlug,
  civ: string,
  age: StrategyAge,
  core: Core | null,
  trees: Trees | null,
): { readonly extra: Readonly<Record<string, string | undefined>>; readonly note: string } {
  if (!core || !trees) return { extra: {}, note: '' };
  if (map === 'arabia' && topic === 'hill-control') {
    if (!unitUsableInAgeLight(core, trees, civ, 24, age)) {
      const candidates = age === 2 ? [4, 7, 448, 93, 75] : [4, 6, 39, 38];
      const hit = candidates.find((id) => unitUsableInAgeLight(core, trees, civ, id, age));
      if (hit !== undefined) return { extra: { u: String(hit) }, note: '' };
    }
  }
  if (map === 'black-forest' && topic === 'chokepoint') {
    if (!buildingUsableInAgeLight(core, trees, civ, 117, age)) {
      return { extra: { wall: 'palisade' }, note: '本文明不能修建石墙，已选木栅栏。' };
    }
  }
  return { extra: {}, note: '' };
}

export function resolveTopicSwitchPayload(opts: {
  readonly map: StrategyMapId;
  readonly nextTopic: StrategyTopicSlug;
  readonly size: MapMatchSize;
  readonly age: StrategyAge;
  readonly explicitCiv: string | null;
  readonly nextContent: StrategyTopicContent | undefined;
  readonly targetAdapter: StrategyTopicAdapter<unknown> | null;
  readonly saved: SavedTopicEntry | undefined;
  readonly deps: StrategyTopicDataDeps | null;
  readonly core: Core | null;
  readonly trees: Trees | null;
  readonly model: MapPhysicalModel | null;
}): {
  readonly keepCiv: string | undefined;
  readonly keepAge: StrategyAge;
  readonly restoreExtra: Readonly<Record<string, string | undefined>>;
  readonly topicNote: string;
} {
  const targetDefaultCiv = opts.targetAdapter?.defaultCiv ?? opts.nextContent?.defaultCiv ?? 'Spanish';
  const keepCiv = opts.explicitCiv ?? undefined;
  const supportedAges = opts.targetAdapter?.supportedAges ?? opts.nextContent?.supportedAges;
  const defaultAge = opts.targetAdapter?.defaultAge ?? opts.nextContent?.defaultAge ?? 3;
  const keepAge: StrategyAge = supportedAges && supportedAges.includes(opts.age) ? opts.age : defaultAge;
  const targetCiv = keepCiv ?? targetDefaultCiv;
  let restoreExtra: Readonly<Record<string, string | undefined>>;
  let topicNote = '';
  if (opts.saved && opts.saved.size === opts.size) {
    const targetShared: StrategyTopicSharedContext = {
      map: opts.map, topic: opts.nextTopic, size: opts.size,
      civ: targetCiv, age: keepAge, civExplicit: keepCiv !== undefined,
    };
    const sharedChanged = opts.saved.civ !== targetShared.civ || opts.saved.age !== targetShared.age;
    if (sharedChanged && opts.targetAdapter && opts.deps && opts.core && opts.trees) {
      const oldShared: StrategyTopicSharedContext = { ...targetShared, civ: opts.saved.civ, age: opts.saved.age };
      const spOld = new URLSearchParams();
      for (const [k, v] of Object.entries(opts.saved.extra)) if (v !== undefined) spOld.set(k, v);
      setStrategyAdapterRuntimeCtx({ core: opts.core, trees: opts.trees, prevShared: oldShared });
      const parsedOld = opts.targetAdapter.parseQuery(spOld, opts.size, opts.model, oldShared);
      const cleaned = opts.targetAdapter.onCivOrAgeChange(parsedOld.state, targetShared, opts.deps);
      restoreExtra = opts.targetAdapter.encodeQuery(cleaned.state, opts.size, opts.model, targetShared);
      if (cleaned.removedLabels.length) topicNote = `已同步清理不适用条件：${cleaned.removedLabels.join('、')}。`;
    } else if (!sharedChanged) {
      restoreExtra = opts.saved.extra;
    } else {
      const cold = resolveColdTopicDefaultExtra(opts.map, opts.nextTopic, targetCiv, keepAge, opts.core, opts.trees);
      restoreExtra = cold.extra;
      topicNote = cold.note;
    }
  } else {
    const cold = resolveColdTopicDefaultExtra(opts.map, opts.nextTopic, targetCiv, keepAge, opts.core, opts.trees);
    restoreExtra = cold.extra;
    topicNote = cold.note;
  }
  return { keepCiv, keepAge, restoreExtra, topicNote };
}

export const EMPTY_PHYSICAL_CARDS: readonly [
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
  StrategyPhysicalCardItem,
] = [
  { id: 'pending-1', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-2', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-3', label: '加载中', valueText: '—', rangeOrCountText: '' },
  { id: 'pending-4', label: '加载中', valueText: '—', rangeOrCountText: '' },
];

export const PENDING_RENDER_MODEL: StrategyTopicRenderModel = {
  physicalCards: EMPTY_PHYSICAL_CARDS,
  sampleMetaLine: '正在加载战略专题…',
  sampleLimitsLines: [],
  matrixRows56: [],
  methodologyNotes: [],
  toolLinks: [],
  firstErrorFieldId: null,
  statusAnnouncement: '',
  copyDisabled: true,
};

const FORMATIONS_ADAPTER_KEYS: ReadonlySet<string> = new Set([
  'arena:relics',
  'arena:fast-imperial',
  'arena:flank-anti-ram',
  'arabia:hill-control',
  'black-forest:chokepoint',
  'black-forest:tree-cut',
]);

export function topicNeedsFormations(adapterKey: string): boolean {
  return FORMATIONS_ADAPTER_KEYS.has(adapterKey);
}

export function formatStrategySourceSummaryLine(model: MapPhysicalModel | null): string {
  if (!model) return '数值源自固定游戏数据 DE Update 188329 与对应地图物理切片。';
  const cal = resolveMapCalibrationSummary(model);
  if (cal.evidenceIntegrity === 'unranked_standard_2p') {
    return `数值源自固定游戏数据 DE Update 188329 与官方非排位标准 2 人局录像物理切片（${formatRevealBreakdownZh(cal).replace(/\u3000/g, ' / ')}）。`;
  }
  if (cal.evidenceIntegrity === 'ranked') return '数值源自固定游戏数据 DE Update 188329 与官方排位录像物理切片。';
  return '数值源自固定游戏数据 DE Update 188329 与对应地图物理切片（录像来源待核实）。';
}

export function mergeStrategyInvalidFields(opts: {
  readonly hasOppParam: boolean;
  readonly topicTitle: string;
  readonly baseInvalid: readonly StrategyInvalidField[];
  readonly ageInvalid: boolean;
  readonly supportedAges: readonly StrategyAge[];
  readonly parsedInvalid?: readonly StrategyInvalidField[];
  readonly draftBucket?: Readonly<Record<string, StrategyInvalidField>>;
}): readonly StrategyInvalidField[] {
  const list: StrategyInvalidField[] = [];
  if (opts.hasOppParam) {
    list.push({ param: 'opp', label: '对手文明', reason: `${opts.topicTitle}为单方战略，不支持对手文明参数。` });
  }
  for (const f of opts.baseInvalid) {
    if (opts.hasOppParam && f.param === 'opp') continue;
    list.push(f);
  }
  if (opts.ageInvalid && !list.some((f) => f.param === 'age')) {
    const ageLabel = (a: StrategyAge) => (a === 1 ? '黑暗时代' : a === 2 ? '封建时代' : a === 3 ? '城堡时代' : '帝王时代');
    list.push({ param: 'age', fieldId: 'strategy-age', label: '时代', reason: `当前专题仅支持${opts.supportedAges.map(ageLabel).join('、')}。` });
  }
  if (opts.parsedInvalid?.length) list.push(...opts.parsedInvalid);
  if (opts.draftBucket) {
    for (const f of Object.values(opts.draftBucket)) list.push(f);
  }
  return list;
}

export function resolveStrategyFailureBanner(opts: {
  readonly adapterError: boolean;
  readonly modelError: boolean;
  readonly mapShortTitle: string;
  readonly needsRelic: boolean;
  readonly relicError: boolean;
  readonly needsFormations: boolean;
  readonly formationsError: boolean;
}): (Pick<StrategyLoadFailureBanner, 'scope' | 'message'> & { readonly kind: 'adapter' | 'model' | 'relic' | 'formations'; readonly hasReset: boolean }) | null {
  if (opts.adapterError) {
    return { kind: 'adapter', scope: 'model', message: '当前战略专题模块加载失败。已保留当前条件，请重试。', hasReset: true };
  }
  if (opts.modelError) {
    return { kind: 'model', scope: 'model', message: `${opts.mapShortTitle}的地图数据加载失败。已保留当前条件，请重试。`, hasReset: true };
  }
  if (opts.needsRelic && opts.relicError) {
    return { kind: 'relic', scope: 'relic', message: '圣物数据暂时无法读取。', hasReset: false };
  }
  if (opts.needsFormations && opts.formationsError) {
    return { kind: 'formations', scope: 'model', message: '阵容路线加载失败，链接已降级为文明与时代入口。可重试加载具体路线。', hasReset: false };
  }
  return null;
}

export interface StrategyMapOptionMeta {
  readonly mapId: StrategyMapId;
  readonly title: string;
  readonly topicCount: number;
}

export interface StrategyTopicOptionMeta {
  readonly slug: StrategyTopicSlug;
  readonly shortTitle: string;
  readonly title?: string;
  readonly question?: string;
}

export function buildStrategyTopOptions(activeMap: StrategyMapId): {
  readonly mapOptions: readonly StrategyMapOptionMeta[];
  readonly topicOptions: readonly StrategyTopicOptionMeta[];
} {
  const mapOptions = STRATEGY_MAP_REGISTRY.map((r) => {
    const content = MAP_STRATEGIES.maps.find((m) => m.mapId === r.mapId);
    return { mapId: r.mapId, title: r.title, topicCount: content?.topics.length ?? r.topics.length };
  });
  const activeContent = MAP_STRATEGIES.maps.find((m) => m.mapId === activeMap) ?? MAP_STRATEGIES.maps[0]!;
  const topicOptions = activeContent.topics.map((t) => ({
    slug: t.slug,
    shortTitle: t.shortTitle,
    title: t.title,
    question: t.question,
  }));
  return { mapOptions, topicOptions };
}

const AGE_ZH: Readonly<Record<StrategyAge, string>> = {
  1: '黑暗',
  2: '封建',
  3: '城堡',
  4: '帝王',
};

export function deriveFallbackConditionSummary(shared: StrategyTopicSharedContext): string {
  const civZh = civByEn(shared.civ)?.zh ?? shared.civ;
  return `${civZh} · ${AGE_ZH[shared.age]} · ${shared.size}`;
}

export function resolveFocusableControl(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null;
  const tag = el.tagName.toLowerCase();
  if (tag === 'button' || tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'a') {
    return el;
  }
  const inner = el.querySelector<HTMLElement>(
    'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]',
  );
  return inner ?? el;
}

export function focusStrategyErrorField(
  invalidFields: readonly StrategyInvalidField[],
  firstErrorFieldId: string | null,
  scrollBehavior: ScrollBehavior,
): { readonly targetId: string | null; readonly deferredTopId: string | null } {
  const topParam = invalidFields.find((f) => f.param === 'map' || f.param === 'topic' || f.param === 'size');
  const candidateIds = [
    ...(topParam ? [`st-${topParam.param}`] : []),
    firstErrorFieldId,
    ...invalidFields.map((f) => f.fieldId),
  ].filter((x): x is string => Boolean(x));

  for (const id of candidateIds) {
    const rawEl = document.getElementById(id);
    if (rawEl) {
      const target = resolveFocusableControl(rawEl);
      target?.scrollIntoView({ behavior: scrollBehavior, block: 'center' });
      target?.focus({ preventScroll: true });
      return { targetId: id, deferredTopId: null };
    }
  }
  if (topParam) {
    return { targetId: null, deferredTopId: `st-${topParam.param}` };
  }
  const resetBtn = document.getElementById('st-banner-reset');
  resetBtn?.scrollIntoView({ behavior: scrollBehavior, block: 'center' });
  resetBtn?.focus({ preventScroll: true });
  return { targetId: 'st-banner-reset', deferredTopId: null };
}
