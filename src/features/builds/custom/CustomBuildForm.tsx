import { Fragment, useState, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { HarassmentMapGoldDefaults } from '../../../domain/buildHarassmentTypes';
import type { SiteDistances } from '../../../domain/buildSimPhysics';
import { unitTierOf } from '../../../domain/family';
import { AGE_SHORT_ZH, AGE_ZH } from '../../../domain/ratings';
import { cleanBuildingName } from '../../../domain/unitOrder';
import { BuildingIcon, CostView } from '../../../shared/ui/art';
import { AgePicker } from '../../../shared/ui/AgePicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import type { CustomBuildDraft, ProductionGoalRow } from './customBuildCodec';
import {
  buildingShortfalls,
  CUSTOM_EXTRA_PRODUCTION_LIMIT,
  CUSTOM_MILESTONE_LIMIT,
  fillBuildingShortfall,
  productionBuildingMax,
  type CustomBuildCatalog,
} from './customBuildCatalog';
import { CustomBuildAdvancedSection } from './CustomBuildAdvancedSection';
import { SandboxStartEditor } from './SandboxStartEditor';
import type { GoalValidationError, ResolvedOpeningState } from '../../../domain/customBuildPlanner';
import type { OpeningDecodeError } from './customBuildCodec';
import type { PlannerPreview } from './plannerAdapter';
import type { useSandboxStartFlow } from './useSandboxStartFlow';

type Update = (fn: (draft: CustomBuildDraft) => CustomBuildDraft, options?: { autosolve?: boolean; message?: string; debounceMs?: number }) => void;
type Preview = PlannerPreview;

const SECONDARY_BUILDING_IDS = new Set([103, 84, 209]);
const QUICK_PRODUCTION_SITES = [12, 87, 101, 82] as const;
const PRODUCTION_ROWS_FULL_REASON = '已达 3 条，移除一条后可再添加。停产村民不增加名额。';
const RES_SHORT = { food: '食', wood: '木', gold: '金', stone: '石' } as const;

const Stepper = ({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) => (
  <span className="cbo-stepper ds-surface" data-label={label}>
    <button type="button" aria-label={`${label}减少`} disabled={value <= min} onClick={() => onChange(value - 1)}>
      <Icon name="minus" />
    </button>
    <span className="num nw">{value}</span>
    <button type="button" aria-label={`${label}增加`} disabled={value >= max} onClick={() => onChange(value + 1)}>
      <Icon name="plus" />
    </button>
  </span>
);
const buildingCount = (draft: CustomBuildDraft, id: number) => draft.buildings.find((x) => x.buildingId === id)?.count ?? 0;
const fmtRate = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/u, '').replace(/\.$/u, ''));
const spendParts = (spend: { food: number; wood: number; gold: number; stone: number }) =>
  (Object.entries(RES_SHORT) as [keyof typeof RES_SHORT, string][]).filter(([res]) => spend[res] > 0.004).map(([res, zh]) => `${fmtRate(spend[res])} ${zh}/分`);
const SpendParts = ({ spend }: { spend: { food: number; wood: number; gold: number; stone: number } }) => (
  <>
    {spendParts(spend).map((part, index) => (
      <Fragment key={part}>
        {index > 0 ? ' ' : ''}
        <span className="num nw">{part}</span>
      </Fragment>
    ))}
  </>
);

/** 初始情况与目标情况两段配置；求解输入协议不变，展示与纠错在表单层收敛。 */
export function CustomBuildForm({
  draft,
  opening,
  openingDecodeError,
  startFlow,
  suppressStartAlert = false,
  catalog,
  core,
  preview,
  isNomadTrial = false,
  bfValidationError = null,
  onFocusGoalAnchor,
  onAdoptNomadStart,
  environment,
  mapSelector,
  onOpenSummary,
  siteDistances,
  mapGoldDefaults,
  harassmentRevealSignal,
  updateDraft,
  setTimelineSetting,
  onHorizonInvalidChange,
}: {
  draft: CustomBuildDraft;
  opening: ResolvedOpeningState;
  openingDecodeError: OpeningDecodeError | null;
  startFlow: ReturnType<typeof useSandboxStartFlow>;
  suppressStartAlert?: boolean;
  catalog: CustomBuildCatalog;
  core: Core;
  preview: Preview;
  isNomadTrial?: boolean;
  bfValidationError?: GoalValidationError | null;
  onFocusGoalAnchor?: (anchor: NonNullable<GoalValidationError['focusAnchor']>) => void;
  onAdoptNomadStart?: () => void;
  environment?: ReactNode;
  mapSelector?: ReactNode;
  onOpenSummary?: () => void;
  siteDistances?: Partial<SiteDistances>;
  mapGoldDefaults?: HarassmentMapGoldDefaults;
  harassmentRevealSignal: number;
  updateDraft: Update;
  setTimelineSetting: (key: string, value: string | null) => void;
  onHorizonInvalidChange: (invalid: boolean) => void;
}) {
  const totalBuildings = draft.buildings.reduce((s, x) => s + x.count, 0);
  const focusRow = (index: number) => {
    requestAnimationFrame(() => document.getElementById(`cbo-prod-unit-${index}`)?.focus());
  };
  const focusAdd = () => {
    requestAnimationFrame(() => document.getElementById('cbo-add-production')?.focus());
  };
  const setRow = (index: number, patch: Partial<ProductionGoalRow>, message?: string) =>
    updateDraft((d) => ({ ...d, militaryProduction: d.militaryProduction.map((x, i) => (i === index ? { ...x, ...patch } : x)) }), { message });
  const usedKeys = new Set(draft.militaryProduction.map((x) => `${x.unitId}@${x.buildingId}`));
  const firstUnusedChoice = (buildingId?: number) => {
    for (const opt of catalog.units) {
      for (const site of opt.sites) {
        if (buildingId !== undefined && site !== buildingId) continue;
        if (!usedKeys.has(`${opt.unitId}@${site}`)) return { unitId: opt.unitId, buildingId: site };
      }
    }
    return null;
  };
  const addRow = (buildingId?: number) => {
    const choice = firstUnusedChoice(buildingId);
    if (!choice || draft.militaryProduction.length >= CUSTOM_EXTRA_PRODUCTION_LIMIT) return;
    const nextIndex = draft.militaryProduction.length;
    updateDraft((d) => {
      if (d.militaryProduction.length >= CUSTOM_EXTRA_PRODUCTION_LIMIT) return d;
      const current = new Set(d.militaryProduction.map((x) => `${x.unitId}@${x.buildingId}`));
      return current.has(`${choice.unitId}@${choice.buildingId}`)
        ? d
        : { ...d, militaryProduction: [...d.militaryProduction, { ...choice, count: 1 }] };
    });
    focusRow(nextIndex);
  };

  const tcCap = Math.min(3, 1 + buildingCount(draft, 109));
  const shortfalls = buildingShortfalls(draft);
  const prodUnitOptions: UnitOptionItem[] = catalog.units.flatMap((opt) =>
    opt.siteOptions.map((site) => {
      const bldgZh = cleanBuildingName(core.buildingById[site.buildingId]?.zh ?? `建筑 ${site.buildingId}`);
      return {
        value: `${opt.unitId}:${site.buildingId}`,
        unitId: opt.unitId,
        zh: opt.zh,
        en: opt.unit.en,
        pic: opt.unit.pic,
        tier: unitTierOf(opt.unitId, core.fam),
        siteBadge: bldgZh,
        optionMeta: opt.unit.en,
        py: opt.unit.py,
        pyi: opt.unit.pyi,
        keywords: [bldgZh, site.label],
      };
    }),
  );
  const lineFor = (unitId: number, buildingId: number) =>
    preview.mode === 'plan' && preview.ok
      ? preview.steady.productionLines.find((line) => line.unitId === unitId && line.buildingId === buildingId)
      : undefined;
  const villagerLine = lineFor(83, 109);

  const secondaryBuildings = draft.targetAge >= 3 ? catalog.buildings.filter((x) => SECONDARY_BUILDING_IDS.has(x.buildingId)) : [];
  const primaryBuildings = draft.targetAge >= 3 ? catalog.buildings.filter((x) => !SECONDARY_BUILDING_IDS.has(x.buildingId)) : catalog.buildings;
  const selectedSecondaryCount = secondaryBuildings.reduce((sum, x) => sum + buildingCount(draft, x.buildingId), 0);
  const [moreBldOpen, setMoreBldOpen] = useState(() => selectedSecondaryCount > 0);
  const [prevSecCount, setPrevSecCount] = useState(selectedSecondaryCount);
  if (selectedSecondaryCount !== prevSecCount) {
    setPrevSecCount(selectedSecondaryCount);
    if (selectedSecondaryCount > 0 && !moreBldOpen) setMoreBldOpen(true);
  }

  const setBuilding = (id: number, count: number) =>
    updateDraft((d) => {
      const rows = d.buildings.filter((x) => x.buildingId !== id);
      if (count > 0) rows.push({ buildingId: id, count });
      rows.sort((a, b) => a.buildingId - b.buildingId);
      return { ...d, buildings: rows };
    });

  const renderBuildingCard = (opt: CustomBuildCatalog['buildings'][number]) => {
    const count = buildingCount(draft, opt.buildingId);
    return (
      <div className={`cbo-building-row${count > 0 ? ' is-selected' : ''}`} key={opt.buildingId}>
        <span className="cbo-entity ds-row-sm">
          <BuildingIcon b={opt.building} />
          <span className="cbo-entity-info">
            <span className="cbo-entity-name">{opt.buildingId === 109 ? '额外城镇中心' : opt.zh}</span>
            <small>
              <CostView c={opt.building.cost} />
            </small>
            {opt.buildingId === 109 && draft.civ === 'Britons' && draft.targetAge >= 3 && (
              <span className="cbo-civ-tag num nw" data-testid="cbo-britons-tc-tag">
                不列颠 137.5 木 + 100 石
              </span>
            )}
            {opt.buildingId === 109 && draft.civ === 'Cumans' && draft.targetAge === 2 && (
              <span className="cbo-civ-tag num nw" data-testid="cbo-cumans-feudal-tc-tag">
                库曼封建上限 1 座 · 270 秒单人
              </span>
            )}
          </span>
        </span>
        <Stepper
          label={`${opt.buildingId === 109 ? '额外城镇中心' : opt.zh}数量`}
          value={count}
          min={0}
          max={Math.min(opt.max, count + Math.max(0, CUSTOM_MILESTONE_LIMIT - totalBuildings))}
          onChange={(n) => setBuilding(opt.buildingId, n)}
        />
      </div>
    );
  };

  const quickReason = (buildingId: number) => {
    if (draft.militaryProduction.length >= CUSTOM_EXTRA_PRODUCTION_LIMIT) return PRODUCTION_ROWS_FULL_REASON;
    if ([82, 1251].includes(buildingId) && draft.targetAge < 3) return '需城堡时代';
    if (!catalog.units.some((opt) => opt.sites.includes(buildingId))) return '当前不可用';
    if (!firstUnusedChoice(buildingId)) return '已选完';
    return null;
  };
  const addDisabledReason =
    draft.militaryProduction.length >= CUSTOM_EXTRA_PRODUCTION_LIMIT
      ? PRODUCTION_ROWS_FULL_REASON
      : catalog.units.length === 0 || !firstUnusedChoice()
        ? '当前不可用'
        : null;
  const toggleVillagers = () => {
    if (draft.militaryProduction.length === 0) return;
    updateDraft((d) => ({ ...d, tcVillagers: d.tcVillagers > 0 ? 0 : 1 }));
  };

  return (
    <div id="cbo-form-top" className="cbo-form ds-grid" aria-label="自定义目标配置">
      <section className="cbo-card cbo-config-section cbo-initial-section" aria-labelledby="cbo-initial-title">
        <div className="cbo-card-head ds-row-wrap">
          <span className="cbo-step-no" aria-hidden="true">1</span>
          <div className="cbo-section-title">
            <h3 id="cbo-initial-title">初始情况</h3>
            <p>开局时已有的单位、建筑和库存</p>
          </div>
          <span className="cbo-standard-pill" data-testid="cbo-opening-title-pill">{opening.displayTitleZh}</span>
        </div>
        {environment}
        {mapSelector}
        <SandboxStartEditor
          draft={draft}
          opening={opening}
          openingDecodeError={openingDecodeError}
          core={core}
          flow={startFlow}
          suppressAlert={suppressStartAlert}
          onAdoptNomadStart={onAdoptNomadStart}
          onGoAutoHouses={() => {
            const adv = document.querySelector<HTMLDetailsElement>('.cbo-advanced');
            if (adv) adv.open = true;
            requestAnimationFrame(() => {
              const sw = document.querySelector<HTMLElement>('.cbo-advanced [role="switch"]');
              sw?.scrollIntoView({ block: 'center' });
              sw?.focus({ preventScroll: true });
            });
          }}
        />
      </section>
      <section className="cbo-card cbo-config-section cbo-goal-section" aria-labelledby="cbo-goal-title">
        <div className="cbo-card-head ds-row-wrap">
          <span className="cbo-step-no" aria-hidden="true">2</span>
          <div className="cbo-section-title">
            <h3 id="cbo-goal-title">目标情况</h3>
            <p>选择目标时代、持续生产的单位和需要的建筑</p>
          </div>
          {isNomadTrial && (
            <span className="cbo-goal-draft-pill nw" data-testid="cbo-goal-draft-only">
              仅保留草稿
            </span>
          )}
        </div>

        {bfValidationError && (
          <div className="cbo-start-notice is-bad" role="status" data-testid="bf-goal-validation-notice">
            <Icon name="circle-alert" />
            <div className="cbo-start-notice-body">
              <strong>{bfValidationError.headlineZh ?? '目标与当前地图不符'}</strong>
              <p>{bfValidationError.messageZh}</p>
              {bfValidationError.focusAnchor && onFocusGoalAnchor && (
                <div className="cbo-start-notice-actions">
                  <button
                    type="button"
                    className="cbo-start-notice-btn is-primary nw"
                    data-testid="bf-goal-focus-btn"
                    onClick={() => onFocusGoalAnchor(bfValidationError.focusAnchor!)}
                  >
                    修改目标
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {onOpenSummary && preview.mode === 'plan' && preview.ok && (
          <button type="button" className="cbo-inline-summary" data-testid="cbo-inline-summary-open" onClick={onOpenSummary}>
            查看起点与目标 · <span className="num nw">{preview.steady.requiredTotalVillagers} 人</span>
          </button>
        )}

        <div className="cbo-goal-block">
          <h4 id="cbo-age-title" tabIndex={-1}>目标时代</h4>
          <AgePicker
            variant="inline"
            inlineStyle="chips"
            className="cbo-age-seg"
            label="目标时代"
            value={String(draft.targetAge)}
            options={([2, 3, 4] as const).map((age) => ({
              value: String(age),
              age,
              label: (
                <>
                  {AGE_SHORT_ZH[age]}
                  <span className="cbo-age-suffix">时代</span>
                </>
              ),
              ariaLabel: AGE_ZH[age],
            }))}
            onChange={(v) => updateDraft((d) => ({ ...d, targetAge: Number(v) as 2 | 3 | 4 }))}
          />
        </div>

        <div className="cbo-goal-block" aria-labelledby="cbo-prod-title">
          <div className="cbo-subhead ds-row-wrap-between">
            <h4 id="cbo-prod-title">持续生产</h4>
            <span className="note num nw">其他目标 {draft.militaryProduction.length}/3 · 产民另计</span>
          </div>

          <div className="cbo-prod-row is-tc">
            <span className="cbo-entity ds-row-sm">
              {core.buildingById[109] ? <BuildingIcon b={core.buildingById[109]!} /> : null}
              <span className="cbo-entity-info">
                <span className="cbo-entity-name">城镇中心 · 村民</span>
              </span>
            </span>
            <Stepper
              label="城镇中心产民数量"
              value={draft.tcVillagers}
              min={draft.militaryProduction.length ? 0 : 1}
              max={tcCap}
              onChange={(c) => updateDraft((d) => ({ ...d, tcVillagers: c }))}
            />
            <button
              type="button"
              role="switch"
              aria-checked={draft.tcVillagers > 0}
              className="cbo-switch cbo-tc-switch ds-surface ds-row"
              disabled={draft.militaryProduction.length === 0}
              aria-describedby="cbo-tc-switch-note"
              onClick={toggleVillagers}
            >
              <span className="tl-knob" aria-hidden="true" />
              <span>{draft.tcVillagers > 0 ? '达成目标后继续出村民' : '达标后停产'}</span>
            </button>
            <span className="cbo-prod-metrics" data-testid="cbo-tc-production-metrics">
              {villagerLine ? (
                <>
                  <strong className="num nw">{fmtRate(villagerLine.perMinute)} 人/分</strong>
                  <small><SpendParts spend={villagerLine.spendPerMin} /></small>
                </>
              ) : (
                <small>达标后停产</small>
              )}
            </span>
          </div>
          <p className="cbo-tc-note ds-muted-xs" id="cbo-tc-switch-note">
            停产只影响达标后，达标前照常发展。
            {draft.militaryProduction.length === 0 && ' 至少保留一条生产线。添加其他目标后可停产村民。'}
            {draft.tcVillagers === 0 && draft.militaryProduction.length > 0 && ' 当前达标后停产。'}
          </p>

          {draft.militaryProduction.map((row, index) => {
            const unit = core.unitById[row.unitId];
            const building = core.buildingById[row.buildingId];
            const bldgZh = cleanBuildingName(building?.zh ?? `建筑 ${row.buildingId}`);
            const line = lineFor(row.unitId, row.buildingId);
            return (
              <div className="cbo-prod-row is-military" key={`${row.unitId}-${row.buildingId}-${index}`}>
                <span className="cbo-entity cbo-prod-site ds-row-sm">
                  {building ? <BuildingIcon b={building} /> : null}
                  <span className="cbo-entity-name">{bldgZh}</span>
                </span>
                <Stepper
                  label={`第 ${index + 1} 行${bldgZh}${unit?.zh ?? ''}生产数量`}
                  value={row.count}
                  min={1}
                  max={productionBuildingMax(row.buildingId)}
                  onChange={(count) => setRow(index, { count })}
                />
                <Icon name="arrow-right" className="ic cbo-prod-arrow" />
                <UnitOptionPicker
                  id={`cbo-prod-unit-${index}`}
                  className="cbo-prod-picker"
                  label={`第 ${index + 1} 行${bldgZh}生产单位`}
                  value={`${row.unitId}:${row.buildingId}`}
                  options={prodUnitOptions}
                  searchable
                  searchPlaceholder="搜索单位或训练建筑（中/英/拼音）"
                  fallback={{
                    zh: unit?.zh ?? `单位 ${row.unitId}`,
                    pic: unit?.pic ?? null,
                    tier: unitTierOf(row.unitId, core.fam),
                    siteBadge: bldgZh,
                    unknown: !unit,
                  }}
                  onChange={(v) => {
                    const [unitId, nextBuildingId] = v.split(':').map(Number);
                    const duplicate = draft.militaryProduction.some((x, i) => i !== index && x.unitId === unitId && x.buildingId === nextBuildingId);
                    if (duplicate) {
                      updateDraft((d) => d, { message: '该单位与产地组合已选择，不能重复添加。' });
                      return;
                    }
                    const nextCount = Math.min(row.count, productionBuildingMax(nextBuildingId!));
                    const clamped = nextCount !== row.count ? `已将${cleanBuildingName(core.buildingById[nextBuildingId!]?.zh ?? `建筑 ${nextBuildingId}`)}生产数量调整为 ${nextCount} 座。` : undefined;
                    setRow(index, { unitId, buildingId: nextBuildingId, count: nextCount }, clamped);
                  }}
                />
                <span className="cbo-prod-metrics">
                  {line ? (
                    <>
                      <strong className="num nw">{fmtRate(line.perMinute)} 个/分</strong>
                      {line.batchesPerMinute !== line.perMinute && <small className="num nw">{fmtRate(line.batchesPerMinute)} 批/分</small>}
                      <small><SpendParts spend={line.spendPerMin} /></small>
                    </>
                  ) : (
                    <small>暂无法估算</small>
                  )}
                </span>
                <button
                  type="button"
                  className="cbo-icon-btn"
                  aria-label={`移除第 ${index + 1} 行${bldgZh}${unit?.zh ?? `单位 ${row.unitId}`}生产目标`}
                  onClick={() => {
                    updateDraft((d) => ({ ...d, militaryProduction: d.militaryProduction.filter((_, i) => i !== index) }));
                    if (draft.militaryProduction.length <= 1 || index === draft.militaryProduction.length - 1) focusAdd();
                    else focusRow(index);
                  }}
                >
                  <Icon name="x" />
                </button>
              </div>
            );
          })}

          {shortfalls.map((x) => {
            const name = core.buildingById[x.buildingId]?.zh ?? `建筑 ${x.buildingId}`;
            const fill = fillBuildingShortfall(draft, x.buildingId, name);
            const manual = catalog.buildings.some((b) => b.buildingId === x.buildingId);
            return (
              <div className="cbo-fill ds-grid-sm" key={x.buildingId}>
                <span>
                  持续训练需 <span className="num nw">{x.needed} 座{name}</span>，手选 <span className="num nw">{x.selected} 座</span>，差{' '}
                  <span className="num nw">{x.missing} 座</span>。未补足也会按生产需求推演。
                </span>
                {manual ? (
                  <button
                    type="button"
                    disabled={!fill.draft}
                    title={fill.error ?? undefined}
                    onClick={() => {
                      if (!fill.draft) return;
                      updateDraft(() => fill.draft!, { message: '已按建筑一键补足。' });
                      focusRow(Math.max(0, draft.militaryProduction.findIndex((row) => row.buildingId === x.buildingId)));
                    }}
                  >
                    一键补足至 <span className="num nw">{x.needed} 座{name}</span>
                  </button>
                ) : (
                  <span className="cbo-inline-error">此产地不在手选建筑中，按生产需求推演。</span>
                )}
                {fill.error && <span className="cbo-inline-error">{fill.error}</span>}
              </div>
            );
          })}

          <div className="cbo-quick-add" aria-label="快捷添加产兵目标">
            {QUICK_PRODUCTION_SITES.map((buildingId) => {
              const reason = quickReason(buildingId);
              const label = core.buildingById[buildingId]?.zh ?? `建筑 ${buildingId}`;
              return (
                <button
                  type="button"
                  className="cbo-add cbo-quick-add-btn"
                  data-testid={`cbo-quick-add-${buildingId}`}
                  key={buildingId}
                  disabled={Boolean(reason)}
                  title={reason ?? undefined}
                  onClick={() => addRow(buildingId)}
                >
                  <Icon name="plus" /> {label}
                  {reason && reason !== PRODUCTION_ROWS_FULL_REASON ? <small className="nw">{reason}</small> : null}
                </button>
              );
            })}
            <button
              type="button"
              id="cbo-add-production"
              className="cbo-add is-main"
              disabled={Boolean(addDisabledReason)}
              title={addDisabledReason ?? undefined}
              onClick={() => addRow()}
            >
              <Icon name="plus" /> 添加产兵目标
            </button>
          </div>
          {(addDisabledReason || QUICK_PRODUCTION_SITES.some((id) => quickReason(id))) && (
            <p className="cbo-quick-reason ds-muted-xs">{addDisabledReason ?? QUICK_PRODUCTION_SITES.map((id) => quickReason(id)).find(Boolean)}</p>
          )}
        </div>

        <div className="cbo-goal-block" aria-labelledby="cbo-buildings-title">
          <div className="cbo-subhead ds-row-wrap-between">
            <h4 id="cbo-buildings-title">其他目标建筑</h4>
            <span className="sbx-pill num nw">手选 {totalBuildings}/{CUSTOM_MILESTONE_LIMIT} 座</span>
          </div>
          {draft.civ === 'Khmer' && <p className="note">高棉升时代免前置建筑，无需额外补建封建或城堡过渡建筑。</p>}
          {totalBuildings >= CUSTOM_MILESTONE_LIMIT && <p className="cbo-inline-error">最多选择 6 座落地建筑</p>}
          {draft.targetAge === 2 && draft.civ !== 'Cumans' && (
            <p className="cbo-feudal-tc-note ds-text2-xs" data-testid="cbo-non-cumans-feudal-tc-note">
              封建时代仅库曼可额外建造 <span className="num nw">1 座</span>城镇中心（其余文明须至城堡时代解锁）。
            </p>
          )}
          <div className="cbo-building-grid">{primaryBuildings.map(renderBuildingCard)}</div>
          {secondaryBuildings.length > 0 && (
            <details className="cbo-more-buildings" open={moreBldOpen} onToggle={(e) => setMoreBldOpen(e.currentTarget.open)}>
              <summary>
                <span>更多建筑（铁匠铺 / 市场 / 大学）</span>
                {selectedSecondaryCount > 0 && <span className="sbx-pill num nw">已选 {selectedSecondaryCount} 座</span>}
                <span className="cbo-more-buildings-note">升时代前置按需补建</span>
                <Icon name="chevron-down" className="ic sbx-fold-chevron" />
              </summary>
              <div className="cbo-building-grid">{secondaryBuildings.map(renderBuildingCard)}</div>
            </details>
          )}
          <p className="cbo-building-note ds-muted-xs">
            手选与生产所需取较多者，升时代前置按需补建。{draft.civ === 'Huns' ? '匈奴无需造房。' : draft.house ? '已开启自动造房。' : '已关闭自动造房。'}
          </p>
        </div>
      </section>

      <CustomBuildAdvancedSection
        draft={draft}
        catalog={catalog}
        core={core}
        siteDistances={siteDistances}
        mapGoldDefaults={mapGoldDefaults}
        harassmentRevealSignal={harassmentRevealSignal}
        updateDraft={updateDraft}
        setTimelineSetting={setTimelineSetting}
        onHorizonInvalidChange={onHorizonInvalidChange}
      />
    </div>
  );
}
