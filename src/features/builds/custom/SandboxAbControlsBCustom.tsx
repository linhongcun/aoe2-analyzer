/** 沙盘对照组 B 自由推演专属变量调节区（推鹿、织布机、经济科技、市场、点时代民数与更多变量，issue 1953）。 */
import { useMemo, type ReactNode } from 'react';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import { milestoneBuildingMax, type CustomBuildCatalog, type CustomPlannerDataContext } from './customBuildCatalog';
import { cloneCustomBuildDraft, type CustomBuildDraft, type CustomTargetAge } from './customBuildCodec';
import type { SandboxDiffKey } from './sandboxAbTypes';
import { SandboxHorizonControl } from './SandboxHorizonControl';

const DEER_OPTS = [0, 1, 2, 3] as const;
const LOOM_OPTS = [
  { v: 'none', label: '不开' },
  { v: 'dark', label: '黑暗末期' },
  { v: 'feudal', label: '封建' },
] as const;
const AGE_OPTIONS = buildAgeOptions([2, 3, 4], { short: true });

export function SandboxAbControlsBCustom({
  ctx,
  draft,
  catalog,
  recommendedFeudalVils,
  recommendedFeudalAdded,
  sideAHorizonMin,
  onSyncAHorizonToB,
  onHorizonInvalidChange,
  fieldCls,
  changedTag,
  onPatchCustomB,
}: {
  ctx: CustomPlannerDataContext;
  draft: CustomBuildDraft;
  catalog: CustomBuildCatalog;
  recommendedFeudalVils: number;
  recommendedFeudalAdded: number;
  sideAHorizonMin?: number | null;
  onSyncAHorizonToB?: () => void;
  onHorizonInvalidChange?: (invalid: boolean) => void;
  fieldCls: (key: SandboxDiffKey) => string;
  changedTag: (key: SandboxDiffKey) => ReactNode;
  onPatchCustomB: (mutate: (draft: CustomBuildDraft) => CustomBuildDraft, changedKey: SandboxDiffKey) => void;
}) {
  const unitOptions = useMemo<UnitOptionItem[]>(() => {
    const out: UnitOptionItem[] = [];
    for (const u of catalog.units) {
      for (const site of u.siteOptions) {
        const bldZh = ctx.core.buildingById[site.buildingId]?.zh ?? `建筑 ${site.buildingId}`;
        out.push({
          value: `${u.unitId}:${site.buildingId}`,
          unitId: u.unitId,
          zh: u.zh,
          en: u.unit.en,
          pic: u.unit.pic,
          siteBadge: bldZh,
          optionMeta: `${u.unit.en} · ${bldZh}`,
          py: u.unit.py,
          pyi: u.unit.pyi,
        });
      }
    }
    return out;
  }, [catalog, ctx.core.buildingById]);

  const hasCastleGoal =
    draft.buildings.some((b) => b.buildingId === 82 || b.buildingId === 1251) ||
    draft.militaryProduction.some((p) => p.buildingId === 82 || p.buildingId === 1251);
  const canSellStone = draft.targetAge >= 3 && !hasCastleGoal;
  const canBuyStone = hasCastleGoal;
  const fvCur = draft.overrides.feudalClickVils ?? recommendedFeudalVils;
  const fevCur = draft.overrides.feudalAddedVils ?? recommendedFeudalAdded;
  const canExtraTc = draft.targetAge >= 3 || draft.civ === 'Cumans';
  const extraTcMax = canExtraTc ? milestoneBuildingMax(109, draft.civ, draft.targetAge) : 0;
  const extraTcCount = draft.buildings.find((b) => b.buildingId === 109)?.count ?? 0;
  const tcCap = Math.min(3, 1 + extraTcCount);

  return (
    <>
      <div className={fieldCls('horizon')} data-testid="sbx-b-horizon-group">
        <div className="sbx-ctrl-head ds-row-between">
          <span className="sbx-ctrl-label">中前期纵深观察终点</span>
          {changedTag('horizon')}
        </div>
        <SandboxHorizonControl
          compact
          idPrefix="sbx-horizon"
          value={draft.horizonMin}
          targetAge={draft.targetAge}
          otherSideMin={sideAHorizonMin}
          onSyncTarget={onSyncAHorizonToB}
          onChange={(next) => onPatchCustomB((d) => ({ ...d, horizonMin: next }), 'horizon')}
          onInvalidChange={onHorizonInvalidChange}
        />
      </div>

      <div className={fieldCls('buildings')} data-testid="sbx-b-tc-group">
        <div className="sbx-ctrl-head ds-row-between">
          <span className="sbx-ctrl-label">城镇中心数量与多 TC 产民</span>
          {changedTag('buildings') ?? changedTag('tcVillagers')}
        </div>
        <div className="sbx-steppers ds-wrap">
          <div className="sbx-stepper ds-row">
            <span>
              额外 TC
              {draft.civ === 'Britons' && draft.targetAge >= 3 ? '（137.5 木）' : draft.civ === 'Cumans' && draft.targetAge === 2 ? '（封建 270 秒）' : ''}
            </span>
            <div className="sbx-stepper-ctrls ds-row-sm">
              <button
                type="button"
                className="sbx-step-btn ds-surface ds-center"
                aria-label="减少对照组 B 额外城镇中心数量"
                disabled={!canExtraTc || extraTcCount <= 0}
                onClick={() =>
                  onPatchCustomB((d) => {
                    const nextCnt = Math.max(0, extraTcCount - 1);
                    const rows = d.buildings.filter((x) => x.buildingId !== 109);
                    if (nextCnt > 0) rows.push({ buildingId: 109, count: nextCnt });
                    rows.sort((a, b) => a.buildingId - b.buildingId);
                    return { ...d, buildings: rows, tcVillagers: Math.min(d.tcVillagers, Math.min(3, 1 + nextCnt)) };
                  }, 'buildings')
                }
              >
                <Icon name="minus" />
              </button>
              <strong className="num nw" data-testid="sbx-b-tc-val">
                {1 + extraTcCount} TC
              </strong>
              <button
                type="button"
                className="sbx-step-btn ds-surface ds-center"
                aria-label="增加对照组 B 额外城镇中心数量"
                disabled={!canExtraTc || extraTcCount >= extraTcMax}
                onClick={() =>
                  onPatchCustomB((d) => {
                    const nextCnt = Math.min(extraTcMax, extraTcCount + 1);
                    const rows = d.buildings.filter((x) => x.buildingId !== 109);
                    if (nextCnt > 0) rows.push({ buildingId: 109, count: nextCnt });
                    rows.sort((a, b) => a.buildingId - b.buildingId);
                    const nextVils = d.tcVillagers === 1 + extraTcCount ? Math.min(3, 1 + nextCnt) : d.tcVillagers;
                    return { ...d, buildings: rows, tcVillagers: nextVils };
                  }, 'buildings')
                }
              >
                <Icon name="plus" />
              </button>
            </div>
          </div>
          <div className="sbx-stepper ds-row">
            <span>产民 TC</span>
            <div className="sbx-stepper-ctrls ds-row-sm">
              <button
                type="button"
                className="sbx-step-btn ds-surface ds-center"
                aria-label="减少对照组 B 产民城镇中心数"
                disabled={draft.tcVillagers <= (draft.militaryProduction.length > 0 ? 0 : 1)}
                onClick={() =>
                  onPatchCustomB((d) => ({ ...d, tcVillagers: Math.max(d.militaryProduction.length > 0 ? 0 : 1, d.tcVillagers - 1) }), 'tcVillagers')
                }
              >
                <Icon name="minus" />
              </button>
              <strong className="num nw" data-testid="sbx-b-tc-vils-val">
                {draft.tcVillagers} 座
              </strong>
              <button
                type="button"
                className="sbx-step-btn ds-surface ds-center"
                aria-label="增加对照组 B 产民城镇中心数"
                disabled={draft.tcVillagers >= tcCap}
                onClick={() => onPatchCustomB((d) => ({ ...d, tcVillagers: Math.min(tcCap, d.tcVillagers + 1) }), 'tcVillagers')}
              >
                <Icon name="plus" />
              </button>
            </div>
          </div>
        </div>
        {!canExtraTc && <p className="note">封建时代仅库曼可建第 2 座城镇中心，其余文明须至城堡时代。</p>}
      </div>

      <div className={fieldCls('deer')}>
        <div className="sbx-ctrl-head ds-row-between">
          <span className="sbx-ctrl-label">推鹿数量</span>
          {changedTag('deer')}
        </div>
        <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 推鹿数量">
          {DEER_OPTS.map((n) => (
            <button
              key={n}
              type="button"
              className={`sbx-chip num nw${draft.deer === n ? ' is-on' : ''}`}
              aria-pressed={draft.deer === n}
              onClick={() => onPatchCustomB((d) => ({ ...d, deer: n }), 'deer')}
            >
              {n} 鹿
            </button>
          ))}
        </div>
      </div>

      <div className={fieldCls('loom')}>
        <div className="sbx-ctrl-head ds-row-between">
          <span className="sbx-ctrl-label">织布机时机</span>
          {changedTag('loom')}
        </div>
        <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 织布机时机">
          {LOOM_OPTS.map((opt) => (
            <button
              key={opt.v}
              type="button"
              className={`sbx-chip${draft.loom === opt.v ? ' is-on' : ''}`}
              aria-pressed={draft.loom === opt.v}
              onClick={() => onPatchCustomB((d) => ({ ...d, loom: opt.v }), 'loom')}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className={fieldCls('ecoTechs')}>
        <div className="sbx-ctrl-head ds-row-between">
          <span className="sbx-ctrl-label">过程经济科技</span>
          {changedTag('ecoTechs')}
        </div>
        <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 过程经济科技">
          {catalog.techs
            .filter((t) => !t.hidden && t.available)
            .map((tech) => {
              const active = draft.ecoTechs.includes(tech.techId);
              return (
                <button
                  key={tech.techId}
                  type="button"
                  className={`sbx-chip${active ? ' is-on' : ''}`}
                  aria-pressed={active}
                  onClick={() =>
                    onPatchCustomB((d) => {
                      const next = active ? d.ecoTechs.filter((id) => id !== tech.techId) : [...d.ecoTechs, tech.techId];
                      return { ...d, ecoTechs: next };
                    }, 'ecoTechs')
                  }
                >
                  <span>{tech.zh}</span>
                  {tech.free && <span className="sbx-free-tag nw">免费</span>}
                </button>
              );
            })}
        </div>
      </div>

      <div className={fieldCls('market')}>
        <div className="sbx-ctrl-head ds-row-between">
          <span className="sbx-ctrl-label">市场策略</span>
          {changedTag('market')}
        </div>
        <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 市场策略">
          <button
            type="button"
            className={`sbx-chip${draft.market.strategy === 'none' ? ' is-on' : ''}`}
            aria-pressed={draft.market.strategy === 'none'}
            onClick={() => onPatchCustomB((d) => ({ ...d, market: { strategy: 'none' } }), 'market')}
          >
            不使用市场
          </button>
          <button
            type="button"
            className={`sbx-chip${draft.market.strategy === 'sell-stone-fast-castle' ? ' is-on' : ''}`}
            aria-pressed={draft.market.strategy === 'sell-stone-fast-castle'}
            disabled={!canSellStone}
            title={canSellStone ? undefined : '需目标为城堡/帝王且不含城堡目标'}
            onClick={() => onPatchCustomB((d) => ({ ...d, market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 0 } }), 'market')}
          >
            卖石抢升城
          </button>
          <button
            type="button"
            className={`sbx-chip${draft.market.strategy === 'buy-stone-castle' ? ' is-on' : ''}`}
            aria-pressed={draft.market.strategy === 'buy-stone-castle'}
            disabled={!canBuyStone}
            title={canBuyStone ? undefined : '需目标含城堡或营垒'}
            onClick={() => onPatchCustomB((d) => ({ ...d, market: { strategy: 'buy-stone-castle', buyStoneLots: 2 } }), 'market')}
          >
            买石拍堡
          </button>
        </div>
      </div>

      <div className={fieldCls('overrides')}>
        <div className="sbx-ctrl-head ds-row-between">
          <span className="sbx-ctrl-label">点时代村民数</span>
          {changedTag('overrides')}
        </div>
        <div className="sbx-steppers ds-wrap">
          <div className="sbx-stepper ds-row">
            <span>点封建民</span>
            <div className="sbx-stepper-ctrls ds-row-sm">
              <button
                type="button"
                className="sbx-step-btn ds-surface ds-center"
                aria-label="减少点封建村民数"
                disabled={fvCur <= 14}
                onClick={() => onPatchCustomB((d) => ({ ...d, overrides: { ...d.overrides, feudalClickVils: Math.max(14, fvCur - 1) } }), 'overrides')}
              >
                <Icon name="minus" />
              </button>
              <strong className="num nw" data-testid="sbx-b-fv-val">
                {fvCur} 民
              </strong>
              <button
                type="button"
                className="sbx-step-btn ds-surface ds-center"
                aria-label="增加点封建村民数"
                disabled={fvCur >= 40}
                onClick={() => onPatchCustomB((d) => ({ ...d, overrides: { ...d.overrides, feudalClickVils: Math.min(40, fvCur + 1) } }), 'overrides')}
              >
                <Icon name="plus" />
              </button>
            </div>
          </div>
          {draft.targetAge >= 3 && (
            <div className="sbx-stepper ds-row">
              <span>封建补民</span>
              <div className="sbx-stepper-ctrls ds-row-sm">
                <button
                  type="button"
                  className="sbx-step-btn ds-surface ds-center"
                  aria-label="减少封建补民数"
                  disabled={fevCur <= 0}
                  onClick={() => onPatchCustomB((d) => ({ ...d, overrides: { ...d.overrides, feudalAddedVils: Math.max(0, fevCur - 1) } }), 'overrides')}
                >
                  <Icon name="minus" />
                </button>
                <strong className="num nw" data-testid="sbx-b-fev-val">
                  {fevCur} 民
                </strong>
                <button
                  type="button"
                  className="sbx-step-btn ds-surface ds-center"
                  aria-label="增加封建补民数"
                  disabled={fevCur >= 15}
                  onClick={() => onPatchCustomB((d) => ({ ...d, overrides: { ...d.overrides, feudalAddedVils: Math.min(15, fevCur + 1) } }), 'overrides')}
                >
                  <Icon name="plus" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <details className="sbx-more-fold ds-surface-2" data-testid="sbx-more-fold">
        <summary>
          <span>更多变量（目标时代、持续产兵、自动造房与维护开关）</span>
          <Icon name="chevron-down" />
        </summary>
        <div className="sbx-more-body ds-grid">
          <div className={fieldCls('targetAge')}>
            <div className="sbx-ctrl-head ds-row-between">
              <span className="sbx-ctrl-label">目标时代</span>
              {changedTag('targetAge')}
            </div>
            <AgePicker
              variant="inline"
              inlineStyle="chips"
              compact
              label="对照组 B 目标时代"
              value={String(draft.targetAge)}
              options={AGE_OPTIONS}
              onChange={(val) => {
                const nextAge = Number(val) as CustomTargetAge;
                if (nextAge === 2 || nextAge === 3 || nextAge === 4) {
                  onPatchCustomB((d) => ({ ...d, targetAge: nextAge }), 'targetAge');
                }
              }}
            />
          </div>

          <div className={fieldCls('militaryProduction')}>
            <div className="sbx-ctrl-head ds-row-between">
              <label htmlFor="sbx-b-unit" className="sbx-ctrl-label">
                主要持续产兵
              </label>
              {changedTag('militaryProduction')}
            </div>
            <div className="sbx-unit-row ds-row-wrap">
              <UnitOptionPicker
                id="sbx-b-unit"
                label="对照组 B 持续产兵"
                value={draft.militaryProduction[0] ? `${draft.militaryProduction[0].unitId}:${draft.militaryProduction[0].buildingId}` : ''}
                options={unitOptions}
                fallback={{ zh: '未设置持续产兵', unknown: false, statusText: '仅产民' }}
                onChange={(val) => {
                  const [uStr, bStr] = val.split(':');
                  const unitId = Number(uStr);
                  const buildingId = Number(bStr);
                  if (!Number.isInteger(unitId) || !Number.isInteger(buildingId)) return;
                  onPatchCustomB((d) => {
                    const next = cloneCustomBuildDraft(d);
                    const cnt = next.militaryProduction[0]?.count ?? 1;
                    next.militaryProduction = [{ unitId, buildingId, count: cnt }, ...next.militaryProduction.slice(1)];
                    return next;
                  }, 'militaryProduction');
                }}
              />
              {draft.militaryProduction.length > 0 && (
                <button type="button" className="sbx-chip" onClick={() => onPatchCustomB((d) => ({ ...d, militaryProduction: [] }), 'militaryProduction')}>
                  清除产兵
                </button>
              )}
            </div>
          </div>

          <div className={fieldCls('house')}>
            <div className="sbx-ctrl-head ds-row-between">
              <span className="sbx-ctrl-label">自动造房</span>
              {changedTag('house')}
            </div>
            {draft.civ === 'Huns' ? (
              <p className="note">匈奴不需要</p>
            ) : (
              <div className="sbx-chip-row ds-wrap">
                <button
                  type="button"
                  className={`sbx-chip${draft.house ? ' is-on' : ''}`}
                  aria-pressed={draft.house}
                  onClick={() => onPatchCustomB((d) => ({ ...d, house: true }), 'house')}
                >
                  开
                </button>
                <button
                  type="button"
                  className={`sbx-chip${!draft.house ? ' is-on' : ''}`}
                  aria-pressed={!draft.house}
                  onClick={() => onPatchCustomB((d) => ({ ...d, house: false }), 'house')}
                >
                  关
                </button>
              </div>
            )}
          </div>

          <div className={fieldCls('maintenance')}>
            <div className="sbx-ctrl-head ds-row-between">
              <span className="sbx-ctrl-label">维护木耗（房屋扩容与农田续种）</span>
              {changedTag('maintenance')}
            </div>
            <div className="sbx-chip-row ds-wrap">
              <button
                type="button"
                className={`sbx-chip${draft.maintenance ? ' is-on' : ''}`}
                aria-pressed={draft.maintenance}
                onClick={() => onPatchCustomB((d) => ({ ...d, maintenance: true }), 'maintenance')}
              >
                计入
              </button>
              <button
                type="button"
                className={`sbx-chip${!draft.maintenance ? ' is-on' : ''}`}
                aria-pressed={!draft.maintenance}
                onClick={() => onPatchCustomB((d) => ({ ...d, maintenance: false }), 'maintenance')}
              >
                不计入
              </button>
            </div>
          </div>
        </div>
      </details>
    </>
  );
}
