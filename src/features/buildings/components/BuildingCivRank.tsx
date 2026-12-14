import { useEffect, useMemo, useRef, useState } from 'react';
import { civByEn, type Core } from '../../../data';
import { buildingAge } from '../../../domain/availabilityAge';
import {
  buildBuildingCivRank,
  buildBuildingCivRankBase,
  projectBuildingCivRank,
  BUILDING_RANK_COL_META_BY_KEY,
  buildingRankAgeBounds,
  buildingRankCategory,
  filterBuildingCivRankRows,
  sortBuildingCivRankRows,
  type BuildingCivRankContext,
  type BuildingCivRankRow,
  type BuildingGarrisonArrowEntry,
  type BuildingGarrisonArrowsState,
  type BuildingRankBase,
  type BuildingRankMetricCol,
  type BuildingRankSortCol,
  type SortDir,
} from '../../../domain/buildingCivRank';
import { BUILDING_PEAK_AXIS_META, type BuildingPeakAxisKey } from '../../../domain/buildingPeakScale';
import { TOWN_CENTER_ID, townCenterBuildTimes } from '../../../domain/buildTimeFacts';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building, Trees } from '../../../domain/types';
import { useNarrowTable } from '../../../shared/hooks/useNarrowTable';
import { CivRankChampionsBar, CivRankMobileSort, CivRankMoreButton, CivRankToolbar } from '../../../shared/ui/CivRankPrimitives';
import { Icon } from '../../../shared/ui/Icon';
import { Loading } from '../../../shared/ui/widgets';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { BuildingCivRankTable } from './BuildingCivRankTable';
import '../../../shared/styles/civ-rank.css';

const COLLAPSE_LIMIT = 12;
const FORTIFIED_CHURCH_ID = 1806;
const FISH_TRAP_ID = 199;

type GarrisonGeneralMod = typeof import('../../../domain/garrisonGeneral');
let garrisonModPromise: Promise<GarrisonGeneralMod> | null = null;
let garrisonModCache: GarrisonGeneralMod | null = null;

function loadGarrisonGeneralModule(): Promise<GarrisonGeneralMod> {
  if (garrisonModCache) return Promise.resolve(garrisonModCache);
  garrisonModPromise ??= import('../../../domain/garrisonGeneral').then(
    (mod) => (garrisonModCache = mod),
    (err: unknown) => {
      garrisonModPromise = null;
      throw err;
    },
  );
  return garrisonModPromise;
}

function computeGarrisonArrowsByCiv(
  mod: GarrisonGeneralMod,
  ctx: BuildingCivRankContext,
  building: Building,
  age: number,
): Record<string, BuildingGarrisonArrowEntry> {
  const out: Record<string, BuildingGarrisonArrowEntry> = {};
  for (const civ of new Set(building.civs)) {
    if (buildingAge(building, civ, ctx.trees) > age) continue;
    const allTechs = mod.getGarrisonTechs(ctx, building, { civ, age, techs: [], rows: [] }).map((t) => t.id);
    const baseFree = new Set(mod.getFreeGarrisonTechs(ctx, building, { civ, age, techs: [], rows: [] }));
    const firstManual = allTechs.filter((id) => !baseFree.has(id));
    const nextFree = new Set(mod.getFreeGarrisonTechs(ctx, building, { civ, age, techs: firstManual, rows: [] }));
    const manualTechs = firstManual.filter((id) => !nextFree.has(id)).sort((a, b) => a - b);
    const res = mod.calculateGeneralGarrison(ctx, building, { civ, age, techs: manualTechs, rows: [] });
    if (res.errors.length === 0) out[civ] = { baseProjectiles: res.baseProjectiles, maxProjectiles: res.maxProjectiles, garrisonTechIds: manualTechs };
  }
  return out;
}

export interface BuildingCivRankStability {
  trees: 'pending' | 'ready' | 'error';
  garrison: 'pending' | 'ready' | 'error' | 'deferred' | 'not-required';
}

export interface BuildingRankVerifyRequest {
  readonly seq: number;
  readonly mode: 'peak' | 'cost';
  readonly age: number;
  readonly axis?: BuildingPeakAxisKey;
  readonly targetCivs: readonly string[];
  readonly currentCiv: string | null;
  readonly returnLabel: string;
}

export interface SharedTreesResource {
  readonly data: Trees | null;
  readonly pending: boolean;
  readonly error: boolean;
  readonly retry: () => void;
}

const AXIS_TO_SORT_COL: Partial<Record<BuildingPeakAxisKey, BuildingRankMetricCol>> = {
  hp: 'hp',
  ma: 'ma',
  pa: 'pa',
  atk: 'atk',
  rng: 'rng',
  gar: 'gar',
};

export function BuildingCivRank({
  building,
  core,
  sharedTrees,
  sharedImperialBase,
  verifyRequest,
  onReturnFromVerify,
  onStabilityChange,
}: {
  building: Building;
  core: Core;
  sharedTrees?: SharedTreesResource;
  sharedImperialBase?: BuildingRankBase | null;
  verifyRequest?: BuildingRankVerifyRequest | null;
  onReturnFromVerify?: () => void;
  onStabilityChange?: (buildingId: number, stability: BuildingCivRankStability) => void;
}) {
  const narrow = useNarrowTable();
  const fallbackTrees = useCoreTrees(!sharedTrees);
  const treesRes = sharedTrees ?? fallbackTrees.trees;
  const trees = treesRes.data;
  const needsGarrison = buildingRankCategory(building) === 'A';

  const sectionRef = useRef<HTMLElement | null>(null);
  const verifyHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const [inView, setInView] = useState(
    () => !needsGarrison || garrisonModCache !== null || typeof window === 'undefined' || typeof IntersectionObserver !== 'function',
  );
  const [garrisonMod, setGarrisonMod] = useState<GarrisonGeneralMod | null>(() => (needsGarrison ? garrisonModCache : null));
  const [garrisonAttempt, setGarrisonAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);

  const [age, setAge] = useState<number>(4);
  const [query, setQuery] = useState('');
  const [sortCol, setSortCol] = useState<BuildingRankSortCol>('hp');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [showAll, setShowAll] = useState(false);

  const [activeVerify, setActiveVerify] = useState<{
    seq: number;
    mode: 'peak' | 'cost';
    axis?: BuildingPeakAxisKey;
    highlightCivs: readonly string[];
    focusCiv: string | null;
    returnLabel: string;
    prev: { age: number; query: string; sortCol: BuildingRankSortCol; sortDir: SortDir; showAll: boolean };
  } | null>(null);

  const [handledVerifySeq, setHandledVerifySeq] = useState(0);
  if (verifyRequest && verifyRequest.seq !== handledVerifySeq) {
    setHandledVerifySeq(verifyRequest.seq);
    const prev = activeVerify?.prev ?? { age, query, sortCol, sortDir, showAll };
    const focusCiv =
      verifyRequest.currentCiv && verifyRequest.targetCivs.includes(verifyRequest.currentCiv)
        ? verifyRequest.currentCiv
        : (verifyRequest.targetCivs[0] ?? verifyRequest.currentCiv ?? null);
    setAge(verifyRequest.age);
    setQuery('');
    setShowAll(true);
    if (verifyRequest.mode === 'cost') {
      setSortCol('totalCost');
      setSortDir('asc');
    } else if (verifyRequest.axis && AXIS_TO_SORT_COL[verifyRequest.axis]) {
      const col = AXIS_TO_SORT_COL[verifyRequest.axis]!;
      setSortCol(col);
      setSortDir(BUILDING_RANK_COL_META_BY_KEY[col].bestDir);
    }
    setActiveVerify({
      seq: verifyRequest.seq,
      mode: verifyRequest.mode,
      axis: verifyRequest.axis,
      highlightCivs: verifyRequest.targetCivs,
      focusCiv,
      returnLabel: verifyRequest.returnLabel,
      prev,
    });
  }

  useEffect(() => {
    if (!activeVerify || typeof window === 'undefined') return;
    const frame = window.requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ block: 'start' });
      verifyHeadingRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeVerify]);

  useEffect(() => {
    if (!needsGarrison || inView || typeof IntersectionObserver !== 'function' || !sectionRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, [needsGarrison, inView, building.id]);

  useEffect(() => {
    if (!needsGarrison || !inView || !trees || garrisonMod) return;
    let active = true;
    void loadGarrisonGeneralModule().then(
      (mod) => active && setGarrisonMod(mod),
      (err: unknown) =>
        active &&
        handleDynamicImportError(err, () => active && setFailedAttempt(garrisonAttempt), {
          manual: garrisonAttempt > 0,
          shouldProceed: () => active,
        }),
    );
    return () => {
      active = false;
    };
  }, [needsGarrison, inView, trees, garrisonMod, garrisonAttempt, building.id]);

  const ctx = useMemo<BuildingCivRankContext | null>(() => (trees ? { core, trees } : null), [core, trees]);
  const bounds = useMemo(() => (trees ? buildingRankAgeBounds(building, trees) : null), [building, trees]);
  const clampedAge = bounds ? Math.max(bounds.minAge, Math.min(4, age)) : 4;
  const resolvedGarrisonMod = garrisonMod ?? (needsGarrison ? garrisonModCache : null);
  const garrisonState: 'idle' | 'loading' | 'ready' | 'error' = !needsGarrison
    ? 'idle'
    : resolvedGarrisonMod
      ? 'ready'
      : failedAttempt === garrisonAttempt
        ? 'error'
        : inView && trees
          ? 'loading'
          : 'idle';

  const stability = useMemo<BuildingCivRankStability>(
    () => ({
      trees: trees ? 'ready' : treesRes.error && !treesRes.pending ? 'error' : 'pending',
      garrison: !needsGarrison
        ? 'not-required'
        : resolvedGarrisonMod
          ? 'ready'
          : failedAttempt === garrisonAttempt
            ? 'error'
            : inView && trees
              ? 'pending'
              : 'deferred',
    }),
    [trees, treesRes.error, treesRes.pending, needsGarrison, resolvedGarrisonMod, failedAttempt, garrisonAttempt, inView],
  );

  useEffect(() => {
    onStabilityChange?.(building.id, stability);
  }, [building.id, onStabilityChange, stability]);

  const garrisonArrows = useMemo<BuildingGarrisonArrowsState>(
    () =>
      !needsGarrison
        ? { status: 'idle' }
        : garrisonState === 'ready' && resolvedGarrisonMod && ctx
          ? { status: 'ready', byCiv: computeGarrisonArrowsByCiv(resolvedGarrisonMod, ctx, building, clampedAge) }
          : { status: garrisonState },
    [needsGarrison, garrisonState, resolvedGarrisonMod, ctx, building, clampedAge],
  );

  const base = useMemo(() => {
    if (!ctx) return null;
    if (clampedAge === 4 && sharedImperialBase && sharedImperialBase.buildingId === building.id) return sharedImperialBase;
    return buildBuildingCivRankBase(ctx, building, clampedAge, {});
  }, [ctx, building, clampedAge, sharedImperialBase]);

  const data = useMemo(() => (base ? projectBuildingCivRank(base, garrisonArrows) : null), [base, garrisonArrows]);

  const effectiveSortCol: BuildingRankSortCol = !data || sortCol === 'civ' || data.sortableCols.includes(sortCol) ? sortCol : data.defaultSortCol;
  const effectiveSortDir: SortDir = effectiveSortCol === sortCol ? sortDir : BUILDING_RANK_COL_META_BY_KEY[effectiveSortCol as BuildingRankMetricCol].bestDir;
  const sortedRows = useMemo(
    () => (data ? sortBuildingCivRankRows(data.rows, effectiveSortCol, effectiveSortDir) : []),
    [data, effectiveSortCol, effectiveSortDir],
  );
  const filtered = useMemo(
    () => (data ? filterBuildingCivRankRows(sortedRows, query, building, data.age) : { rows: [] as BuildingCivRankRow[], emptyMessage: null }),
    [data, sortedRows, query, building],
  );

  const { visibleRows, hiddenCount, collapsibleCount } = useMemo(() => {
    const list = filtered.rows;
    if (query.trim() || list.length <= COLLAPSE_LIMIT) return { visibleRows: list, hiddenCount: 0, collapsibleCount: 0 };
    const collapsible = list.length - COLLAPSE_LIMIT;
    return showAll
      ? { visibleRows: list, hiddenCount: 0, collapsibleCount: collapsible }
      : { visibleRows: list.slice(0, COLLAPSE_LIMIT), hiddenCount: collapsible, collapsibleCount: collapsible };
  }, [filtered.rows, query, showAll]);

  const handleAgeChange = (nextAge: number) => {
    if (nextAge === clampedAge) return;
    setAge(nextAge);
    setActiveVerify(null);
    if (ctx && sortCol !== 'civ') {
      const nextArrows: BuildingGarrisonArrowsState =
        needsGarrison && garrisonState === 'ready' && resolvedGarrisonMod
          ? { status: 'ready', byCiv: computeGarrisonArrowsByCiv(resolvedGarrisonMod, ctx, building, nextAge) }
          : { status: garrisonState };
      const nextData = buildBuildingCivRank(ctx, building, nextAge, nextArrows);
      if (!nextData.sortableCols.includes(sortCol)) {
        setSortCol(nextData.defaultSortCol);
        setSortDir(BUILDING_RANK_COL_META_BY_KEY[nextData.defaultSortCol].bestDir);
      }
    }
  };

  const handleSort = (col: BuildingRankSortCol) => {
    setSortCol(col);
    setSortDir(effectiveSortCol === col ? (effectiveSortDir === 'desc' ? 'asc' : 'desc') : col === 'civ' ? 'asc' : BUILDING_RANK_COL_META_BY_KEY[col].bestDir);
  };

  const handleReturn = () => {
    if (activeVerify) {
      setAge(activeVerify.prev.age);
      setQuery(activeVerify.prev.query);
      setSortCol(activeVerify.prev.sortCol);
      setSortDir(activeVerify.prev.sortDir);
      setShowAll(activeVerify.prev.showAll);
      setActiveVerify(null);
    }
    onReturnFromVerify?.();
  };

  const ageLabel = AGE_ZH[data?.age ?? clampedAge] ?? `${clampedAge}时代`;
  const tcBuildTimes = building.id === TOWN_CENTER_ID ? townCenterBuildTimes() : null;
  const churchSample = building.id === FORTIFIED_CHURCH_ID && data?.garrisonStatus === 'ready' ? data.rows[0] : null;
  const compactAges = narrow && (bounds?.availableAges.length ?? 0) > 3;
  const isSingleCivInAge = !!data && data.rows.length <= 1;

  return (
    <section ref={sectionRef} className="bd-section ucr ds-card" id="building-civ-rank" aria-label="各文明满科技对照">
      <div className="ucr-head">
        <h2>各文明满科技对照</h2>
        <p className="ucr-sub ds-muted-sm">按本表时代计算各文明满科技，含本方常驻团队效果。更改表格不会改变上方画像。只列客观数值，不给综合分。</p>
        {building.id === 50 && (
          <>
            <p className="ucr-sub ds-muted-sm" data-t="bcr-food-copy">
              满科技按所选时代和各文明的科技树计算，含本方常驻团队加成。
            </p>
            <p className="ucr-sub ds-muted-sm" data-t="bcr-food-metric">
              单块新田可采食物（模型值） · 从建田到耗尽，每块田的食物量。
            </p>
          </>
        )}
      </div>

      {activeVerify && (
        <div className="bd-verify-banner" data-t="rank-verify-banner">
          <div className="bd-verify-banner-text">
            <h3 ref={verifyHeadingRef} tabIndex={-1}>
              {activeVerify.mode === 'cost'
                ? `核对${ageLabel}满科技造价（表内为当代满科技，区别于上方自选价）`
                : `核对帝王峰值 · ${activeVerify.axis ? BUILDING_PEAK_AXIS_META[activeVerify.axis].label : '全部属性'}`}
            </h3>
            {activeVerify.focusCiv && (
              <p className="bd-kicker">已定位至 {civByEn(activeVerify.focusCiv)?.zh ?? activeVerify.focusCiv}，并展开视野与分资源造价明细。</p>
            )}
          </div>
          <button type="button" className="bd-btn" data-t="rank-verify-return" onClick={handleReturn}>
            <Icon name="arrow-left" />
            <span>{activeVerify.returnLabel}</span>
          </button>
        </div>
      )}

      {!data || !ctx || !bounds ? (
        treesRes.error ? (
          <div className="ucr-empty ds-subcard ds-row" role="alert">
            <p>科技树资料暂时未能读取，请重试。</p>
            <button type="button" className="bd-btn bcr-retry" onClick={treesRes.retry}>
              <Icon name="rotate-ccw" />
              <span>重试</span>
            </button>
          </div>
        ) : (
          <Loading />
        )
      ) : (
        <>
          <CivRankToolbar
            availableAges={bounds.availableAges}
            age={data.age}
            ageLabel={ageLabel}
            compactAges={compactAges}
            showSearch={data.totalCivCount > COLLAPSE_LIMIT}
            searchId="bcr-search"
            query={query}
            onQueryChange={setQuery}
            onAgeChange={handleAgeChange}
            countNode={
              <>
                {ageLabel}可建造 <span className="num nw">{data.rows.length}</span> / <span className="num nw">{data.totalCivCount}</span> 个文明
              </>
            }
          />

          {!isSingleCivInAge && (
            <CivRankChampionsBar
              champions={data.champions}
              matchedCount={data.rows.length}
              sortCol={effectiveSortCol}
              sortDir={effectiveSortDir}
              onSelect={(col, dir) => {
                setSortCol(col);
                setSortDir(dir);
              }}
            />
          )}

          {data.commonTags.length > 0 && <p className="ucr-common ds-text2-xs">全部文明都有：{data.commonTags.join('、')}</p>}

          {data.category === 'A' && data.garrisonStatus === 'loading' && (
            <p className="bcr-status ds-row-wrap ds-muted-xs" role="status" data-t="bcr-garrison-loading">
              <Icon name="clock" />
              <span>正在读取驻军资料，空驻箭和满驻箭稍后显示；其他列已可排序。</span>
            </p>
          )}
          {data.category === 'A' && data.garrisonStatus === 'error' && (
            <div className="bcr-status ds-row-wrap ds-muted-xs" role="status" data-t="bcr-garrison-error">
              <span>驻军资料没有读取成功，空驻箭和满驻箭暂显示「—」。</span>
              <button type="button" className="bd-btn bcr-retry" onClick={() => setGarrisonAttempt((n) => n + 1)}>
                <Icon name="rotate-ccw" />
                <span>重试</span>
              </button>
            </div>
          )}

          {narrow && (
            <CivRankMobileSort
              selectId="bcr-sort-select"
              cols={data.sortableCols.map((c) => BUILDING_RANK_COL_META_BY_KEY[c])}
              sortCol={effectiveSortCol}
              sortDir={effectiveSortDir}
              onSelectCol={(next) => {
                setSortCol(next);
                setSortDir(next === 'civ' ? 'asc' : BUILDING_RANK_COL_META_BY_KEY[next].bestDir);
              }}
              onToggleDir={() => {
                setSortCol(effectiveSortCol);
                setSortDir(effectiveSortDir === 'desc' ? 'asc' : 'desc');
              }}
            />
          )}

          {filtered.emptyMessage ? (
            <div className="ucr-empty ds-subcard ds-row" data-t="bcr-empty">
              <p>{filtered.emptyMessage}</p>
              <button type="button" className="bd-btn" onClick={() => setQuery('')}>
                清除搜索
              </button>
            </div>
          ) : (
            <>
              <BuildingCivRankTable
                ctx={ctx}
                data={data}
                rows={visibleRows}
                narrow={narrow}
                sortCol={effectiveSortCol}
                sortDir={effectiveSortDir}
                suppressBest={isSingleCivInAge}
                highlightCivs={activeVerify?.highlightCivs}
                focusInspectCiv={activeVerify?.focusCiv ?? null}
                focusInspectSeq={activeVerify?.seq ?? 0}
                onSort={handleSort}
              />
              {!query.trim() && collapsibleCount > 0 && <CivRankMoreButton btnClassName="bd-btn" hiddenCount={hiddenCount} onToggle={setShowAll} />}
            </>
          )}

          <ul className="ucr-notes ds-muted-xs">
            {data.category === 'A' && (
              <li>
                空驻箭：没有驻军时每次射出的箭数；满驻箭：建筑数据规定的驻军箭矢上限（与「驻军预览」的「箭矢上限」同源；单文明具体驻军能否打满上限可在「驻军预览」核对）。
              </li>
            )}
            {building.id === FORTIFIED_CHURCH_ID && churchSample && churchSample.baseProj !== null && churchSample.maxProj !== null && (
              <li>
                强化教堂空驻军不开火（基础 <span className="num nw">{churchSample.baseProj} 支</span>），村民与圣物均可提供额外箭矢：每名村民或每件圣物各{' '}
                <span className="num nw">+1 支</span>，合计最多 <span className="num nw">{churchSample.maxProj} 支</span>。
              </li>
            )}
            {tcBuildTimes && tcBuildTimes.construction !== null && tcBuildTimes.construction !== building.bt && (
              <li>
                城镇中心按游戏里实际建造的 <span className="num nw">{tcBuildTimes.construction} 秒</span>计算，和上方「面板工期」的{' '}
                <span className="num nw">{building.bt} 秒</span>不是同一个口径。
              </li>
            )}
            {building.id === FISH_TRAP_ID && !data.hasValidConstruction ? (
              <li>养鱼场由渔船建造，「多人施工」只算村民，工期显示「—」，也不提供多人施工入口。</li>
            ) : (
              <li>
                工期 = <span className="num nw">1 名</span>
                村民的施工时间，计入本时代可研究的脚踏起重机等施工科技，与「多人施工」同一口径，和上方「面板工期」不是同一口径。
              </li>
            )}
            {data.rows.length < data.totalCivCount && (
              <li>
                其余 <span className="num nw">{data.totalCivCount - data.rows.length}</span> 个文明要到{AGE_ZH[data.standardAge]}才能建造{building.zh}。
              </li>
            )}
            {data.moveSpeedTechNames.length > 0 && (
              <li>
                {building.zh}受{data.moveSpeedTechNames.join('、')}移速影响，本表未列移速，可在建筑科技模拟器查看。
              </li>
            )}
            {data.hasEstimatedCost && <li>「估算」：含尚未完全解码的造价科技，总价按已解码部分计算。</li>}
            <li>「缺」：本时代其他文明能研究、这个文明研究不了的通用科技。</li>
            <li>各文明数值已自动计入本方常驻团队加成。</li>
          </ul>
        </>
      )}
    </section>
  );
}
