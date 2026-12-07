/** 沙盘 A/B 实验台第 2 层右卡：对照组 B 同屏快捷变体调节区（复用 CivPicker / AgePicker / UnitOptionPicker，issue 1953）。 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { getMapPhysicalModel, MAP_MODELS } from '../../../data/mapModels';
import { missingCoreUnits } from '../../../domain/buildFeasibility';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { BUILD_MAP_TIER_LABELS, buildPureMapModelHref, extractMapSiteDistances, mapHasWater } from '../../../domain/buildMapEnv';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { SandboxHarassmentPanel } from '../SandboxHarassmentPanel';
import { createCustomBuildCatalog, type CustomPlannerDataContext } from './customBuildCatalog';
import type { CustomBuildDraft } from './customBuildCodec';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { calcBasisOfSide } from './sandboxAbPresets';
import { SandboxAbControlsBCustom } from './SandboxAbControlsBCustom';
import type { SandboxDiffKey, SandboxInputDiffResult, SandboxSideConfig } from './sandboxAbTypes';

const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];
const DIST_OPTS = [
  { v: 2, label: '近 2 格' },
  { v: 4, label: '中 4 格' },
  { v: 7, label: '远 7 格' },
] as const;

export function SandboxAbControlsB({
  ctx,
  sideB,
  diff,
  recommendedFeudalVils,
  recommendedFeudalAdded,
  sideAHorizonMin,
  suppressHarassmentAlert = false,
  onSyncAHorizonToB,
  onPatchPresetB,
  onPatchCustomB,
  onHarassmentInvalidChange,
  onHorizonInvalidChange,
}: {
  ctx: CustomPlannerDataContext;
  sideB: SandboxSideConfig;
  diff: SandboxInputDiffResult;
  recommendedFeudalVils: number;
  recommendedFeudalAdded: number;
  sideAHorizonMin?: number | null;
  suppressHarassmentAlert?: boolean;
  onSyncAHorizonToB?: () => void;
  onPatchPresetB: (
    mutate: (prev: Extract<SandboxSideConfig, { kind: 'preset' }>) => Extract<SandboxSideConfig, { kind: 'preset' }>,
    changedKey: SandboxDiffKey,
  ) => void;
  onPatchCustomB: (mutate: (draft: CustomBuildDraft) => CustomBuildDraft, changedKey: SandboxDiffKey) => void;
  onHarassmentInvalidChange?: (invalid: boolean) => void;
  onHorizonInvalidChange?: (invalid: boolean) => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const changedKeys = useMemo(() => new Set(diff.items.map((x) => x.key)), [diff.items]);
  const basis = calcBasisOfSide(sideB);

  const customDraft = sideB.kind === 'custom' ? sideB.draft : null;
  const catalog = useMemo(
    () => (customDraft ? createCustomBuildCatalog(ctx, customDraft.civ, customDraft.targetAge, { hasWater: mapHasWater(customDraft.mapId) }) : null),
    [ctx, customDraft],
  );

  const fieldCls = (key: SandboxDiffKey) => `sbx-ctrl-group${changedKeys.has(key) ? ' is-changed' : ''}`;
  const changedTag = (key: SandboxDiffKey) =>
    changedKeys.has(key) ? (
      <span className="sbx-changed-badge nw" data-changed={key}>
        已改
      </span>
    ) : null;

  const curCiv = sideB.kind === 'preset' ? sideB.civ : sideB.draft.civ;
  const curMapId = sideB.kind === 'preset' ? sideB.mapId : sideB.draft.mapId;
  const curTier = sideB.kind === 'preset' ? sideB.tier : sideB.draft.tier;
  const curDist = sideB.kind === 'preset' ? sideB.dist : sideB.draft.dist;
  const curHarassment = sideB.kind === 'preset' ? (sideB.harassmentEvents ?? []) : sideB.draft.harassmentEvents;
  const curMapModel = useMemo(() => (curMapId ? (getMapPhysicalModel(curMapId) ?? null) : null), [curMapId]);
  const bSiteDistances = useMemo(() => extractMapSiteDistances(curMapModel, curTier), [curMapModel, curTier]);
  const bMapGoldDefaults = useMemo(() => extractMapGoldRelocateDefaults(curMapModel, curTier), [curMapModel, curTier]);
  const missingPresetUnits = useMemo(() => {
    if (sideB.kind !== 'preset' || sideB.civ === 'Generic') return [];
    const order = buildOrders.find((b) => b.id === sideB.boId);
    return order ? missingCoreUnits(order, sideB.civ, ctx.core.unitById) : [];
  }, [sideB, ctx.core.unitById]);

  return (
    <section className="sbx-panel is-side-b ds-card ds-grid" aria-labelledby="sbx-side-b-title" data-testid="sbx-side-b">
      <header className="sbx-panel-head ds-row-wrap-between">
        <span className="sbx-side-tag is-b" id="sbx-side-b-title">
          对照组 B · 调节变量
        </span>
        <span className="sbx-basis-pill ds-field-label" data-testid="sbx-basis-b">
          {basis.labelZh}
        </span>
      </header>

      <button
        type="button"
        className="sbx-b-toggle ds-surface ds-row-between"
        aria-expanded={mobileOpen}
        aria-controls="sbx-b-controls-body"
        data-testid="sbx-b-toggle"
        onClick={() => setMobileOpen((x) => !x)}
      >
        <span>{mobileOpen ? '收起对照组 B 变量调节' : `展开调节对照组 B 变量（已改 ${diff.count} 项）`}</span>
        <Icon name={mobileOpen ? 'chevron-up' : 'chevron-down'} />
      </button>

      <div id="sbx-b-controls-body" className={`ds-grid sbx-b-body${mobileOpen ? ' is-open' : ''}`}>
        <div className={fieldCls('civ')}>
          <div className="sbx-ctrl-head ds-row-between">
            <label htmlFor="sbx-b-civ" className="sbx-ctrl-label">
              文明
            </label>
            {changedTag('civ')}
          </div>
          <CivPicker
            id="sbx-b-civ"
            label="对照组 B 文明"
            none="通用文明"
            compactTrigger
            value={curCiv === 'Generic' ? '' : curCiv}
            onChange={(en) => {
              const nextCiv = en || 'Generic';
              if (sideB.kind === 'preset') onPatchPresetB((p) => ({ ...p, civ: nextCiv }), 'civ');
              else onPatchCustomB((d) => ({ ...d, civ: nextCiv }), 'civ');
            }}
          />
          {missingPresetUnits.length > 0 && (
            <div className="sbx-missing-warn ds-row ds-tone-bad" role="status" data-testid="sbx-missing-unit-warn-b">
              <Icon name="triangle-alert" />
              <span>
                {civByEn(curCiv)?.zh ?? curCiv}缺少核心兵种「{missingPresetUnits.map((u) => u.zh).join('、')}
                」：经典步骤时间线仅作经济参考，未静默更改您的文明选择。
              </span>
            </div>
          )}
        </div>

        <div className={fieldCls('mapEnv')}>
          <div className="sbx-ctrl-head ds-row-between">
            <span className="sbx-ctrl-label">地图与站距档位</span>
            {changedTag('mapEnv')}
          </div>
          <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 地图">
            <button
              type="button"
              className={`sbx-chip${curMapId === null ? ' is-on' : ''}`}
              aria-pressed={curMapId === null}
              onClick={() => {
                if (sideB.kind === 'preset') onPatchPresetB((p) => ({ ...p, mapId: null, tier: 'typical' }), 'mapEnv');
                else onPatchCustomB((d) => ({ ...d, mapId: null, tier: 'typical', herd: 'sheep' }), 'mapEnv');
              }}
            >
              通用标准陆图
            </button>
            {MAP_MODELS.map((m) => (
              <button
                key={m.mapId}
                type="button"
                className={`sbx-chip${curMapId === m.mapId ? ' is-on' : ''}`}
                aria-pressed={curMapId === m.mapId}
                onClick={() => {
                  if (sideB.kind === 'preset') onPatchPresetB((p) => ({ ...p, mapId: m.mapId }), 'mapEnv');
                  else onPatchCustomB((d) => ({ ...d, mapId: m.mapId, herd: supportsMapHerdChoice(m.mapId) ? d.herd : 'sheep' }), 'mapEnv');
                }}
              >
                {m.name} <span className="num nw">1v1</span>
              </button>
            ))}
          </div>
          {curMapId !== null && (
            <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 站距档位">
              {TIERS.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  className={`sbx-chip${curTier === tier ? ' is-on' : ''}`}
                  aria-pressed={curTier === tier}
                  onClick={() => {
                    if (sideB.kind === 'preset') onPatchPresetB((p) => ({ ...p, tier }), 'mapEnv');
                    else onPatchCustomB((d) => ({ ...d, tier }), 'mapEnv');
                  }}
                >
                  {BUILD_MAP_TIER_LABELS[tier]}
                </button>
              ))}
            </div>
          )}
          {curMapModel && (
            <Link className="sbx-ab-map-link nw" data-testid="sbx-b-map-model-link" to={buildPureMapModelHref(curMapModel.mapId, curTier, customDraft?.herd)}>
              <span>查看{curMapModel.name}物理模型</span>
              <Icon name="arrow-right" />
            </Link>
          )}
        </div>

        {customDraft && supportsMapHerdChoice(customDraft.mapId) && (
          <div className={fieldCls('herd')}>
            <div className="sbx-ctrl-head ds-row-between">
              <span className="sbx-ctrl-label">
                {(() => {
                  const herdMapName = MAP_MODELS.find((m) => m.mapId === customDraft.mapId)?.name;
                  return herdMapName ? `起始牲畜（${herdMapName}）` : '起始牲畜';
                })()}
              </span>
              {changedTag('herd')}
            </div>
            <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 起始牲畜">
              {(
                [
                  ['sheep', '8 羊'],
                  ['cow', '7 牛'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`sbx-chip num nw${customDraft.herd === id ? ' is-on' : ''}`}
                  aria-pressed={customDraft.herd === id}
                  onClick={() => onPatchCustomB((d) => ({ ...d, herd: id }), 'herd')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className={fieldCls('dist')}>
          <div className="sbx-ctrl-head ds-row-between">
            <span className="sbx-ctrl-label">走路距离</span>
            {changedTag('dist')}
          </div>
          <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 走路距离">
            {DIST_OPTS.map((opt) => (
              <button
                key={opt.v}
                type="button"
                className={`sbx-chip num nw${curDist === opt.v ? ' is-on' : ''}`}
                aria-pressed={curDist === opt.v}
                onClick={() => {
                  if (sideB.kind === 'preset') onPatchPresetB((p) => ({ ...p, dist: opt.v }), 'dist');
                  else onPatchCustomB((d) => ({ ...d, dist: opt.v }), 'dist');
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {sideB.kind === 'preset' && (
          <div className={fieldCls('house')}>
            <div className="sbx-ctrl-head ds-row-between">
              <span className="sbx-ctrl-label">自动造房</span>
              {changedTag('house')}
            </div>
            {sideB.civ === 'Huns' ? (
              <p className="note">匈奴不需要</p>
            ) : (
              <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 自动造房">
                <button
                  type="button"
                  className={`sbx-chip${sideB.house ? ' is-on' : ''}`}
                  aria-pressed={sideB.house}
                  onClick={() => onPatchPresetB((p) => ({ ...p, house: true }), 'house')}
                >
                  自动补房（开）
                </button>
                <button
                  type="button"
                  className={`sbx-chip${!sideB.house ? ' is-on' : ''}`}
                  aria-pressed={!sideB.house}
                  onClick={() => onPatchPresetB((p) => ({ ...p, house: false }), 'house')}
                >
                  不自动造房（关）
                </button>
              </div>
            )}
          </div>
        )}

        <div className={fieldCls('harassment')} data-testid="sbx-b-harassment-group">
          <div className="sbx-ctrl-head ds-row-between">
            <span className="sbx-ctrl-label">外部骚扰情景</span>
            {changedTag('harassment')}
          </div>
          <SandboxHarassmentPanel
            compact
            events={curHarassment}
            civ={curCiv}
            walkTiles={curDist}
            siteDistances={bSiteDistances}
            mapGoldDefaults={bMapGoldDefaults}
            suppressAlert={suppressHarassmentAlert}
            onChange={(next) => {
              if (sideB.kind === 'preset') {
                onPatchPresetB((p) => ({ ...p, harassmentEvents: next.length > 0 ? next : undefined }), 'harassment');
              } else {
                onPatchCustomB((d) => ({ ...d, harassmentEvents: next }), 'harassment');
              }
            }}
            onInvalidChange={onHarassmentInvalidChange}
          />
        </div>

        {customDraft && catalog && (
          <SandboxAbControlsBCustom
            ctx={ctx}
            draft={customDraft}
            catalog={catalog}
            recommendedFeudalVils={recommendedFeudalVils}
            recommendedFeudalAdded={recommendedFeudalAdded}
            sideAHorizonMin={sideAHorizonMin}
            onSyncAHorizonToB={onSyncAHorizonToB}
            onHorizonInvalidChange={onHorizonInvalidChange}
            fieldCls={fieldCls}
            changedTag={changedTag}
            onPatchCustomB={onPatchCustomB}
          />
        )}
      </div>
    </section>
  );
}
