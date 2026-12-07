import type { Core } from '../../../data';
import { getMapPhysicalModel } from '../../../data/mapModels';
import { BUILD_MAP_TIER_LABELS, mapNominalMineCaps, resolveBuildMapEnv } from '../../../domain/buildMapEnv';
import { unitTierOf } from '../../../domain/family';
import { getMapHerdPresets, hasMapHerdChoice, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { projectMapToNaturalFoodConfig } from '../../../domain/mapModel';
import { AGE_SHORT_ZH, AGE_ZH } from '../../../domain/ratings';
import { cleanBuildingName } from '../../../domain/unitOrder';
import { BuildingIcon, CostView, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { AgePicker } from '../../../shared/ui/AgePicker';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { UnitOptionPicker, type UnitOptionFallback, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import { TimelineSettings } from '../TimelineSettings';
import type { CustomBuildDraft, ProductionGoalRow } from './customBuildCodec';
import type { MarketDraftLimitCheck } from './customBuildCodecAdvanced';
import {
  buildingShortfalls,
  CUSTOM_EXTRA_PRODUCTION_LIMIT,
  CUSTOM_MILESTONE_LIMIT,
  fillBuildingShortfall,
  productionBuildingMax,
  type CustomBuildCatalog,
} from './customBuildCatalog';
import { FeudalTransitionCard } from './FeudalTransitionCard';
import { MarketStrategyCard } from './MarketStrategyCard';
import { SandboxHorizonControl } from './SandboxHorizonControl';

type Update = (fn: (draft: CustomBuildDraft) => CustomBuildDraft, options?: { autosolve?: boolean; message?: string; debounceMs?: number }) => void;
const TECH_PREREQS: Record<number, number[]> = { 203: [202], 221: [202, 203], 13: [14], 12: [14, 13], 182: [55], 279: [278], 249: [213] };
const TECH_DEPENDENTS: Record<number, number[]> = { 202: [203, 221], 203: [221], 14: [13, 12], 13: [12], 55: [182], 278: [279], 213: [249] };
const TECH_HINT: Record<number, string> = { 12: '不计耗尽', 15: '市场15%', 506: '市场10%·需城堡' };
const LOOM = [
  ['none', '不开'],
  ['dark', '黑暗末期'],
  ['feudal', '封建'],
] as const;

function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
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
}

function buildingCount(draft: CustomBuildDraft, id: number) {
  return draft.buildings.find((x) => x.buildingId === id)?.count ?? 0;
}

/** 5 张模块化目标配置小卡。 */
export function CustomBuildForm({
  draft,
  catalog,
  core,
  marketLimit,
  updateDraft,
  setTimelineSetting,
  onHorizonInvalidChange,
}: {
  draft: CustomBuildDraft;
  catalog: CustomBuildCatalog;
  core: Core;
  marketLimit: MarketDraftLimitCheck;
  updateDraft: Update;
  setTimelineSetting: (key: string, value: string | null) => void;
  onHorizonInvalidChange?: (invalid: boolean) => void;
}) {
  const totalBuildings = draft.buildings.reduce((s, x) => s + x.count, 0);
  const noHouses = draft.civ === 'Huns';
  const setBuilding = (id: number, count: number) =>
    updateDraft((d) => {
      const rows = d.buildings.filter((x) => x.buildingId !== id);
      if (count > 0) rows.push({ buildingId: id, count });
      rows.sort((a, b) => a.buildingId - b.buildingId);
      return { ...d, buildings: rows };
    });
  const setTc = (count: number) => updateDraft((d) => ({ ...d, tcVillagers: count }));
  const setRow = (index: number, patch: Partial<ProductionGoalRow>) =>
    updateDraft((d) => ({ ...d, militaryProduction: d.militaryProduction.map((x, i) => (i === index ? { ...x, ...patch } : x)) }));
  const addRow = () =>
    updateDraft((d) => {
      if (d.militaryProduction.length >= CUSTOM_EXTRA_PRODUCTION_LIMIT) return d;
      const used = new Set(d.militaryProduction.map((x) => `${x.unitId}@${x.buildingId}`));
      let picked: { unitId: number; buildingId: number } | null = null;
      for (const opt of catalog.units) {
        for (const site of opt.sites) {
          if (!used.has(`${opt.unitId}@${site}`)) {
            picked = { unitId: opt.unitId, buildingId: site };
            break;
          }
        }
        if (picked) break;
      }
      if (!picked) return d;
      return { ...d, militaryProduction: [...d.militaryProduction, { ...picked, count: 1 }] };
    });
  const removeRow = (index: number) => updateDraft((d) => ({ ...d, militaryProduction: d.militaryProduction.filter((_, i) => i !== index) }));
  const extraTc = buildingCount(draft, 109);
  const tcCap = Math.min(3, 1 + extraTc);
  const hasCastleGoal =
    draft.buildings.some((x) => x.buildingId === 82 || x.buildingId === 1251) ||
    draft.militaryProduction.some((x) => x.buildingId === 82 || x.buildingId === 1251);
  const shortfalls = buildingShortfalls(draft);
  const walkLabel = draft.dist === 2 ? '近 2 格' : draft.dist === 4 ? '中 4 格' : draft.dist === 7 ? '远 7 格' : `${draft.dist} 格`;
  const mapModel = draft.mapId ? getMapPhysicalModel(draft.mapId) : null;
  const mapEnvResolved = resolveBuildMapEnv(draft.mapId, draft.tier);
  const herdPresets = getMapHerdPresets(mapModel);
  const showHerdChoice = hasMapHerdChoice(mapModel);
  const activeHerdPreset = resolveMapHerdPreset(mapModel, draft.herd);
  const mapFoodCfg = mapModel ? projectMapToNaturalFoodConfig(mapModel, { deerCount: draft.deer, herd: draft.herd }) : null;
  const mapCaps = mapModel ? mapNominalMineCaps(mapModel) : null;
  const herdUnitZh = activeHerdPreset?.unitZh ?? '羊';
  const livestockGross = mapFoodCfg ? mapFoodCfg.sheep * mapFoodCfg.animalFood.sheep : 0;
  const livestockNet = mapFoodCfg ? Math.round(livestockGross * (1 - mapFoodCfg.decay.sheep)) : 0;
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

  const buildingGroup = (group: 'castle' | 'common', title: string) => {
    const rows = catalog.buildings.filter((x) => x.group === group);
    if (!rows.length) return null;
    return (
      <div className="cbo-building-group ds-grid-sm">
        <h4>{title}</h4>
        {rows.map((opt) => {
          const count = buildingCount(draft, opt.buildingId);
          return (
            <div className="cbo-building-row" key={opt.buildingId}>
              <span className="cbo-entity ds-row-sm">
                <BuildingIcon b={opt.building} />
                <span>{opt.zh}</span>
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
              <Stepper
                label={`${opt.zh}数量`}
                value={count}
                min={0}
                max={Math.min(opt.max, count + Math.max(0, CUSTOM_MILESTONE_LIMIT - totalBuildings))}
                onChange={(n) => setBuilding(opt.buildingId, n)}
              />
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="cbo-form ds-grid" aria-label="自定义目标配置">
      <section className="cbo-card" aria-labelledby="cbo-age-title">
        <div className="cbo-card-head ds-row-wrap">
          <Icon name="castle" />
          <h3 id="cbo-age-title">目标时代</h3>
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
        <SandboxHorizonControl
          value={draft.horizonMin}
          targetAge={draft.targetAge}
          idPrefix="cbo-horizon"
          onChange={(next) => updateDraft((d) => ({ ...d, horizonMin: next }), { autosolve: true })}
          onInvalidChange={onHorizonInvalidChange}
        />
      </section>

      <section className="cbo-card" aria-labelledby="cbo-buildings-title">
        <div className="cbo-card-head ds-row-wrap">
          <Icon name="hammer" />
          <h3 id="cbo-buildings-title">落地一次性建筑</h3>
          <span className="cbo-pill num nw">
            已选 {totalBuildings}/{CUSTOM_MILESTONE_LIMIT} 座
          </span>
        </div>
        <p className="note">
          {draft.civ === 'Khmer'
            ? '高棉升时代免前置建筑，无需额外补建封建或城堡过渡建筑。'
            : draft.targetAge === 4
              ? '前置已按数据规则自动补齐（默认大学 + 攻城武器厂或修道院；替代路径：单城堡、适用文明营垒或高棉免前置；双同类大学不满足）。'
              : draft.targetAge === 3
                ? '升城堡前置由系统按数据规则自动补齐（优先复用已选封建建筑，缺口默认补市场与铁匠铺）。'
                : '落地建筑按当前文明封建时代科技树过滤。'}
        </p>
        {totalBuildings >= CUSTOM_MILESTONE_LIMIT && <p className="cbo-inline-error">最多选择 6 座落地建筑</p>}
        {draft.targetAge === 2 && draft.civ !== 'Cumans' && (
          <p className="cbo-feudal-tc-note ds-text2-xs" data-testid="cbo-non-cumans-feudal-tc-note">
            封建时代仅库曼可额外建造 <span className="num nw">1 座</span>城镇中心（其余文明须至城堡时代解锁）。
          </p>
        )}
        {draft.targetAge >= 3 && buildingGroup('castle', draft.targetAge === 4 ? '城堡与帝王建筑' : '城堡时代建筑')}
        {buildingGroup('common', '封建与通用建筑')}
      </section>

      <section className="cbo-card" aria-labelledby="cbo-tech-title">
        <div className="cbo-card-head ds-row-wrap">
          <Icon name="flask-conical" />
          <h3 id="cbo-tech-title">过程经济科技</h3>
        </div>
        <div className="cbo-field">
          <span className="cbo-label ds-muted-xs">织布机时机</span>
          <div className="cbo-seg small ds-wrap" role="radiogroup" aria-label="织布机时机" onKeyDown={radioKeyboard}>
            {LOOM.map(([id, zh]) => (
              <button key={id} type="button" role="radio" aria-checked={draft.loom === id} onClick={() => updateDraft((d) => ({ ...d, loom: id }))}>
                {zh}
              </button>
            ))}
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
                      if (!checked) {
                        for (const pre of TECH_PREREQS[opt.techId] ?? []) if (!techs.includes(pre)) techs.push(pre);
                      } else {
                        const deps = new Set(TECH_DEPENDENTS[opt.techId] ?? []);
                        techs = techs.filter((id) => !deps.has(id));
                      }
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
        <p className="note">新铺农田与耗尽续种按完成刻已研发磨坊科技（马轭 / 重犁 / 轮作）动态取容量，不向已铺在采农田瞬时加粮。</p>
      </section>

      <section className="cbo-card" aria-labelledby="cbo-prod-title">
        <div className="cbo-card-head ds-row-wrap">
          <Icon name="swords" />
          <h3 id="cbo-prod-title">落地后持续产兵</h3>
          <span className="note">决定稳态分民配比</span>
        </div>
        <div className="cbo-prod-row is-tc">
          <span className="cbo-entity ds-row-sm">
            <UnitIcon u={core.unitById[83]!} /> 城镇中心 · 村民
          </span>
          <Stepper label="城镇中心产民数量" value={draft.tcVillagers} min={draft.militaryProduction.length ? 0 : 1} max={tcCap} onChange={setTc} />
        </div>
        {draft.militaryProduction.length === 0 && <p className="note">未添加额外产兵目标时至少保留 1 座城镇中心产民。</p>}
        {tcCap >= 2 && (
          <p className="note">
            已解锁多 <span className="nw">TC</span> 并产（上限 <span className="num nw">{tcCap} 座</span>，主 <span className="nw">TC</span>{' '}
            研究独轮推车或手推车不阻塞副 <span className="nw">TC</span> 产农）。
          </p>
        )}
        {draft.tcVillagers === 0 && <p className="note">到时代后暂停训练村民。</p>}
        {draft.militaryProduction.map((row, index) => {
          const unit = core.unitById[row.unitId];
          const bldgZh = cleanBuildingName(core.buildingById[row.buildingId]?.zh ?? `建筑 ${row.buildingId}`);
          const fallback: UnitOptionFallback = {
            zh: unit?.zh ?? `单位 ${row.unitId}`,
            pic: unit?.pic ?? null,
            tier: unitTierOf(row.unitId, core.fam),
            siteBadge: bldgZh,
            unknown: !unit,
          };
          const max = productionBuildingMax(row.buildingId);
          return (
            <div className="cbo-prod-row" key={index}>
              <UnitOptionPicker
                id={`cbo-prod-unit-${index}`}
                className="cbo-prod-picker"
                label={`产兵目标 ${index + 1}`}
                value={`${row.unitId}:${row.buildingId}`}
                options={prodUnitOptions}
                fallback={fallback}
                searchable
                searchPlaceholder="搜索单位或训练建筑（中/英/拼音）"
                onChange={(nextVal) => {
                  const [unitId, buildingId] = nextVal.split(':').map(Number);
                  setRow(index, { unitId, buildingId, count: Math.min(row.count, productionBuildingMax(buildingId!)) });
                }}
              />
              <Stepper label="产兵建筑数量" value={row.count} min={1} max={max} onChange={(count) => setRow(index, { count })} />
              <button type="button" className="cbo-icon-btn" aria-label={`移除产兵目标 ${index + 1}`} onClick={() => removeRow(index)}>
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
                持续训练需{' '}
                <span className="num nw">
                  {x.needed} 座{name}
                </span>
                ，当前落地建筑不足（同一座建筑仅计一次建造费）。
              </span>
              <button type="button" disabled={!fill.draft} title={fill.error ?? undefined} onClick={() => fill.draft && updateDraft(() => fill.draft!)}>
                一键补足至{' '}
                <span className="num nw">
                  {x.needed} 座{name}
                </span>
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
        <button
          type="button"
          role="switch"
          aria-checked={draft.maintenance}
          className="cbo-switch ds-surface ds-row"
          onClick={() => updateDraft((d) => ({ ...d, maintenance: !d.maintenance }))}
        >
          <span className="tl-knob" aria-hidden /> 计入扩人口房屋与农田续种木耗
        </button>
        <p className="note">{noHouses ? '匈奴免房屋维护，本开关仅计农田续种木耗。' : '开启后在稳态中单独计入房屋扩容与农田补种所需木民。'}</p>
      </section>

      <section className="cbo-card" aria-labelledby="cbo-map-title">
        <div className="cbo-card-head ds-row-wrap">
          <Icon name="map" />
          <h3 id="cbo-map-title">地图食物与走距</h3>
          {mapModel && (
            <span className="cbo-pill is-link nw">
              {mapModel.name} 1v1 · {BUILD_MAP_TIER_LABELS[draft.tier]}
            </span>
          )}
        </div>
        {mapModel && mapFoodCfg && mapCaps ? (
          <div className="cbo-map-summary-group">
            <p className="cbo-map-summary">
              {mapModel.name} 1v1 {mapModel.topology.enclosedKind === 'open' ? '开局自然食物' : '墙内自然食物'}{' '}
              <span className="num nw">
                {mapFoodCfg.sheep} {herdUnitZh} · {mapFoodCfg.boar} 猪 · {mapFoodCfg.berries} 浆果
              </span>
              （含模型腐损估算{mapModel.topology.enclosedKind === 'open' ? '；鹿与野鸡 50%/50% 互斥，非同时保底' : ''}）。
            </p>
            <p className="cbo-map-summary">
              牲畜{' '}
              <span className="num nw">
                {mapFoodCfg.sheep} × {mapFoodCfg.animalFood.sheep} = {livestockGross.toLocaleString('en-US')} 毛食物
              </span>
              ，按 <span className="num nw">{Math.round(mapFoodCfg.decay.sheep * 100)}%</span> 模型腐损计{' '}
              <span className="num nw">{livestockNet.toLocaleString('en-US')}</span>。
            </p>
            <p className="cbo-map-summary">
              {mapModel.topology.enclosedKind === 'open' ? '开放地形无预置围墙 · 名义主矿 ' : '墙内封闭免早期围家 · 名义矿量 '}
              <span className="num nw">
                {(mapCaps.gold ?? 0).toLocaleString('en-US')} 金 / {(mapCaps.stone ?? 0).toLocaleString('en-US')} 石
              </span>
              （{mapModel.topology.enclosedKind === 'open' ? `${mapModel.rmsAnchor.scriptFile.split('/').pop() ?? `${mapModel.en}.rms`} 估算` : 'RMS 估算'}）
            </p>
          </div>
        ) : (
          <p className="cbo-map-summary">
            标准 1v1 陆图自然食物 <span className="num nw">8 羊 · 2 猪 · 6 浆果</span>（含模型腐损估算）
          </p>
        )}
        {showHerdChoice && (
          <div className="cbo-map-food-row ds-row-wrap">
            <span id="cbo-herd-label" className="cbo-map-food-label ds-field-label">
              起始牲畜
            </span>
            <div className="cbo-seg small ds-wrap" role="radiogroup" aria-labelledby="cbo-herd-label" onKeyDown={radioKeyboard}>
              {herdPresets.map((preset) => {
                const checked = (activeHerdPreset?.id ?? draft.herd) === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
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
          <div className="cbo-seg small ds-wrap" role="radiogroup" aria-labelledby="cbo-deer-label" onKeyDown={radioKeyboard}>
            {([0, 2, 3] as const).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={draft.deer === n}
                tabIndex={draft.deer === n ? 0 : -1}
                onClick={() => updateDraft((d) => ({ ...d, deer: n }))}
              >
                <span className="num nw">{n} 鹿</span>
              </button>
            ))}
          </div>
        </div>
        <details className="cbo-settings">
          <summary>
            走距 <span className="num nw">{walkLabel}</span> · 自动造房 {noHouses ? '匈奴不需要' : draft.house ? '开' : '关'}（点击调整）
          </summary>
          {mapModel && <p className="note">{mapModel.name}资源点距离已由地图模型单次注入（不重复扣行军），上方推鹿数量与下方营地回仓走距仍可按习惯调整。</p>}
          <TimelineSettings
            q={{ bo: null, civ: draft.civ, dist: draft.dist, house: draft.house, step: draft.step, variant: null }}
            noHouses={noHouses}
            noNeedZh="匈奴不需要"
            set={setTimelineSetting}
            mapEnv={mapEnvResolved}
          />
        </details>
      </section>

      {draft.targetAge === 3 && (
        <FeudalTransitionCard
          civ={draft.civ}
          fam={core.fam}
          value={draft.feudalTransition}
          options={catalog.feudalTransitionUnits}
          onChange={(feudalTransition) => updateDraft((d) => ({ ...d, feudalTransition }))}
        />
      )}

      <MarketStrategyCard
        civ={draft.civ}
        targetAge={draft.targetAge}
        ecoTechs={draft.ecoTechs}
        hasCastleGoal={hasCastleGoal}
        market={draft.market}
        limitCheck={marketLimit}
        onChange={(market) => updateDraft((d) => ({ ...d, market }))}
      />
    </div>
  );
}
