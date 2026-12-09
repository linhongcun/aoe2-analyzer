/**
 * 沙盘方案对比对称轻量方案卡（单一复用组件服务方案 A / 方案 B，纯双侧自由推演，issue 2005 / issue 2012）。
 * 严守至多 4 项高频快捷切换上限（文明 / 地图与档位 / 推演时长 / 城镇中心数或骚扰 3 选预设），
 * 桌面 >720px 常开（卡头合入去自由推演深度编辑按钮），手机 <=720px 默认收敛为 1 行摘要 + 快捷调参开关。
 */
import { useMemo, useState } from 'react';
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
  readonly otherSideHorizonMin: number | null;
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
  otherSideHorizonMin,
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

  const { draft } = config;
  const curCiv = draft.civ;
  const curMapId = draft.mapId;
  const curTier = draft.tier;
  const curDist = draft.dist;
  const curHarassment = draft.harassmentEvents;

  const sideMapEnv = useMemo(() => resolveBuildMapEnv(curMapId, curTier), [curMapId, curTier]);
  const sideMapModel = useMemo(() => getSandboxMapPhysicalModel(curMapId), [curMapId]);
  const sideSiteDistances = useMemo(() => extractMapSiteDistances(sideMapModel, curTier), [sideMapModel, curTier]);
  const sideMapGoldDefaults = useMemo(() => extractMapGoldRelocateDefaults(sideMapModel, curTier), [sideMapModel, curTier]);

  const canExtraTc = draft.targetAge >= 3 || draft.civ === 'Cumans';
  const extraTcMax = canExtraTc ? milestoneBuildingMax(109, draft.civ, draft.targetAge) : 0;
  const currentTotalTc = 1 + (draft.buildings.find((b) => b.buildingId === 109)?.count ?? 0);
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
    if (draft.horizonMin !== null && !HORIZON_PRESETS_MIN.includes(draft.horizonMin as 16 | 20 | 25)) {
      base.push({ val: draft.horizonMin, opt: String(draft.horizonMin), label: `${draft.horizonMin}:00` });
    }
    return base;
  }, [draft.horizonMin]);

  const showHorizonSync = otherSideHorizonMin !== draft.horizonMin;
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
        <button type="button" className="sbx-deep-edit-btn" data-testid={`sbx-deep-edit-${id}`} onClick={onDeepEdit}>
          <span>去自由推演深度编辑</span>
          <Icon name="arrow-right" />
        </button>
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
          <button type="button" className="sbx-side-mobile-edit" onClick={onDeepEdit}>
            <span>深度编辑</span>
            <Icon name="arrow-right" />
          </button>
        </div>
      </div>

      <div id={`sbx-side-${id}-body`} className={`sbx-side-body${mobileExpanded ? ' is-open' : ''}`}>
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
              activeHerd={draft.herd}
              showModelLink
              mapGroupLabel={`方案 ${side} 地图`}
              tierGroupLabel={`方案 ${side} 布局档位`}
              modelLinkTestId={side === 'A' ? 'sbx-a-map-model-link' : 'sbx-b-map-model-link'}
              onSelectMap={onChangeMap}
              onSelectTier={onChangeTier}
            />
          </div>

          <div className="sbx-side-field">
            <div className="sbx-side-field-head">
              <span className="sbx-side-field-label">推演时长</span>
              {showHorizonSync && (
                <button
                  type="button"
                  className="sbx-side-mini-link"
                  data-testid={`sbx-${id}-sync-horizon`}
                  onClick={() => onSyncBothHorizon(draft.horizonMin)}
                >
                  {draft.horizonMin !== null ? (
                    <>
                      双侧对齐至 <span className="num nw">{draft.horizonMin}:00</span>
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
                const checked = draft.horizonMin === item.val;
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
