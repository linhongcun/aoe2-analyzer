/**
 * 沙盘方案对比对称轻量方案卡（单一复用组件服务方案 A / 方案 B，issue 2005）。
 * 严守 D1 至多 4 项高频快捷切换上限（文明 / 地图与档位 / 推演时长[自定义] / 城镇中心数或骚扰 3 选预设），
 * 桌面 >720px 常开，手机 <=720px 默认收敛为 1 行摘要 + 快捷调参开关。
 */
import { useMemo, useState } from 'react';
import { civByEn, type Core } from '../../../data';
import { buildOrders } from '../../../data/buildOrders';
import { missingCoreUnits } from '../../../domain/buildFeasibility';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import type { HarassmentEvent } from '../../../domain/buildHarassmentTypes';
import { extractMapSiteDistances, getSandboxMapPhysicalModel, resolveBuildMapEnv } from '../../../domain/buildMapEnv';
import type { DistanceTier } from '../../../domain/mapModelTypes';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { BuildMapEnvBar } from '../BuildMapEnvBar';
import { SandboxHarassmentPanel } from '../SandboxHarassmentPanel';
import { milestoneBuildingMax } from './customBuildCatalog';
import { buildSideMobileSummary } from './sandboxAbPresets';
import type { SandboxSideConfig } from './sandboxAbTypes';
import { HORIZON_PRESETS_MIN } from './sandboxHorizonCodec';

export interface SandboxAbSideCardProps {
  readonly side: 'A' | 'B';
  readonly config: SandboxSideConfig;
  readonly shortTitle: string;
  readonly basisLabel: string;
  readonly core: Core;
  readonly otherSideKind: 'preset' | 'custom';
  readonly otherSideHorizonMin: number | null;
  readonly onSwitchKind: (kind: 'preset' | 'custom') => void;
  readonly onChangeBoId: (boId: string) => void;
  readonly onChangeCiv: (civ: string) => void;
  readonly onChangeMap: (mapId: string | null) => void;
  readonly onChangeTier: (tier: DistanceTier) => void;
  readonly onChangeHorizon: (min: number | null) => void;
  readonly onSyncBothHorizon: (min: number | null) => void;
  readonly onChangeTotalTc: (totalTc: number) => void;
  readonly onChangeHarassment: (events: HarassmentEvent[]) => void;
  readonly onDeepEdit: () => void;
}

export function SandboxAbSideCard({
  side,
  config,
  shortTitle,
  basisLabel,
  core,
  otherSideKind,
  otherSideHorizonMin,
  onSwitchKind,
  onChangeBoId,
  onChangeCiv,
  onChangeMap,
  onChangeTier,
  onChangeHorizon,
  onSyncBothHorizon,
  onChangeTotalTc,
  onChangeHarassment,
  onDeepEdit,
}: SandboxAbSideCardProps) {
  const id = side === 'A' ? 'a' : 'b';
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const curCiv = config.kind === 'preset' ? config.civ : config.draft.civ;
  const curMapId = config.kind === 'preset' ? config.mapId : config.draft.mapId;
  const curTier = config.kind === 'preset' ? config.tier : config.draft.tier;
  const curDist = config.kind === 'preset' ? config.dist : config.draft.dist;
  const curHarassment = useMemo(
    () => (config.kind === 'preset' ? (config.harassmentEvents ?? []) : config.draft.harassmentEvents),
    [config],
  );

  const sideMapEnv = useMemo(() => resolveBuildMapEnv(curMapId, curTier), [curMapId, curTier]);
  const sideMapModel = useMemo(() => getSandboxMapPhysicalModel(curMapId), [curMapId]);
  const sideSiteDistances = useMemo(() => extractMapSiteDistances(sideMapModel, curTier), [sideMapModel, curTier]);
  const sideMapGoldDefaults = useMemo(() => extractMapGoldRelocateDefaults(sideMapModel, curTier), [sideMapModel, curTier]);

  const missingUnits = useMemo(() => {
    if (config.kind !== 'preset' || config.civ === 'Generic') return [];
    const order = buildOrders.find((b) => b.id === config.boId);
    return order ? missingCoreUnits(order, config.civ, core.unitById) : [];
  }, [config, core.unitById]);

  const canExtraTc = config.kind === 'custom' && (config.draft.targetAge >= 3 || config.draft.civ === 'Cumans');
  const extraTcMax = canExtraTc ? milestoneBuildingMax(109, config.draft.civ, config.draft.targetAge) : 0;
  const currentTotalTc = config.kind === 'custom' ? 1 + (config.draft.buildings.find((b) => b.buildingId === 109)?.count ?? 0) : 1;
  const tcOptions = useMemo(() => (canExtraTc ? Array.from({ length: extraTcMax + 1 }, (_, i) => i + 1) : []), [canExtraTc, extraTcMax]);

  const hasHarassment = curHarassment.length > 0;
  const [slot4Pref, setSlot4Pref] = useState<'tc' | 'harassment'>(() => (hasHarassment ? 'harassment' : 'tc'));
  const [prevHasHarassment, setPrevHasHarassment] = useState(hasHarassment);
  if (hasHarassment !== prevHasHarassment) {
    setPrevHasHarassment(hasHarassment);
    if (hasHarassment) setSlot4Pref('harassment');
  }
  const slot4Mode: 'tc' | 'harassment' = canExtraTc ? slot4Pref : 'harassment';

  const horizonOptions = useMemo(() => {
    const base: { readonly val: number | null; readonly opt: string; readonly label: string }[] = [
      { val: null, opt: 'steady', label: '常规' },
      ...HORIZON_PRESETS_MIN.map((m) => ({ val: m as number | null, opt: String(m), label: `${m}:00` })),
    ];
    if (config.kind === 'custom' && config.draft.horizonMin !== null && !HORIZON_PRESETS_MIN.includes(config.draft.horizonMin as 16 | 20 | 25)) {
      base.push({ val: config.draft.horizonMin, opt: String(config.draft.horizonMin), label: `${config.draft.horizonMin}:00` });
    }
    return base;
  }, [config]);

  const showHorizonSync = config.kind === 'custom' && otherSideKind === 'custom' && otherSideHorizonMin !== config.draft.horizonMin;
  const mobileSummary = useMemo(() => buildSideMobileSummary(config), [config]);

  return (
    <section className={`sbx-side-card is-side-${id} ds-card`} data-testid={`sbx-side-${id}`} aria-labelledby={`sbx-side-${id}-title`}>
      <header className="sbx-side-head">
        <div className="sbx-side-head-main">
          <span className={`sbx-side-badge is-side-${id} nw`}>方案 {side}</span>
          <h3 id={`sbx-side-${id}-title`} className="sbx-side-title">
            {shortTitle}
          </h3>
        </div>
        <span className="sbx-pill nw" data-testid={`sbx-basis-${id}`}>
          {basisLabel}
        </span>
      </header>

      <div className="sbx-side-mobile-bar">
        <p className="sbx-side-summary ds-muted-xs">{mobileSummary}</p>
        <div className="sbx-side-mobile-acts">
          <button
            type="button"
            className="sbx-side-mobile-toggle"
            aria-expanded={mobileExpanded}
            aria-controls={`sbx-side-${id}-body`}
            data-testid={`sbx-${id}-mobile-toggle`}
            onClick={() => setMobileExpanded((v) => !v)}
          >
            <span>{mobileExpanded ? '收起调参' : '快捷调参'}</span>
            <Icon name={mobileExpanded ? 'chevron-up' : 'chevron-down'} />
          </button>
          {config.kind === 'custom' && (
            <button type="button" className="sbx-side-mobile-edit" onClick={onDeepEdit}>
              <span>深度编辑</span>
              <Icon name="arrow-right" />
            </button>
          )}
        </div>
      </div>

      <div id={`sbx-side-${id}-body`} className={`sbx-side-body${mobileExpanded ? ' is-open' : ''}`}>
        <div className="sbx-side-source-row">
          <div className="sbx-seg is-compact" role="radiogroup" aria-label={`方案 ${side} 来源`} onKeyDown={radioKeyboard}>
            <button
              type="button"
              role="radio"
              aria-checked={config.kind === 'preset'}
              tabIndex={config.kind === 'preset' ? 0 : -1}
              className={config.kind === 'preset' ? 'is-on' : undefined}
              data-testid={`sbx-${id}-kind-preset`}
              onClick={() => onSwitchKind('preset')}
            >
              经典开局
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={config.kind === 'custom'}
              tabIndex={config.kind === 'custom' ? 0 : -1}
              className={config.kind === 'custom' ? 'is-on' : undefined}
              data-testid={`sbx-${id}-kind-custom`}
              onClick={() => onSwitchKind('custom')}
            >
              自由推演
            </button>
          </div>

          {config.kind === 'preset' ? (
            <select
              className="sbx-side-bo-select"
              aria-label={`方案 ${side} 经典开局`}
              data-testid={`sbx-${id}-bo-select`}
              value={config.boId}
              onChange={(e) => onChangeBoId(e.target.value)}
            >
              {buildOrders.map((bo) => (
                <option key={bo.id} value={bo.id}>
                  {bo.name.zh}
                </option>
              ))}
            </select>
          ) : (
            <button type="button" className="sbx-deep-edit-btn" data-testid={`sbx-deep-edit-${id}`} onClick={onDeepEdit}>
              <span>去自由推演深度编辑</span>
              <Icon name="arrow-right" />
            </button>
          )}
        </div>

        {missingUnits.length > 0 && (
          <p className="sbx-missing-warn ds-row ds-tone-bad" role="status" data-testid={`sbx-missing-unit-warn-${id}`}>
            <Icon name="triangle-alert" />
            <span>
              {civByEn(curCiv)?.zh ?? curCiv}缺少核心兵种「{missingUnits.map((u) => u.zh).join('、')}」，经典步骤仅作经济参考。
            </span>
          </p>
        )}

        <div className="sbx-side-controls">
          <div className="sbx-side-field sbx-side-field-civ">
            <label htmlFor={`sbx-${id}-civ`} className="sbx-side-field-label">
              文明
            </label>
            <CivPicker
              id={`sbx-${id}-civ`}
              label={`方案 ${side} 文明`}
              none="通用文明"
              compactTrigger
              value={curCiv === 'Generic' ? '' : curCiv}
              onChange={(en) => onChangeCiv(en || 'Generic')}
            />
          </div>

          <div className="sbx-side-field sbx-side-field-map">
            <span className="sbx-side-field-label">地图与档位</span>
            <BuildMapEnvBar
              inline
              env={sideMapEnv}
              activeHerd={config.kind === 'custom' ? config.draft.herd : 'sheep'}
              showModelLink
              mapGroupLabel={`方案 ${side} 地图`}
              tierGroupLabel={`方案 ${side} 布局档位`}
              modelLinkTestId={side === 'A' ? 'sbx-a-map-model-link' : 'sbx-b-map-model-link'}
              onSelectMap={onChangeMap}
              onSelectTier={onChangeTier}
            />
          </div>

          {config.kind === 'custom' && (
            <div className="sbx-side-field">
              <div className="sbx-side-field-head">
                <span className="sbx-side-field-label">推演时长</span>
                {showHorizonSync && (
                  <button
                    type="button"
                    className="sbx-side-mini-link"
                    data-testid={`sbx-${id}-sync-horizon`}
                    onClick={() => onSyncBothHorizon(config.draft.horizonMin)}
                  >
                    {config.draft.horizonMin !== null ? (
                      <>
                        双侧对齐至 <span className="num nw">{config.draft.horizonMin}:00</span>
                      </>
                    ) : (
                      '双侧对齐为常规'
                    )}
                  </button>
                )}
              </div>
              <div
                className="sbx-seg is-compact"
                role="radiogroup"
                aria-label={`方案 ${side} 推演时长`}
                data-testid={`sbx-${id}-horizon-group`}
                onKeyDown={radioKeyboard}
              >
                {horizonOptions.map((item) => {
                  const checked = config.draft.horizonMin === item.val;
                  return (
                    <button
                      key={item.opt}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      className={`${checked ? 'is-on ' : ''}${item.val !== null ? 'num nw' : ''}`.trim() || undefined}
                      data-horizon-opt={item.opt}
                      onClick={() => onChangeHorizon(item.val)}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="sbx-side-field" data-testid={`sbx-${id}-slot4`}>
            <div className="sbx-side-field-head">
              <span className="sbx-side-field-label">{slot4Mode === 'tc' ? '城镇中心数' : '外部骚扰预设'}</span>
              {canExtraTc && (
                <button
                  type="button"
                  className="sbx-side-mini-link"
                  data-testid={`sbx-${id}-slot4-switch`}
                  onClick={() => setSlot4Pref(slot4Mode === 'tc' ? 'harassment' : 'tc')}
                >
                  {slot4Mode === 'tc' ? (
                    '切骚扰预设'
                  ) : (
                    <>
                      切城镇中心（<span className="num nw">{currentTotalTc} TC</span>）
                    </>
                  )}
                </button>
              )}
            </div>
            {slot4Mode === 'tc' ? (
              <div
                className="sbx-seg is-compact"
                role="radiogroup"
                aria-label={`方案 ${side} 城镇中心数`}
                data-testid={`sbx-${id}-tc-group`}
                onKeyDown={radioKeyboard}
              >
                {tcOptions.map((tcCount) => {
                  const checked = currentTotalTc === tcCount;
                  return (
                    <button
                      key={tcCount}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      className={`${checked ? 'is-on ' : ''}num nw`}
                      data-tc-opt={tcCount}
                      onClick={() => onChangeTotalTc(tcCount)}
                    >
                      {tcCount} TC
                    </button>
                  );
                })}
              </div>
            ) : (
              <SandboxHarassmentPanel
                embedded
                groupLabel={`方案 ${side} 外部骚扰预设`}
                events={curHarassment}
                civ={curCiv}
                walkTiles={curDist}
                siteDistances={sideSiteDistances}
                mapGoldDefaults={sideMapGoldDefaults}
                onChange={onChangeHarassment}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
