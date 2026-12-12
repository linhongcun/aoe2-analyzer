import { useState } from 'react';
import type { Core } from '../../../data';
import type { HarassmentMapGoldDefaults } from '../../../domain/buildHarassmentTypes';
import type { SiteDistances } from '../../../domain/buildSimPhysics';
import { unitTierOf } from '../../../domain/family';
import { AGE_SHORT_ZH, AGE_ZH } from '../../../domain/ratings';
import { cleanBuildingName } from '../../../domain/unitOrder';
import { BuildingIcon, CostView, UnitIcon } from '../../../shared/ui/art';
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

type Update = (fn: (draft: CustomBuildDraft) => CustomBuildDraft, options?: { autosolve?: boolean; message?: string; debounceMs?: number }) => void;

const SECONDARY_BUILDING_IDS = new Set([103, 84, 209]);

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

/** 自由推演核心 3 项（目标时代 / 持续产兵 / 关键落地建筑）+ 单一默认折叠高级设置（issue 2004）。 */
export function CustomBuildForm({
  draft,
  catalog,
  core,
  siteDistances,
  mapGoldDefaults,
  harassmentRevealSignal,
  updateDraft,
  setTimelineSetting,
  onHorizonInvalidChange,
}: {
  draft: CustomBuildDraft;
  catalog: CustomBuildCatalog;
  core: Core;
  siteDistances?: Partial<SiteDistances>;
  mapGoldDefaults?: HarassmentMapGoldDefaults;
  harassmentRevealSignal: number;
  updateDraft: Update;
  setTimelineSetting: (key: string, value: string | null) => void;
  onHorizonInvalidChange: (invalid: boolean) => void;
}) {
  const totalBuildings = draft.buildings.reduce((s, x) => s + x.count, 0);
  const setBuilding = (id: number, count: number) =>
    updateDraft((d) => {
      const rows = d.buildings.filter((x) => x.buildingId !== id);
      if (count > 0) rows.push({ buildingId: id, count });
      rows.sort((a, b) => a.buildingId - b.buildingId);
      return { ...d, buildings: rows };
    });
  const setRow = (index: number, patch: Partial<ProductionGoalRow>) =>
    updateDraft((d) => ({ ...d, militaryProduction: d.militaryProduction.map((x, i) => (i === index ? { ...x, ...patch } : x)) }));
  const addRow = () =>
    updateDraft((d) => {
      if (d.militaryProduction.length >= CUSTOM_EXTRA_PRODUCTION_LIMIT) return d;
      const used = new Set(d.militaryProduction.map((x) => `${x.unitId}@${x.buildingId}`));
      for (const opt of catalog.units) {
        const site = opt.sites.find((s) => !used.has(`${opt.unitId}@${s}`));
        if (site !== undefined) return { ...d, militaryProduction: [...d.militaryProduction, { unitId: opt.unitId, buildingId: site, count: 1 }] };
      }
      return d;
    });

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

  const secondaryBuildings = draft.targetAge >= 3 ? catalog.buildings.filter((x) => SECONDARY_BUILDING_IDS.has(x.buildingId)) : [];
  const primaryBuildings = draft.targetAge >= 3 ? catalog.buildings.filter((x) => !SECONDARY_BUILDING_IDS.has(x.buildingId)) : catalog.buildings;
  const selectedSecondaryCount = secondaryBuildings.reduce((sum, x) => sum + buildingCount(draft, x.buildingId), 0);
  const [moreBldOpen, setMoreBldOpen] = useState(() => selectedSecondaryCount > 0);
  const [prevSecCount, setPrevSecCount] = useState(selectedSecondaryCount);
  if (selectedSecondaryCount !== prevSecCount) {
    setPrevSecCount(selectedSecondaryCount);
    if (selectedSecondaryCount > 0 && !moreBldOpen) setMoreBldOpen(true);
  }

  const renderBuildingCard = (opt: CustomBuildCatalog['buildings'][number]) => {
    const count = buildingCount(draft, opt.buildingId);
    return (
      <div className="cbo-building-row" key={opt.buildingId}>
        <span className="cbo-entity ds-row-sm">
          <BuildingIcon b={opt.building} />
          <span className="cbo-entity-info">
            <span className="cbo-entity-name">{opt.zh}</span>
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
          label={`${opt.zh}数量`}
          value={count}
          min={0}
          max={Math.min(opt.max, count + Math.max(0, CUSTOM_MILESTONE_LIMIT - totalBuildings))}
          onChange={(n) => setBuilding(opt.buildingId, n)}
        />
      </div>
    );
  };

  return (
    <div id="cbo-form-top" className="cbo-form ds-grid" aria-label="自定义目标配置">
      {/* 核心 1：目标时代 */}
      <section className="cbo-card cbo-card-compact" aria-labelledby="cbo-age-title">
        <div className="cbo-card-head ds-row-wrap">
          <span className="cbo-step-no" aria-hidden="true">1</span>
          <h3 id="cbo-age-title" tabIndex={-1}>目标时代</h3>
        </div>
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
      </section>

      {/* 核心 2：持续产兵 */}
      <section className="cbo-card cbo-card-compact" aria-labelledby="cbo-prod-title">
        <div className="cbo-card-head ds-row-wrap">
          <span className="cbo-step-no" aria-hidden="true">2</span>
          <h3 id="cbo-prod-title">持续产兵</h3>
          <span className="note">决定落地分民配比</span>
        </div>
        <div className="cbo-prod-row is-tc">
          <span className="cbo-entity ds-row-sm">
            <UnitIcon u={core.unitById[83]!} /> 城镇中心 · 村民
          </span>
          <Stepper
            label="城镇中心产民数量"
            value={draft.tcVillagers}
            min={draft.militaryProduction.length ? 0 : 1}
            max={tcCap}
            onChange={(c) => updateDraft((d) => ({ ...d, tcVillagers: c }))}
          />
        </div>
        {draft.militaryProduction.map((row, index) => {
          const unit = core.unitById[row.unitId];
          const bldgZh = cleanBuildingName(core.buildingById[row.buildingId]?.zh ?? `建筑 ${row.buildingId}`);
          return (
            <div className="cbo-prod-row" key={index}>
              <UnitOptionPicker
                id={`cbo-prod-unit-${index}`}
                className="cbo-prod-picker"
                label={`产兵目标 ${index + 1}`}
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
                  const [unitId, buildingId] = v.split(':').map(Number);
                  setRow(index, { unitId, buildingId, count: Math.min(row.count, productionBuildingMax(buildingId!)) });
                }}
              />
              <Stepper
                label="产兵建筑数量"
                value={row.count}
                min={1}
                max={productionBuildingMax(row.buildingId)}
                onChange={(count) => setRow(index, { count })}
              />
              <button
                type="button"
                className="cbo-icon-btn"
                aria-label={`移除产兵目标 ${index + 1}`}
                onClick={() => updateDraft((d) => ({ ...d, militaryProduction: d.militaryProduction.filter((_, i) => i !== index) }))}
              >
                <Icon name="x" />
              </button>
            </div>
          );
        })}
        {shortfalls.map((x) => {
          const name = core.buildingById[x.buildingId]?.zh ?? `建筑 ${x.buildingId}`;
          const fill = fillBuildingShortfall(draft, x.buildingId, name);
          return (
            <div className="cbo-fill ds-grid-sm" key={x.buildingId}>
              <span>
                持续训练需 <span className="num nw">{x.needed} 座{name}</span>，当前落地建筑不足。
              </span>
              <button type="button" disabled={!fill.draft} title={fill.error ?? undefined} onClick={() => fill.draft && updateDraft(() => fill.draft!)}>
                一键补足至 <span className="num nw">{x.needed} 座{name}</span>
              </button>
              {fill.error && <span className="cbo-inline-error">{fill.error}</span>}
            </div>
          );
        })}
        <button
          type="button"
          className="cbo-add"
          disabled={draft.militaryProduction.length >= CUSTOM_EXTRA_PRODUCTION_LIMIT || catalog.units.length === 0}
          onClick={addRow}
        >
          <Icon name="plus" /> 添加产兵目标（<span className="num nw">{draft.militaryProduction.length}/3</span>）
        </button>
      </section>

      {/* 核心 3：关键落地建筑 */}
      <section className="cbo-card cbo-card-compact" aria-labelledby="cbo-buildings-title">
        <div className="cbo-card-head ds-row-wrap">
          <span className="cbo-step-no" aria-hidden="true">3</span>
          <h3 id="cbo-buildings-title">关键落地建筑</h3>
          <span className="sbx-pill num nw">
            已选 {totalBuildings}/{CUSTOM_MILESTONE_LIMIT} 座
          </span>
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
          <details
            className="cbo-more-buildings"
            open={moreBldOpen}
            onToggle={(e) => setMoreBldOpen(e.currentTarget.open)}
          >
            <summary>
              <span>更多建筑（铁匠铺 / 市场 / 大学）</span>
              {selectedSecondaryCount > 0 && <span className="sbx-pill num nw">已选 {selectedSecondaryCount} 座</span>}
              <span className="cbo-more-buildings-note">升时代前置由引擎自动补齐</span>
              <Icon name="chevron-down" className="ic sbx-fold-chevron" />
            </summary>
            <div className="cbo-building-grid">{secondaryBuildings.map(renderBuildingCard)}</div>
          </details>
        )}
      </section>

      {/* 单一默认折叠高级设置 */}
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
