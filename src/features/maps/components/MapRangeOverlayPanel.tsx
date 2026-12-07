/**
 * 射程覆盖隔墙检视面板（Issue 1867 / Issue 1952）。
 * 支持 4 选 1 叠加建筑、2 选 1 锚点、动态过滤射程科技开关与四态覆盖判定；
 * 团战模式支持 wide 双栏与动态对位参照轴说明，严格从 model.backGoldReference 动态读取，零 1v1 数值硬编码兜底。
 */
import type { Core } from '../../../data';
import type { RangeCoverageStatus } from '../../../domain/mapAnalysis';
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import type { Trees } from '../../../domain/types';
import { BuildingIcon, TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { defaultOverlayFor } from '../mapAnalysisParams';
import type { MapAnalysisState, MapOverlayBuilding, MapOverlayPosition, MapRangeTargetRow, MapWorkbenchActions } from '../mapWorkbenchContract';
import { getEnemyMainGoldRangeBadge } from '../mapWorkbenchGoldpos';
import { formatNumber, formatSeedLabel, formatSignedTiles, isBuildingAvailableAt, type RangeTechOption } from '../mapWorkbenchViewModel';

export interface MapRangeReferenceAxis {
  readonly fromLabel: string;
  readonly toAxisLabel: string;
}

export interface MapRangeOverlayPanelProps {
  readonly model?: MapPhysicalModel;
  readonly core: Core;
  readonly trees: Trees;
  readonly state: MapAnalysisState;
  readonly activeOverlayRange: number | null;
  readonly legalRangeTechs: readonly RangeTechOption[];
  readonly rangeTargets: readonly MapRangeTargetRow[];
  readonly actions: MapWorkbenchActions;
  readonly onToggleTech: (techId: number) => void;
  readonly wide?: boolean;
  readonly referenceAxis?: MapRangeReferenceAxis | null;
}

const STATUS_BADGE: Readonly<Record<RangeCoverageStatus, { readonly text: string; readonly cls: string }>> = {
  covered: { text: '全档可覆盖', cls: 'map-wb-pill-good' },
  seedDependent: { text: '随图位波动', cls: 'map-wb-pill-warn' },
  outOfRange: { text: '射程不足', cls: 'map-wb-pill-bad' },
  unknown: { text: '数据待补，暂不判定', cls: 'map-wb-pill-neutral' },
  unavailable: { text: '当前不可用', cls: 'map-wb-pill-neutral' },
};

function buildingSubLabel(id: '82' | '79' | '1665', available: boolean, civ: string, age: number): string {
  if (id === '82') return available ? '基础 8 格' : age < 3 ? '城堡时代解锁' : '当前不可建';
  if (id === '79') return available ? '基础 8 格' : civ === 'Sicilians' ? '西西里不可建' : '当前不可建';
  return available ? '封建自动 8 格' : '仅西西里可用';
}

export function MapRangeOverlayPanel({
  model,
  core,
  trees,
  state,
  activeOverlayRange,
  legalRangeTechs,
  rangeTargets,
  actions,
  onToggleTech,
  wide = false,
  referenceAxis = null,
}: MapRangeOverlayPanelProps) {
  const seedLabel = formatSeedLabel(state.seed);
  const b82Avail = isBuildingAvailableAt(core, trees, 82, state.civ, state.age);
  const b79Avail = isBuildingAvailableAt(core, trees, 79, state.civ, state.age);
  const b1665Avail = isBuildingAvailableAt(core, trees, 1665, state.civ, state.age);

  const overlayOptions: readonly {
    readonly id: MapOverlayBuilding;
    readonly title: string;
    readonly sub: string;
    readonly disabled: boolean;
    readonly buildingId?: 82 | 79 | 1665;
  }[] = [
    { id: 'none', title: '关闭叠加', sub: '仅看空间拓扑', disabled: false },
    { id: '82', title: core.buildingById[82]?.zh ?? '城堡', sub: buildingSubLabel('82', b82Avail, state.civ, state.age), disabled: !b82Avail, buildingId: 82 },
    {
      id: '79',
      title: core.buildingById[79]?.zh ?? '瞭望箭塔',
      sub: buildingSubLabel('79', b79Avail, state.civ, state.age),
      disabled: !b79Avail,
      buildingId: 79,
    },
    {
      id: '1665',
      title: core.buildingById[1665]?.zh ?? '城楼',
      sub: buildingSubLabel('1665', b1665Avail, state.civ, state.age),
      disabled: !b1665Avail,
      buildingId: 1665,
    },
  ];

  const activeBuilding = state.overlay !== 'none' ? core.buildingById[Number(state.overlay)] : undefined;
  const appliedTechs = legalRangeTechs.filter((item) => state.rtech.includes(item.tech.id));
  const defaultBuildingId = defaultOverlayFor(state.civ, state.age);
  const defaultBuildingZh = core.buildingById[Number(defaultBuildingId)]?.zh ?? defaultBuildingId;
  const isTeamMode = wide || state.size !== '1v1';

  const renderEnemyMainGoldDetail = (row: MapRangeTargetRow) => {
    const res = row.result;
    const sample = model?.backGoldReference?.sample;
    const wallThick = model?.backGoldReference?.wallThicknessTiles ?? model?.topology.wallThicknessTiles ?? 1;
    const effRange = res.effectiveRange;

    if (state.goldpos === 'back') {
      if (!sample) {
        return (
          <>
            <div className="map-range-row-meta ds-row-wrap-between">
              <span className="map-range-dist ds-muted-xs">背金距墙的多局分布待校准，暂无录像样本，不给覆盖结论。</span>
              <span className="map-range-margin nw">不判定</span>
            </div>
            <p className="map-range-subnote ds-muted-xs">背金距墙的多局分布待校准，这里不给覆盖结论。</p>
          </>
        );
      }
      return (
        <>
          <div className="map-range-row-meta ds-row-wrap-between">
            <span className="map-range-dist ds-muted-xs">
              对局 <span className="num nw">{sample.matchId}</span> {sample.playerLabelZh}（<span className="num nw">1 局 1 家</span>）：距最近侧墙{' '}
              <span className="num nw">{sample.nearestSideWallTiles.toFixed(2)} 格</span>
              ，距朝敌前门墙段 <span className="num nw">{sample.enemyFacingGateWallTiles.toFixed(2)} 格</span>；隔{' '}
              <span className="num nw">{wallThick} 格</span>墙为{' '}
              <span className="num nw">
                {sample.nearestSideWallAcrossTiles.toFixed(2)} / {sample.enemyFacingGateWallAcrossTiles.toFixed(2)} 格
              </span>
              。
            </span>
            <span className="map-range-margin nw">不判定</span>
          </div>
          <p className="map-range-subnote ds-muted-xs">背金距墙的多局分布待校准，这里不给覆盖结论（最近侧墙与朝敌前门墙段距离差异显著，不可套用前金压金阈值）。</p>
        </>
      );
    }

    if (res.status === 'unknown' || res.status === 'unavailable' || !res.marginByDistanceTier || !res.effectiveShotDistance) {
      return (
        <div className="map-range-row-meta ds-row-wrap-between">
          <span className="map-range-reason ds-muted-xs">{res.reason ?? '当前条件下不可判定。'}</span>
          <span className="map-range-margin nw">暂不可用</span>
        </div>
      );
    }

    const shot = res.effectiveShotDistance;
    const currentMargin = res.marginByDistanceTier[state.seed];
    let marginSuffix = '';
    if (res.status === 'covered') marginSuffix = '（全档有余）';
    else if (res.status === 'seedDependent') {
      marginSuffix =
        currentMargin >= 0 ? `（偏远 ${formatSignedTiles(res.marginByDistanceTier.max)}）` : `（偏近 ${formatSignedTiles(res.marginByDistanceTier.min)}）`;
    }

    if (state.goldpos === 'unknown') {
      const unknownMarginTone = res.status === 'outOfRange' ? 'is-bad' : 'is-warn';
      return (
        <>
          <div className="map-range-row-meta ds-row-wrap-between">
            <span className="map-range-dist ds-muted-xs">
              若为前金 · 隔 <span className="num nw">{wallThick} 格</span>石墙净距 · {seedLabel}{' '}
              <span className="num nw">{formatNumber(shot[state.seed], 1)} 格</span>
              {' · 区间 '}
              <span className="num nw">
                {formatNumber(shot.min, 1)}–{formatNumber(shot.max, 1)} 格
              </span>
            </span>
            <span className={`map-range-margin ${unknownMarginTone}`}>
              当前 <span className="num nw">{formatSignedTiles(currentMargin)}</span>
              {marginSuffix && <span className="nw">{marginSuffix}</span>}
            </span>
          </div>
          <p className="map-range-subnote ds-muted-xs">
            {sample ? (
              <>
                若为背金 · 前金模型不适用。录像样本（对局 <span className="num nw">{sample.matchId}</span> {sample.playerLabelZh}）隔墙{' '}
                <span className="num nw">{sample.nearestSideWallAcrossTiles.toFixed(2)} 格</span>起，当前{' '}
                <span className="num nw">{effRange !== null ? `${formatNumber(effRange, 1)} 格` : '—'}</span>
                {effRange !== null && effRange >= sample.nearestSideWallAcrossTiles ? '须按实际位置核对。' : '够不到。'}
              </>
            ) : (
              '若为背金 · 前金模型不适用；背金距墙的多局分布待校准，暂无录像样本。'
            )}
          </p>
        </>
      );
    }

    const marginTone = res.status === 'covered' ? 'is-good' : res.status === 'seedDependent' ? 'is-warn' : 'is-bad';
    return (
      <>
        <div className="map-range-row-meta ds-row-wrap-between">
          <span className="map-range-dist ds-muted-xs">
            已侦察前金 · 隔 <span className="num nw">{wallThick} 格</span>石墙净距 · {seedLabel}{' '}
            <span className="num nw">{formatNumber(shot[state.seed], 1)} 格</span>
            {' · 区间 '}
            <span className="num nw">
              {formatNumber(shot.min, 1)}–{formatNumber(shot.max, 1)} 格
            </span>
          </span>
          <span className={`map-range-margin ${marginTone}`}>
            当前 <span className="num nw">{formatSignedTiles(currentMargin)}</span>
            {marginSuffix && <span className="nw">{marginSuffix}</span>}
          </span>
        </div>
        <p className="map-range-subnote ds-muted-xs">
          {isTeamMode
            ? `情景估算（基于脚本墙半径 ${model?.topology.scriptWallRadiusTiles.value ?? 20} 与主金请求 10–11 格，非多种子实测）；按贴主金前方最近石墙外缘、瞄准最近金矿格边缘判定。`
            : '按贴主金前方最近石墙外缘、瞄准最近金矿格边缘判定。'}
        </p>
      </>
    );
  };

  const renderRangeDetail = (row: MapRangeTargetRow) => {
    if (row.id === 'mainGold') return renderEnemyMainGoldDetail(row);
    const res = row.result;
    if (res.status === 'unknown') {
      return (
        <div className="map-range-row-meta ds-row-wrap-between">
          <span className="map-range-reason ds-muted-xs">{res.reason ?? '上游距离待采样，不回退 0 格。'}</span>
          <span className="map-range-margin nw">暂不判定</span>
        </div>
      );
    }
    if (res.status === 'unavailable' || !res.marginByDistanceTier || !res.effectiveShotDistance) {
      return (
        <div className="map-range-row-meta ds-row-wrap-between">
          <span className="map-range-reason ds-muted-xs">{res.reason ?? '当前条件下不可判定。'}</span>
          <span className="map-range-margin nw">暂不可用</span>
        </div>
      );
    }
    const shot = res.effectiveShotDistance;
    const currentMargin = res.marginByDistanceTier[state.seed];
    let marginSuffix = '';
    if (res.status === 'covered') {
      marginSuffix = '（全档有余）';
    } else if (res.status === 'seedDependent') {
      marginSuffix =
        currentMargin >= 0 ? `（偏远 ${formatSignedTiles(res.marginByDistanceTier.max)}）` : `（偏近 ${formatSignedTiles(res.marginByDistanceTier.min)}）`;
    }
    const marginTone = res.status === 'covered' ? 'is-good' : res.status === 'seedDependent' ? 'is-warn' : 'is-bad';
    return (
      <div className="map-range-row-meta ds-row-wrap-between">
        <span className="map-range-dist ds-muted-xs">
          {row.crossesWall ? '隔 1 格石墙净距' : '墙内净距（无隔墙）'} · {seedLabel} <span className="num nw">{formatNumber(shot[state.seed], 1)} 格</span>
          {' · 区间 '}
          <span className="num nw">
            {formatNumber(shot.min, 1)}–{formatNumber(shot.max, 1)} 格
          </span>
        </span>
        <span className={`map-range-margin ${marginTone}`}>
          当前 <span className="num nw">{formatSignedTiles(currentMargin)}</span>
          {marginSuffix && <span className="nw">{marginSuffix}</span>}
        </span>
      </div>
    );
  };

  const controlsBlock = (
    <>
      <div className="map-range-block ds-stack-md">
        <span className="map-wb-label">叠加建筑</span>
        <div className="map-range-building-grid ds-grid-2" role="group" aria-label="叠加建筑">
          {overlayOptions.map((opt) => {
            const building = opt.buildingId ? core.buildingById[opt.buildingId] : undefined;
            const active = state.overlay === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className={`ds-subcard ds-row map-range-bldg-btn${active ? ' is-active' : ''}`}
                aria-pressed={active}
                disabled={opt.disabled}
                onClick={() => actions.switchOverlay(opt.id)}
              >
                <span className="map-range-bldg-ic ds-center" aria-hidden="true">
                  {building ? <BuildingIcon b={building} /> : <Icon name="x" className="ic" />}
                </span>
                <span className="map-range-bldg-copy">
                  <span className="map-range-bldg-name">{opt.title}</span>
                  <span className="map-range-bldg-sub ds-muted-xs">{opt.sub}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="map-range-block ds-stack-md">
        <span className="map-wb-label">放置锚点</span>
        <div className="map-wb-seg" role="group" aria-label="放置锚点">
          {(
            [
              ['offense', '敌墙外贴墙位'],
              ['defense', '我方防守位'],
            ] as readonly (readonly [MapOverlayPosition, string])[]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={state.pos === id ? 'on' : undefined}
              aria-pressed={state.pos === id}
              onClick={() => actions.patchState({ pos: id })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {state.overlay !== 'none' && (
        <>
          <div className="map-range-block ds-stack-md">
            <span className="map-wb-label">生效射程科技（随文明与时代过滤）</span>
            <div className="map-range-techs ds-wrap" role="group" aria-label="射程科技">
              {legalRangeTechs.length ? (
                legalRangeTechs.map((opt) => {
                  const selected = state.rtech.includes(opt.tech.id);
                  return (
                    <button
                      key={opt.tech.id}
                      type="button"
                      className={`ds-subcard ds-row-sm map-range-tech-btn${selected ? ' on' : ''}`}
                      aria-pressed={selected}
                      onClick={() => onToggleTech(opt.tech.id)}
                    >
                      <TechIcon t={opt.tech} />
                      <span>{opt.tech.zh}</span>
                      {opt.rangeDelta > 0 && <span className="num nw">+{formatNumber(opt.rangeDelta, 1)}</span>}
                    </button>
                  );
                })
              ) : (
                <span className="note">当前文明与时代无可用射程加成科技。</span>
              )}
            </div>
          </div>

          <div className="map-range-summary ds-subcard ds-row-between" data-testid="map-range-effective-summary">
            <div>
              <div className="map-range-summary-title">{activeBuilding?.zh ?? '建筑'}生效射程</div>
              <div className="map-range-summary-sub ds-muted-xs">
                {appliedTechs.length
                  ? `基础 + ${appliedTechs.map((x) => `${x.tech.zh} +${formatNumber(x.rangeDelta, 1)}`).join(' + ')}`
                  : state.pos === 'defense'
                    ? '未勾选射程科技（我方前墙内侧防线锚点）'
                    : '未勾选射程科技（敌墙外贴墙锚点）'}
              </div>
            </div>
            <div className="map-range-summary-val num nw">{activeOverlayRange !== null ? `${formatNumber(activeOverlayRange, 1)} 格` : '—'}</div>
          </div>
        </>
      )}
    </>
  );

  const axisNoticeBlock = referenceAxis && (
    <div className="map-range-axis-bar ds-subcard ds-row-sm ds-text2-xs" data-testid="map-range-axis-bar">
      <Icon name="compass" className="ic map-wb-inline-ic" />
      <span className="map-range-axis-text ds-inline-wrap">
        <span>当前参照轴：{referenceAxis.fromLabel}</span>
        <Icon name="arrow-right" className="ic map-wb-inline-ic" />
        <strong>{referenceAxis.toAxisLabel}</strong>
        <span>· 参照墙段为贴主金前方最近石墙外缘（前金属情景估算，背金不判定覆盖）。</span>
      </span>
    </div>
  );

  const resultsBlock =
    state.overlay === 'none' ? (
      <div className="map-wb-empty-box" data-testid="map-range-off-notice">
        <p>当前已关闭射程圈叠加。选择城堡、瞭望箭塔或城楼以检视隔墙覆盖范围。</p>
        <button type="button" className="map-wb-action-btn ds-surface" onClick={() => actions.switchOverlay(defaultBuildingId)}>
          启用{defaultBuildingZh}射程检视
        </button>
      </div>
    ) : (
      <ul className="map-range-target-list ds-stack-md ds-list-reset" data-testid="map-range-target-list">
        {rangeTargets.map((row) => {
          const badge = row.id === 'mainGold' ? getEnemyMainGoldRangeBadge(row.result.status, state.goldpos) : STATUS_BADGE[row.result.status];
          return (
            <li key={row.id} className="map-range-target-row ds-surface ds-stack-md" data-target-id={row.id}>
              <div className="map-range-row-top ds-row-wrap-between">
                <span className="map-range-row-name">{row.label}</span>
                <span className={`map-wb-pill ${badge.cls} nw`}>{badge.text}</span>
              </div>
              {renderRangeDetail(row)}
            </li>
          );
        })}
      </ul>
    );

  return (
    <section className={`ds-card ds-stack-md map-wb-card map-range-card${wide ? ' is-wide' : ''}`} aria-labelledby="map-range-head">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id="map-range-head" className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="crosshair" className="ic map-wb-head-ic" />
          射程覆盖隔墙检视
        </h5>
        <div className="map-range-head-pills ds-row-sm">
          <span className="map-wb-pill map-wb-pill-good nw">.dat 实算</span>
          {isTeamMode && <span className="map-wb-pill map-wb-pill-neutral nw">墙内情景估算</span>}
        </div>
      </div>

      {wide ? (
        <div className={`map-range-wide-grid${state.overlay === 'none' ? ' is-overlay-off' : ''}`}>
          <div className="map-range-wide-left ds-stack-md">{controlsBlock}</div>
          <div className="map-range-wide-right ds-stack-md">
            {axisNoticeBlock}
            {resultsBlock}
          </div>
        </div>
      ) : (
        <>
          {controlsBlock}
          {axisNoticeBlock}
          {resultsBlock}
        </>
      )}
    </section>
  );
}
