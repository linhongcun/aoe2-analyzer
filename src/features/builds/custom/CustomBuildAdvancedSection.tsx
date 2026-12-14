/**
 * 自由推演单一默认折叠「高级设置」区块（issue 2004）。
 * 统一收纳 6 个次要子分组（经济科技与织布机 / 地图细节与维护 / 封建军事过渡 / 推演观察终点 / 市场 3 选 / 外部骚扰 3 选），
 * 折叠态标题实时以轻量胶囊回显全部非默认项；收起同步清理非法观察终点防锁死；
 * 响应 issue 1989 阿拉伯策略联动时于渲染期展开并一次性滚动聚焦（零 useEffect setState、零挂载劫持）。
 */
import { useEffect, useRef, useState } from 'react';
import type { Core } from '../../../data';
import type { HarassmentMapGoldDefaults } from '../../../domain/buildHarassmentTypes';
import { getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import type { SiteDistances } from '../../../domain/buildSimPhysics';
import { getMapHerdPresets, hasMapHerdChoice, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { resolveSandboxMapCapability } from '../../../domain/sandboxMapCapability';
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
import { SandboxHorizonControl } from './SandboxHorizonControl';

const TECH_PREREQS: Record<number, number[]> = { 203: [202], 221: [202, 203], 13: [14], 12: [14, 13], 182: [55], 279: [278], 249: [213] };
const TECH_DEPENDENTS: Record<number, number[]> = { 202: [203, 221], 203: [221], 14: [13, 12], 13: [12], 55: [182], 278: [279], 213: [249] };
const TECH_HINT: Record<number, string> = { 12: '不计耗尽', 15: '市场15%', 506: '市场10%·需城堡' };
const LOOM = [
  ['none', '不开'],
  ['dark', '黑暗末期'],
  ['feudal', '封建'],
] as const;

export interface AdvancedSummaryPill {
  readonly key: string;
  readonly label: string;
  readonly tone?: 'default' | 'link' | 'warn';
}

/** 按固定 6 组顺序生成高级设置折叠头的非默认摘要胶囊（纯函数，可独立单测）。 */
export function buildAdvancedSummaryPills(draft: CustomBuildDraft, core: Core): AdvancedSummaryPill[] {
  const pills: AdvancedSummaryPill[] = [];

  // 1. 经济科技与织布机
  if (draft.loom === 'none') pills.push({ key: 'loom', label: '不开织布机' });
  else if (draft.loom === 'feudal') pills.push({ key: 'loom', label: '封建织布机' });

  const isDefaultEcoTechs = draft.ecoTechs.length === 1 && draft.ecoTechs[0] === 202;
  if (!isDefaultEcoTechs) {
    if (draft.ecoTechs.length === 0) {
      pills.push({ key: 'eco-techs', label: '无经济科技' });
    } else if (draft.ecoTechs.includes(202) && draft.ecoTechs.length === 2) {
      const extraId = draft.ecoTechs.find((id) => id !== 202);
      const extraName = extraId !== undefined ? core.techById[extraId]?.zh : undefined;
      pills.push({ key: 'eco-techs', label: extraName ?? '经济科技 2 项' });
    } else {
      pills.push({ key: 'eco-techs', label: `经济科技 ${draft.ecoTechs.length} 项` });
    }
  }

  // 2. 地图细节与维护
  if (supportsMapHerdChoice(draft.mapId) && draft.herd === 'cow') pills.push({ key: 'herd', label: '7 牛' });
  if (draft.deer > 0) pills.push({ key: 'deer', label: `推 ${draft.deer} 鹿` });
  if (draft.dist !== 4) pills.push({ key: 'dist', label: `走距 ${draft.dist} 格` });
  if (!draft.house && draft.civ !== 'Huns') pills.push({ key: 'house', label: '不自动造房' });
  if (!draft.maintenance) pills.push({ key: 'maint', label: '不计维护木耗' });

  // 3. 封建军事过渡
  if (draft.targetAge === 3 && draft.feudalTransition) {
    const unitZh = core.unitById[draft.feudalTransition.unitId]?.zh ?? '兵';
    pills.push({ key: 'ft', label: `封建过渡 ${unitZh} ×${draft.feudalTransition.count}`, tone: 'link' });
  }

  // 4. 推演观察终点
  if (draft.horizonMin !== null) {
    pills.push({ key: 'horizon', label: `延展至 ${draft.horizonMin}:00`, tone: 'link' });
  }

  // 5. 市场策略
  if (draft.market.strategy === 'buy-stone-castle') pills.push({ key: 'market', label: '买石拍堡', tone: 'link' });
  else if (draft.market.strategy === 'sell-stone-fast-castle') pills.push({ key: 'market', label: '卖石抢升城', tone: 'link' });

  // 6. 外部骚扰
  const harassPills = summarizeActiveHarassmentPills(draft.harassmentEvents);
  harassPills.forEach((label, idx) => {
    pills.push({ key: `harass-${idx}`, label, tone: 'warn' });
  });

  return pills;
}

export interface CustomBuildAdvancedSectionProps {
  readonly draft: CustomBuildDraft;
  readonly catalog: CustomBuildCatalog;
  readonly core: Core;
  readonly siteDistances?: Partial<SiteDistances>;
  readonly mapGoldDefaults?: HarassmentMapGoldDefaults;
  readonly harassmentRevealSignal: number;
  readonly updateDraft: (
    fn: (draft: CustomBuildDraft) => CustomBuildDraft,
    options?: { autosolve?: boolean; message?: string; debounceMs?: number },
  ) => void;
  readonly setTimelineSetting: (key: string, value: string | null) => void;
  readonly onHorizonInvalidChange: (invalid: boolean) => void;
  readonly guardHorizonIntent?: (apply: () => void) => void;
}

export function CustomBuildAdvancedSection({
  draft,
  catalog,
  core,
  siteDistances,
  mapGoldDefaults,
  harassmentRevealSignal,
  updateDraft,
  setTimelineSetting,
  onHorizonInvalidChange,
  guardHorizonIntent,
}: CustomBuildAdvancedSectionProps) {
  const [advOpen, setAdvOpen] = useState(harassmentRevealSignal > 0);
  const [syncedReveal, setSyncedReveal] = useState(harassmentRevealSignal);
  if (harassmentRevealSignal !== syncedReveal) {
    setSyncedReveal(harassmentRevealSignal);
    if (!advOpen) setAdvOpen(true);
  }

  const toggleAdv = () => {
    if (advOpen) onHorizonInvalidChange(false);
    setAdvOpen((v) => !v);
  };

  const handledRevealRef = useRef(0);
  const harassAnchorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (harassmentRevealSignal <= handledRevealRef.current) return;
    handledRevealRef.current = harassmentRevealSignal;
    const frame = requestAnimationFrame(() => {
      const target =
        harassAnchorRef.current?.querySelector<HTMLElement>('[data-harass-preset="gold-relocate-camp-1200"]') ??
        harassAnchorRef.current?.querySelector<HTMLElement>('[data-testid="sandbox-harassment-panel"]');
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [harassmentRevealSignal]);

  const pills = buildAdvancedSummaryPills(draft, core);
  const noHouses = draft.civ === 'Huns';
  const hasCastleGoal =
    draft.buildings.some((x) => x.buildingId === 82 || x.buildingId === 1251) ||
    draft.militaryProduction.some((x) => x.buildingId === 82 || x.buildingId === 1251);
  const mapModel = getSandboxEconomyMapModel(draft.mapId);
  const mapCapability = resolveSandboxMapCapability(draft.mapId, draft.mapId ? '1v1' : null);
  const herdPresets = getMapHerdPresets(mapModel);
  const showHerdChoice = hasMapHerdChoice(mapModel);
  const activeHerdPreset = resolveMapHerdPreset(mapModel, draft.herd);

  return (
    <section className="sbx-fold cbo-adv-fold" aria-label="高级设置">
      <button
        type="button"
        className="sbx-fold-btn"
        data-testid="cbo-adv-toggle"
        aria-expanded={advOpen}
        aria-controls="cbo-adv-body"
        onClick={toggleAdv}
      >
        <span className="sbx-fold-head">
          <Icon name="filter" />
          <span>高级设置</span>
        </span>
        <span className="sbx-fold-pills">
          {pills.length > 0 ? (
            pills.map((pill) => (
              <span
                key={pill.key}
                className={`sbx-pill num nw${pill.tone === 'link' ? ' is-link' : pill.tone === 'warn' ? ' is-warn' : ''}`}
              >
                {pill.label}
              </span>
            ))
          ) : (
            <span className="sbx-fold-hint">经济科技 · 推鹿走距 · 过渡 · 时长 · 市场 · 骚扰</span>
          )}
        </span>
        <span className="sbx-fold-side">
          <span>{advOpen ? '收起' : '展开'}</span>
          <Icon name="chevron-down" className="ic sbx-fold-chevron" />
        </span>
      </button>

      {advOpen && (
        <div id="cbo-adv-body" className="sbx-fold-body cbo-adv-body">
          {/* 1. 经济科技与织布机 */}
          <div className="cbo-adv-sec ds-grid-sm">
            <div className="cbo-adv-sec-head ds-row-wrap-between">
              <div className="cbo-adv-sec-title ds-row-sm">
                <Icon name="flask-conical" />
                <h4>经济科技与织布机</h4>
              </div>
              <div className="cbo-adv-loom ds-row-wrap">
                <span className="cbo-label ds-muted-xs">织布机时机</span>
                <div className="sbx-seg is-compact" role="radiogroup" aria-label="织布机时机" onKeyDown={radioKeyboard}>
                  {LOOM.map(([id, zh]) => {
                    const checked = draft.loom === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        tabIndex={checked ? 0 : -1}
                        className={checked ? 'is-on' : undefined}
                        onClick={() => updateDraft((d) => ({ ...d, loom: id }))}
                      >
                        {zh}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="cbo-techs ds-wrap">
              {catalog.techs
                .filter((x) => !x.hidden)
                .map((opt) => {
                  const checked = draft.ecoTechs.includes(opt.techId);
                  return (
                    <button
                      key={opt.techId}
                      type="button"
                      className={`ds-row-sm cbo-chip${checked ? ' is-on' : ''}`}
                      disabled={!opt.available}
                      aria-pressed={checked}
                      onClick={() =>
                        updateDraft((d) => {
                          let techs = checked ? d.ecoTechs.filter((id) => id !== opt.techId) : [...d.ecoTechs, opt.techId];
                          if (!checked) for (const pre of TECH_PREREQS[opt.techId] ?? []) if (!techs.includes(pre)) techs.push(pre);
                          else techs = techs.filter((id) => !(TECH_DEPENDENTS[opt.techId] ?? []).includes(id));
                          return { ...d, ecoTechs: [...new Set(techs)].sort((a, b) => a - b) };
                        })
                      }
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

          {/* 2. 地图细节与维护 */}
          <div className="cbo-adv-sec ds-grid-sm">
            <div className="cbo-adv-sec-title ds-row-sm">
              <Icon name="map" />
              <h4>地图细节与维护</h4>
            </div>
            {showHerdChoice && (
              <div className="cbo-map-food-row ds-row-wrap">
                <span id="cbo-herd-label" className="cbo-map-food-label ds-field-label">
                  起始牲畜
                </span>
                <div className="sbx-seg is-compact" role="radiogroup" aria-labelledby="cbo-herd-label" onKeyDown={radioKeyboard}>
                  {herdPresets.map((preset) => {
                    const checked = (activeHerdPreset?.id ?? draft.herd) === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        tabIndex={checked ? 0 : -1}
                        className={checked ? 'is-on' : undefined}
                        onClick={() => updateDraft((d) => ({ ...d, herd: preset.id }), { autosolve: true })}
                      >
                        <span className="num nw">{preset.shortLabelZh}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="cbo-map-food-row ds-row-wrap">
              <span id="cbo-deer-label" className="cbo-map-food-label ds-field-label">
                推鹿数量
              </span>
              <div className="sbx-seg is-compact" role="radiogroup" aria-labelledby="cbo-deer-label" onKeyDown={radioKeyboard}>
                {([0, 2, 3] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={draft.deer === n}
                    tabIndex={draft.deer === n ? 0 : -1}
                    className={draft.deer === n ? 'is-on' : undefined}
                    onClick={() => updateDraft((d) => ({ ...d, deer: n }))}
                  >
                    <span className="num nw">{n} 鹿</span>
                  </button>
                ))}
              </div>
            </div>
            <TimelineSettings
              q={{ dist: draft.dist, house: draft.house }}
              noHouses={noHouses}
              noNeedZh="匈奴不需要"
              set={setTimelineSetting}
              mapCapability={mapCapability}
            />
            <button
              type="button"
              role="switch"
              aria-checked={draft.maintenance}
              className="cbo-switch ds-surface ds-row"
              onClick={() => updateDraft((d) => ({ ...d, maintenance: !d.maintenance }))}
            >
              <span className="tl-knob" aria-hidden /> 计入扩人口房屋与农田续种木耗
            </button>
          </div>

          {/* 3. 封建军事过渡（仅目标=城堡时可见） */}
          {draft.targetAge === 3 && (
            <div className="cbo-adv-sec">
              <FeudalTransitionCard
                civ={draft.civ}
                fam={core.fam}
                value={draft.feudalTransition}
                options={catalog.feudalTransitionUnits}
                onChange={(feudalTransition) => updateDraft((d) => ({ ...d, feudalTransition }))}
              />
            </div>
          )}

          {/* 4. 推演观察终点 */}
          <div className="cbo-adv-sec">
            <SandboxHorizonControl
              compact
              value={draft.horizonMin}
              targetAge={draft.targetAge}
              idPrefix="cbo-horizon"
              onChange={(next) => updateDraft((d) => ({ ...d, horizonMin: next }), { autosolve: true })}
              onInvalidChange={onHorizonInvalidChange}
              guardIntent={guardHorizonIntent}
            />
          </div>

          {/* 5. 市场策略（3 选预设） */}
          <div className="cbo-adv-sec">
            <MarketStrategyCard
              civ={draft.civ}
              targetAge={draft.targetAge}
              ecoTechs={draft.ecoTechs}
              hasCastleGoal={hasCastleGoal}
              market={draft.market}
              onChange={(market) => updateDraft((d) => ({ ...d, market }))}
            />
          </div>

          {/* 6. 外部骚扰预设（3 选） */}
          <div className="cbo-adv-sec ds-grid-sm" ref={harassAnchorRef}>
            <div className="cbo-adv-sec-title ds-row-sm">
              <Icon name="shield-half" />
              <h4>外部骚扰预设</h4>
            </div>
            <SandboxHarassmentPanel
              embedded
              events={draft.harassmentEvents}
              civ={draft.civ}
              walkTiles={draft.dist}
              siteDistances={siteDistances}
              mapGoldDefaults={mapGoldDefaults}
              onChange={(next) => updateDraft((d) => ({ ...d, harassmentEvents: next }), { autosolve: true })}
            />
          </div>
        </div>
      )}
    </section>
  );
}
