/** 沙盘对照组 B 自由推演专属变量调节区（推鹿、织布机、经济科技、市场、点时代民数与更多变量，issue 1953）。 */
import { useMemo, type ReactNode } from 'react';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { ChipGroup } from '../../../shared/ui/DataDisplay';
import { Icon } from '../../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import { milestoneBuildingMax, type CustomBuildCatalog, type CustomPlannerDataContext } from './customBuildCatalog';
import { cloneCustomBuildDraft, type CustomBuildDraft, type CustomTargetAge } from './customBuildCodec';
import type { SandboxDiffKey } from './sandboxAbTypes';
import { SandboxHorizonControl } from './SandboxHorizonControl';

const DEER_OPTIONS = [0, 1, 2, 3].map((n) => ({ value: String(n), label: `${n} 鹿`, className: 'num nw' }));
const LOOM_OPTIONS = [
  { value: 'none' as const, label: '不开' },
  { value: 'dark' as const, label: '黑暗末期' },
  { value: 'feudal' as const, label: '封建' },
];
const AGE_OPTIONS = buildAgeOptions([2, 3, 4], { short: true });

function SbxStepper({
  label, valueText, valTestId, decLabel, incLabel, decDisabled, incDisabled, onDec, onInc,
}: {
  label: ReactNode; valueText: string; valTestId: string; decLabel: string; incLabel: string;
  decDisabled: boolean; incDisabled: boolean; onDec: () => void; onInc: () => void;
}) {
  return (
    <div className="sbx-stepper ds-row">
      <span>{label}</span>
      <div className="sbx-stepper-ctrls ds-row-sm">
        <button type="button" className="sbx-step-btn ds-surface ds-center" aria-label={decLabel} disabled={decDisabled} onClick={onDec}><Icon name="minus" /></button>
        <strong className="num nw" data-testid={valTestId}>{valueText}</strong>
        <button type="button" className="sbx-step-btn ds-surface ds-center" aria-label={incLabel} disabled={incDisabled} onClick={onInc}><Icon name="plus" /></button>
      </div>
    </div>
  );
}

export function SandboxAbControlsBCustom({
  ctx, draft, catalog, recommendedFeudalVils, recommendedFeudalAdded, sideAHorizonMin,
  onSyncAHorizonToB, onHorizonInvalidChange, fieldCls, changedTag, onPatchCustomB,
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
  const unitOptions = useMemo<UnitOptionItem[]>(
    () =>
      catalog.units.flatMap((u) =>
        u.siteOptions.map((site) => {
          const bldZh = ctx.core.buildingById[site.buildingId]?.zh ?? `建筑 ${site.buildingId}`;
          return { value: `${u.unitId}:${site.buildingId}`, unitId: u.unitId, zh: u.zh, en: u.unit.en, pic: u.unit.pic, siteBadge: bldZh, optionMeta: `${u.unit.en} · ${bldZh}`, py: u.unit.py, pyi: u.unit.pyi };
        }),
      ),
    [catalog, ctx.core.buildingById],
  );

  const hasCastleGoal = draft.buildings.some((b) => b.buildingId === 82 || b.buildingId === 1251) || draft.militaryProduction.some((p) => p.buildingId === 82 || p.buildingId === 1251);
  const canSellStone = draft.targetAge >= 3 && !hasCastleGoal;
  const fvCur = draft.overrides.feudalClickVils ?? recommendedFeudalVils;
  const fevCur = draft.overrides.feudalAddedVils ?? recommendedFeudalAdded;
  const canExtraTc = draft.targetAge >= 3 || draft.civ === 'Cumans';
  const extraTcMax = canExtraTc ? milestoneBuildingMax(109, draft.civ, draft.targetAge) : 0;
  const extraTcCount = draft.buildings.find((b) => b.buildingId === 109)?.count ?? 0;
  const tcCap = Math.min(3, 1 + extraTcCount);

  const stepExtraTc = (delta: -1 | 1) =>
    onPatchCustomB((d) => {
      const nextCnt = Math.max(0, Math.min(extraTcMax, extraTcCount + delta));
      const rows = d.buildings.filter((x) => x.buildingId !== 109);
      if (nextCnt > 0) rows.push({ buildingId: 109, count: nextCnt });
      rows.sort((a, b) => a.buildingId - b.buildingId);
      const tcVillagers = delta < 0 ? Math.min(d.tcVillagers, Math.min(3, 1 + nextCnt)) : d.tcVillagers === 1 + extraTcCount ? Math.min(3, 1 + nextCnt) : d.tcVillagers;
      return { ...d, buildings: rows, tcVillagers };
    }, 'buildings');

  const ctrl = (key: SandboxDiffKey, label: ReactNode, body: ReactNode, testId?: string, extraTag?: ReactNode) => (
    <div className={fieldCls(key)} data-testid={testId}>
      <div className="sbx-ctrl-head ds-row-between">
        {typeof label === 'string' ? <span className="sbx-ctrl-label">{label}</span> : label}
        {changedTag(key) ?? extraTag}
      </div>
      {body}
    </div>
  );

  const toggleChips = (value: boolean, labels: readonly [string, string], key: 'house' | 'maintenance') => (
    <div className="sbx-chip-row ds-wrap">
      {([true, false] as const).map((on, i) => (
        <button key={String(on)} type="button" className={`sbx-chip${value === on ? ' is-on' : ''}`} aria-pressed={value === on} onClick={() => onPatchCustomB((d) => ({ ...d, [key]: on }), key)}>
          {labels[i]}
        </button>
      ))}
    </div>
  );

  return (
    <>
      {ctrl(
        'horizon',
        '中前期纵深观察终点',
        <SandboxHorizonControl
          compact idPrefix="sbx-horizon" value={draft.horizonMin} targetAge={draft.targetAge}
          otherSideMin={sideAHorizonMin} onSyncTarget={onSyncAHorizonToB}
          onChange={(next) => onPatchCustomB((d) => ({ ...d, horizonMin: next }), 'horizon')} onInvalidChange={onHorizonInvalidChange}
        />,
        'sbx-b-horizon-group',
      )}

      {ctrl(
        'buildings',
        '城镇中心数量与多 TC 产民',
        <>
          <div className="sbx-steppers ds-wrap">
            <SbxStepper
              label={`额外 TC${draft.civ === 'Britons' && draft.targetAge >= 3 ? '（137.5 木）' : draft.civ === 'Cumans' && draft.targetAge === 2 ? '（封建 270 秒）' : ''}`}
              valueText={`${1 + extraTcCount} TC`} valTestId="sbx-b-tc-val"
              decLabel="减少对照组 B 额外城镇中心数量" incLabel="增加对照组 B 额外城镇中心数量"
              decDisabled={!canExtraTc || extraTcCount <= 0} incDisabled={!canExtraTc || extraTcCount >= extraTcMax}
              onDec={() => stepExtraTc(-1)} onInc={() => stepExtraTc(1)}
            />
            <SbxStepper
              label="产民 TC" valueText={`${draft.tcVillagers} 座`} valTestId="sbx-b-tc-vils-val"
              decLabel="减少对照组 B 产民城镇中心数" incLabel="增加对照组 B 产民城镇中心数"
              decDisabled={draft.tcVillagers <= (draft.militaryProduction.length > 0 ? 0 : 1)} incDisabled={draft.tcVillagers >= tcCap}
              onDec={() => onPatchCustomB((d) => ({ ...d, tcVillagers: Math.max(d.militaryProduction.length > 0 ? 0 : 1, d.tcVillagers - 1) }), 'tcVillagers')}
              onInc={() => onPatchCustomB((d) => ({ ...d, tcVillagers: Math.min(tcCap, d.tcVillagers + 1) }), 'tcVillagers')}
            />
          </div>
          {!canExtraTc && <p className="note">封建时代仅库曼可建第 2 座城镇中心，其余文明须至城堡时代。</p>}
        </>,
        'sbx-b-tc-group',
        changedTag('tcVillagers'),
      )}

      {ctrl('deer', '推鹿数量', <ChipGroup className="sbx-chip-row ds-wrap" buttonClass="sbx-chip" ariaLabel="对照组 B 推鹿数量" value={String(draft.deer)} options={DEER_OPTIONS} onChange={(v) => onPatchCustomB((d) => ({ ...d, deer: Number(v) as 0 | 1 | 2 | 3 }), 'deer')} />)}
      {ctrl('loom', '织布机时机', <ChipGroup className="sbx-chip-row ds-wrap" buttonClass="sbx-chip" ariaLabel="对照组 B 织布机时机" value={draft.loom} options={LOOM_OPTIONS} onChange={(loom) => onPatchCustomB((d) => ({ ...d, loom }), 'loom')} />)}

      {ctrl(
        'ecoTechs',
        '过程经济科技',
        <div className="sbx-chip-row ds-wrap" role="group" aria-label="对照组 B 过程经济科技">
          {catalog.techs.filter((t) => !t.hidden && t.available).map((tech) => {
            const active = draft.ecoTechs.includes(tech.techId);
            return (
              <button
                key={tech.techId} type="button" className={`sbx-chip${active ? ' is-on' : ''}`} aria-pressed={active}
                onClick={() => onPatchCustomB((d) => ({ ...d, ecoTechs: active ? d.ecoTechs.filter((id) => id !== tech.techId) : [...d.ecoTechs, tech.techId] }), 'ecoTechs')}
              >
                <span>{tech.zh}</span>{tech.free && <span className="sbx-free-tag nw">免费</span>}
              </button>
            );
          })}
        </div>,
      )}

      {ctrl(
        'market',
        '市场策略',
        <ChipGroup
          className="sbx-chip-row ds-wrap" buttonClass="sbx-chip" ariaLabel="对照组 B 市场策略" value={draft.market.strategy}
          options={[
            { value: 'none', label: '不使用市场' },
            { value: 'sell-stone-fast-castle', label: '卖石抢升城', disabled: !canSellStone, title: canSellStone ? undefined : '需目标为城堡/帝王且不含城堡目标' },
            { value: 'buy-stone-castle', label: '买石拍堡', disabled: !hasCastleGoal, title: hasCastleGoal ? undefined : '需目标含城堡或营垒' },
          ]}
          onChange={(s) =>
            onPatchCustomB(
              (d) => ({ ...d, market: s === 'none' ? { strategy: 'none' } : s === 'sell-stone-fast-castle' ? { strategy: s, sellStoneLots: 2, buyFoodLots: 0 } : { strategy: s, buyStoneLots: 2 } }),
              'market',
            )
          }
        />,
      )}

      {ctrl(
        'overrides',
        '点时代村民数',
        <div className="sbx-steppers ds-wrap">
          <SbxStepper
            label="点封建民" valueText={`${fvCur} 民`} valTestId="sbx-b-fv-val" decLabel="减少点封建村民数" incLabel="增加点封建村民数"
            decDisabled={fvCur <= 14} incDisabled={fvCur >= 40}
            onDec={() => onPatchCustomB((d) => ({ ...d, overrides: { ...d.overrides, feudalClickVils: Math.max(14, fvCur - 1) } }), 'overrides')}
            onInc={() => onPatchCustomB((d) => ({ ...d, overrides: { ...d.overrides, feudalClickVils: Math.min(40, fvCur + 1) } }), 'overrides')}
          />
          {draft.targetAge >= 3 && (
            <SbxStepper
              label="封建补民" valueText={`${fevCur} 民`} valTestId="sbx-b-fev-val" decLabel="减少封建补民数" incLabel="增加封建补民数"
              decDisabled={fevCur <= 0} incDisabled={fevCur >= 15}
              onDec={() => onPatchCustomB((d) => ({ ...d, overrides: { ...d.overrides, feudalAddedVils: Math.max(0, fevCur - 1) } }), 'overrides')}
              onInc={() => onPatchCustomB((d) => ({ ...d, overrides: { ...d.overrides, feudalAddedVils: Math.min(15, fevCur + 1) } }), 'overrides')}
            />
          )}
        </div>,
      )}

      <details className="sbx-more-fold ds-surface-2" data-testid="sbx-more-fold">
        <summary><span>更多变量（目标时代、持续产兵、自动造房与维护开关）</span><Icon name="chevron-down" /></summary>
        <div className="sbx-more-body ds-grid">
          {ctrl(
            'targetAge',
            '目标时代',
            <AgePicker
              variant="inline" inlineStyle="chips" compact label="对照组 B 目标时代" value={String(draft.targetAge)} options={AGE_OPTIONS}
              onChange={(val) => {
                const nextAge = Number(val) as CustomTargetAge;
                if (nextAge === 2 || nextAge === 3 || nextAge === 4) onPatchCustomB((d) => ({ ...d, targetAge: nextAge }), 'targetAge');
              }}
            />,
          )}
          {ctrl(
            'militaryProduction',
            <label htmlFor="sbx-b-unit" className="sbx-ctrl-label">主要持续产兵</label>,
            <div className="sbx-unit-row ds-row-wrap">
              <UnitOptionPicker
                id="sbx-b-unit" label="对照组 B 持续产兵"
                value={draft.militaryProduction[0] ? `${draft.militaryProduction[0].unitId}:${draft.militaryProduction[0].buildingId}` : ''}
                options={unitOptions} fallback={{ zh: '未设置持续产兵', unknown: false, statusText: '仅产民' }}
                onChange={(val) => {
                  const [unitId, buildingId] = val.split(':').map(Number);
                  if (!Number.isInteger(unitId) || !Number.isInteger(buildingId)) return;
                  onPatchCustomB((d) => {
                    const next = cloneCustomBuildDraft(d);
                    next.militaryProduction = [{ unitId: unitId!, buildingId: buildingId!, count: next.militaryProduction[0]?.count ?? 1 }, ...next.militaryProduction.slice(1)];
                    return next;
                  }, 'militaryProduction');
                }}
              />
              {draft.militaryProduction.length > 0 && (
                <button type="button" className="sbx-chip" onClick={() => onPatchCustomB((d) => ({ ...d, militaryProduction: [] }), 'militaryProduction')}>清除产兵</button>
              )}
            </div>,
          )}
          {ctrl('house', '自动造房', draft.civ === 'Huns' ? <p className="note">匈奴不需要</p> : toggleChips(draft.house, ['开', '关'], 'house'))}
          {ctrl('maintenance', '维护木耗（房屋扩容与农田续种）', toggleChips(draft.maintenance, ['计入', '不计入'], 'maintenance'))}
        </div>
      </details>
    </>
  );
}
