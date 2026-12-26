/**
 * 自由推演单一默认折叠「高级设置」区块：收纳经济科技、地图细节、封建过渡、观察终点、市场与外部骚扰。
 * 折叠态实时回显非默认项胶囊；收起同步清理非法观察终点；响应策略联动时于渲染期展开并滚动聚焦。
 */
import { useEffect, useRef, useState } from 'react';
import type { Core } from '../../../data';
import type { HarassmentMapGoldDefaults } from '../../../domain/buildHarassmentTypes';
import { getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import type { SiteDistances } from '../../../domain/buildSimPhysics';
import { getMapHerdPresets, hasMapHerdChoice, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { resolveSandboxMapCapability } from '../../../domain/sandboxMapCapability';
import { isArenaCastleBuyStoneEligible } from '../../../domain/sandboxCounterfactualMeta';
import { TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { summarizeActiveHarassmentPills } from '../harassmentPresets';
import { SandboxHarassmentPanel } from '../SandboxHarassmentPanel';
import { TimelineSettings } from '../TimelineSettings';
import type { CustomBuildCatalog } from './customBuildCatalog';
import type { CustomBuildDraft } from './customBuildCodec';
import { supportsMapHerdChoice } from './customBuildHerdCodec';
import { FeudalTransitionCard } from './FeudalTransitionCard';
import { MarketStrategyCard } from './MarketStrategyCard';
import type { ConfigRevealSection } from './SandboxCounterfactualTab';
import { SandboxHorizonControl } from './SandboxHorizonControl';

const TECH_PREREQS: Record<number, number[]> = { 203: [202], 221: [202, 203], 13: [14], 12: [14, 13], 182: [55], 279: [278], 249: [213] };
const TECH_DEPENDENTS: Record<number, number[]> = { 202: [203, 221], 203: [221], 14: [13, 12], 13: [12], 55: [182], 278: [279], 213: [249] };
const TECH_HINT: Record<number, string> = { 12: '不计耗尽', 15: '市场15%', 506: '市场10%·需城堡' };
const LOOM = [['none', '不开'], ['dark', '黑暗末期'], ['feudal', '封建']] as const;
const MARKET_PILL: Partial<Record<CustomBuildDraft['market']['strategy'], string>> = {
  'buy-stone-castle': '买石拍堡',
  'sell-stone-fast-castle': '卖石抢升城',
};

export interface AdvancedSummaryPill {
  readonly key: string;
  readonly label: string;
  readonly tone?: 'default' | 'link' | 'warn';
}

/** 按固定 6 组顺序生成高级设置折叠头的非默认摘要胶囊（纯函数，可独立单测）。 */
export function buildAdvancedSummaryPills(draft: CustomBuildDraft, core: Core): AdvancedSummaryPill[] {
  const pills: AdvancedSummaryPill[] = [];
  if (draft.loom === 'none') pills.push({ key: 'loom', label: '不开织布机' });
  else if (draft.loom === 'feudal') pills.push({ key: 'loom', label: '封建织布机' });

  if (!(draft.ecoTechs.length === 1 && draft.ecoTechs[0] === 202)) {
    const extraId = draft.ecoTechs.includes(202) && draft.ecoTechs.length === 2 ? draft.ecoTechs.find((id) => id !== 202) : undefined;
    const label = draft.ecoTechs.length === 0 ? '无经济科技' : extraId !== undefined ? (core.techById[extraId]?.zh ?? '经济科技 2 项') : `经济科技 ${draft.ecoTechs.length} 项`;
    pills.push({ key: 'eco-techs', label });
  }

  if (supportsMapHerdChoice(draft.mapId) && draft.herd === 'cow') pills.push({ key: 'herd', label: '7 牛' });
  if (draft.deer > 0) pills.push({ key: 'deer', label: `推 ${draft.deer} 鹿` });
  if (draft.dist !== 4) pills.push({ key: 'dist', label: `走距 ${draft.dist} 格` });
  if (!draft.house && draft.civ !== 'Huns') pills.push({ key: 'house', label: '不自动造房' });
  if (!draft.maintenance) pills.push({ key: 'maint', label: '不计维护木耗' });

  if (draft.targetAge === 3 && draft.feudalTransition) {
    const unitZh = core.unitById[draft.feudalTransition.unitId]?.zh ?? '兵';
    pills.push({ key: 'ft', label: `封建过渡 ${unitZh} ×${draft.feudalTransition.count}`, tone: 'link' });
  }
  if (draft.horizonMin !== null) pills.push({ key: 'horizon', label: `延展至 ${draft.horizonMin}:00`, tone: 'link' });
  const marketLabel = MARKET_PILL[draft.market.strategy];
  if (marketLabel) pills.push({ key: 'market', label: marketLabel, tone: 'link' });
  summarizeActiveHarassmentPills(draft.harassmentEvents).forEach((label, idx) => pills.push({ key: `harass-${idx}`, label, tone: 'warn' }));
  return pills;
}

export interface CustomBuildAdvancedSectionProps {
  readonly draft: CustomBuildDraft;
  readonly catalog: CustomBuildCatalog;
  readonly core: Core;
  readonly siteDistances?: Partial<SiteDistances>;
  readonly mapGoldDefaults?: HarassmentMapGoldDefaults;
  readonly harassmentRevealSignal: number;
  readonly revealRequest?: { readonly seq: number; readonly section: ConfigRevealSection } | null;
  readonly updateDraft: (fn: (draft: CustomBuildDraft) => CustomBuildDraft, options?: { intent?: 'formEdit'; autosolve?: boolean; message?: string; debounceMs?: number }) => void;
  readonly setTimelineSetting: (key: string, value: string | null) => void;
  readonly onHorizonInvalidChange: (invalid: boolean) => void;
}

export function CustomBuildAdvancedSection({
  draft, catalog, core, siteDistances, mapGoldDefaults, harassmentRevealSignal, revealRequest, updateDraft, setTimelineSetting, onHorizonInvalidChange,
}: CustomBuildAdvancedSectionProps) {
  const needsAdvOpen =
    harassmentRevealSignal > 0 ||
    revealRequest?.section === 'horizon' ||
    revealRequest?.section === 'market' ||
    revealRequest?.section === 'harassment';
  const [advOpen, setAdvOpen] = useState(needsAdvOpen);
  const [syncedReveal, setSyncedReveal] = useState(harassmentRevealSignal);
  const [syncedReqSeq, setSyncedReqSeq] = useState(revealRequest?.seq ?? 0);
  if (harassmentRevealSignal !== syncedReveal) {
    setSyncedReveal(harassmentRevealSignal);
    if (!advOpen) setAdvOpen(true);
  }
  if ((revealRequest?.seq ?? 0) !== syncedReqSeq) {
    setSyncedReqSeq(revealRequest?.seq ?? 0);
    if (needsAdvOpen && !advOpen) setAdvOpen(true);
  }

  const toggleAdv = () => {
    if (advOpen) onHorizonInvalidChange(false);
    setAdvOpen((v) => !v);
  };

  const handledRevealRef = useRef(0);
  const handledReqSeqRef = useRef(0);
  const harassAnchorRef = useRef<HTMLDivElement | null>(null);
  const horizonAnchorRef = useRef<HTMLDivElement | null>(null);
  const marketAnchorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (harassmentRevealSignal <= handledRevealRef.current) return;
    handledRevealRef.current = harassmentRevealSignal;
    const frame = requestAnimationFrame(() => {
      const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const target =
        harassAnchorRef.current?.querySelector<HTMLElement>('[data-harass-preset="gold-relocate-camp-1200"]') ??
        harassAnchorRef.current?.querySelector<HTMLElement>('[data-testid="sandbox-harassment-panel"]');
      target?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [harassmentRevealSignal]);

  useEffect(() => {
    if (!revealRequest || revealRequest.seq <= handledReqSeqRef.current) return;
    if (revealRequest.section !== 'horizon' && revealRequest.section !== 'market' && revealRequest.section !== 'harassment') return;
    handledReqSeqRef.current = revealRequest.seq;
    const frame = requestAnimationFrame(() => {
      const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const target =
        revealRequest.section === 'horizon'
          ? (horizonAnchorRef.current?.querySelector<HTMLElement>('#cbo-horizon-input') ?? horizonAnchorRef.current)
          : revealRequest.section === 'market'
            ? (marketAnchorRef.current?.querySelector<HTMLElement>('[role="radio"]') ?? marketAnchorRef.current)
            : (harassAnchorRef.current?.querySelector<HTMLElement>('[data-harass-preset="gold-relocate-camp-1200"]') ?? harassAnchorRef.current?.querySelector<HTMLElement>('[data-testid="sandbox-harassment-panel"]'));
      target?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [revealRequest]);

  const pills = buildAdvancedSummaryPills(draft, core);
  const hasCastleGoal =
    draft.buildings.some((x) => x.buildingId === 82 || x.buildingId === 1251) ||
    draft.militaryProduction.some((x) => x.buildingId === 82 || x.buildingId === 1251);
  const showArenaCastleHint = isArenaCastleBuyStoneEligible({
    mapId: draft.mapId,
    buildings: draft.buildings,
    marketStrategy: draft.market.strategy,
  });
  const mapModel = getSandboxEconomyMapModel(draft.mapId);
  const mapCapability = resolveSandboxMapCapability(draft.mapId, draft.mapId ? '1v1' : null);
  const herdPresets = getMapHerdPresets(mapModel);
  const activeHerdPreset = resolveMapHerdPreset(mapModel, draft.herd);

  return (
    <section className="sbx-fold cbo-adv-fold" aria-label="高级设置">
      <button type="button" className="sbx-fold-btn" data-testid="cbo-adv-toggle" aria-expanded={advOpen} aria-controls="cbo-adv-body" onClick={toggleAdv}>
        <span className="sbx-fold-head"><Icon name="filter" /><span>高级设置</span></span>
        <span className="sbx-fold-pills">
          {pills.length > 0 ? pills.map((pill) => (
            <span key={pill.key} className={`sbx-pill num nw${pill.tone === 'link' ? ' is-link' : pill.tone === 'warn' ? ' is-warn' : ''}`}>{pill.label}</span>
          )) : <span className="sbx-fold-hint">经济科技 · 推鹿走距 · 过渡 · 时长 · 市场 · 骚扰</span>}
        </span>
        <span className="sbx-fold-side"><span>{advOpen ? '收起' : '展开'}</span><Icon name="chevron-down" className="ic sbx-fold-chevron" /></span>
      </button>

      {advOpen && (
        <div id="cbo-adv-body" className="sbx-fold-body cbo-adv-body">
          <div className="cbo-adv-sec ds-grid-sm">
            <div className="cbo-adv-sec-head ds-row-wrap-between">
              <div className="cbo-adv-sec-title ds-row-sm"><Icon name="flask-conical" /><h4>经济科技与织布机</h4></div>
              <div className="cbo-adv-loom ds-row-wrap">
                <span className="cbo-label ds-muted-xs">织布机时机</span>
                <div className="sbx-seg is-compact" role="radiogroup" aria-label="织布机时机" onKeyDown={radioKeyboard}>
                  {LOOM.map(([id, zh]) => {
                    const checked = draft.loom === id;
                    return (
                      <button key={id} type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1} className={checked ? 'is-on' : undefined} onClick={() => updateDraft((d) => ({ ...d, loom: id }))}>
                        {zh}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="cbo-techs ds-wrap">
              {catalog.techs.filter((x) => !x.hidden).map((opt) => {
                const checked = draft.ecoTechs.includes(opt.techId);
                return (
                  <button
                    key={opt.techId} type="button" className={`ds-row-sm cbo-chip${checked ? ' is-on' : ''}`} disabled={!opt.available} aria-pressed={checked}
                    onClick={() => updateDraft((d) => {
                      let techs = checked ? d.ecoTechs.filter((id) => id !== opt.techId) : [...d.ecoTechs, opt.techId];
                      if (!checked) for (const pre of TECH_PREREQS[opt.techId] ?? []) if (!techs.includes(pre)) techs.push(pre);
                      else techs = techs.filter((id) => !(TECH_DEPENDENTS[opt.techId] ?? []).includes(id));
                      return { ...d, ecoTechs: [...new Set(techs)].sort((a, b) => a - b) };
                    })}
                  >
                    <TechIcon t={opt.tech} />
                    {opt.zh}
                    {checked && <Icon name="check" />}
                    {opt.free && <span className="cbo-free ds-tone-good">文明免费</span>}
                    {!opt.free && opt.available && TECH_HINT[opt.techId] && <span className="cbo-tech-hint ds-muted-xs">{TECH_HINT[opt.techId]}</span>}
                    {!opt.available && <span className="cbo-unavailable ds-muted-xs">不可用</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="cbo-adv-sec ds-grid-sm">
            <div className="cbo-adv-sec-title ds-row-sm"><Icon name="map" /><h4>地图细节与维护</h4></div>
            {hasMapHerdChoice(mapModel) && (
              <div className="cbo-map-food-row ds-row-wrap">
                <span id="cbo-herd-label" className="cbo-map-food-label ds-field-label">起始牲畜</span>
                <div className="sbx-seg is-compact" role="radiogroup" aria-labelledby="cbo-herd-label" onKeyDown={radioKeyboard}>
                  {herdPresets.map((preset) => {
                    const checked = (activeHerdPreset?.id ?? draft.herd) === preset.id;
                    return (
                      <button key={preset.id} type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1} className={checked ? 'is-on' : undefined} onClick={() => updateDraft((d) => ({ ...d, herd: preset.id }), { intent: 'formEdit', autosolve: false })}>
                        <span className="num nw">{preset.shortLabelZh}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="cbo-map-food-row ds-row-wrap">
              <span id="cbo-deer-label" className="cbo-map-food-label ds-field-label">推鹿数量</span>
              <div className="sbx-seg is-compact" role="radiogroup" aria-labelledby="cbo-deer-label" onKeyDown={radioKeyboard}>
                {([0, 2, 3] as const).map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={draft.deer === n} tabIndex={draft.deer === n ? 0 : -1} className={draft.deer === n ? 'is-on' : undefined} onClick={() => updateDraft((d) => ({ ...d, deer: n }))}>
                    <span className="num nw">{n} 鹿</span>
                  </button>
                ))}
              </div>
            </div>
            <TimelineSettings q={{ dist: draft.dist, house: draft.house }} noHouses={draft.civ === 'Huns'} noNeedZh="匈奴不需要" set={setTimelineSetting} mapCapability={mapCapability} />
            <button type="button" role="switch" aria-checked={draft.maintenance} className="cbo-switch ds-surface ds-row" onClick={() => updateDraft((d) => ({ ...d, maintenance: !d.maintenance }))}>
              <span className="tl-knob" aria-hidden /> 计入扩人口房屋与农田续种木耗
            </button>
          </div>

          {draft.targetAge === 3 && (
            <div className="cbo-adv-sec">
              <FeudalTransitionCard civ={draft.civ} fam={core.fam} value={draft.feudalTransition} options={catalog.feudalTransitionUnits} onChange={(feudalTransition) => updateDraft((d) => ({ ...d, feudalTransition }))} />
            </div>
          )}

          <div className="cbo-adv-sec" ref={horizonAnchorRef}>
            <SandboxHorizonControl compact value={draft.horizonMin} targetAge={draft.targetAge} idPrefix="cbo-horizon" onChange={(next) => updateDraft((d) => ({ ...d, horizonMin: next }), { intent: 'formEdit', autosolve: false })} onInvalidChange={onHorizonInvalidChange} />
          </div>

          <div className="cbo-adv-sec" ref={marketAnchorRef}>
            <MarketStrategyCard
              civ={draft.civ}
              targetAge={draft.targetAge}
              ecoTechs={draft.ecoTechs}
              hasCastleGoal={hasCastleGoal}
              market={draft.market}
              showArenaCastleHint={showArenaCastleHint}
              onChange={(market) => updateDraft((d) => ({ ...d, market }), { intent: 'formEdit', autosolve: false })}
              onPickBuyStone2={() => updateDraft((d) => ({ ...d, market: { strategy: 'buy-stone-castle', buyStoneLots: 2 } }), { intent: 'formEdit', autosolve: false })}
            />
          </div>

          <div className="cbo-adv-sec ds-grid-sm" ref={harassAnchorRef}>
            <div className="cbo-adv-sec-title ds-row-sm"><Icon name="shield-half" /><h4>外部骚扰预设</h4></div>
            <SandboxHarassmentPanel embedded events={draft.harassmentEvents} civ={draft.civ} walkTiles={draft.dist} siteDistances={siteDistances} mapGoldDefaults={mapGoldDefaults} onChange={(next) => updateDraft((d) => ({ ...d, harassmentEvents: next }), { intent: 'formEdit', autosolve: false })} />
          </div>
        </div>
      )}
    </section>
  );
}
