/** 单位详情首屏「实时战力画像」主工作卡编排壳（issue 1850 / issue 1932 / issue 1941 / issue 1956）。 */
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import type { Civ, Unit, UnitForm } from '../../../domain/types';
import type { UnitCoreMode } from '../../../domain/unitCorePreview';
import { AgeImg, CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { openUnitCivFrom } from '../unitCivGuide';
import type { UnitCoreStateResult } from '../useUnitCoreState';
import { FormDifference } from './UnitForms';
import { UnitCharge } from './UnitCharge';
import { UnitCoreBanner } from './UnitCoreBanners';
import { UnitCoreFooter } from './UnitCoreFooter';
import { UnitTransportCapacity } from './UnitTransportCapacity';
import { CatalogStats } from './unitDetailParts';
import './unit-core-preview.css';
import './unit-core-portrait.css';

const MODES: readonly { id: Exclude<UnitCoreMode, 'custom'>; label: string }[] = [
  { id: 'base', label: '基础属性' },
  { id: 'civ-bonus', label: '文明加成' },
  { id: 'full-tech', label: '帝王满科技' },
];
const ageShort = (age: number): string => AGE_SHORT_ZH[age as keyof typeof AGE_SHORT_ZH] ?? String(age);

export interface UnitCorePanelProps {
  readonly u: Unit;
  readonly owner: Unit;
  readonly base: Unit;
  readonly alternate: UnitForm | null;
  readonly isE: boolean;
  readonly context?: Civ;
  readonly invalidCombatProjection: boolean;
  readonly resources: { treesPending: boolean; treesError: boolean; retryTrees: () => void };
  readonly state: UnitCoreStateResult;
  readonly setCiv: (en: string) => void;
  readonly openSimWithPreset: (civ: string, age: number, techIds: readonly number[]) => void;
}

export function UnitCorePanel({
  u,
  owner,
  base,
  alternate,
  isE,
  context,
  invalidCombatProjection,
  resources,
  state,
  setCiv,
  openSimWithPreset,
}: UnitCorePanelProps) {
  const { treesPending, treesError, retryTrees } = resources;
  const { isSingleCiv, cannotTrain, lockedCiv, treesReady, fullTechIds, effectiveMode, preview, selectedCount, guided, needTrees, selectMode } = state;

  const modePill =
    effectiveMode === 'custom' ? (
      <span className="ud-core-mode-pill is-custom ds-inline-sm ds-field-label" data-t="unit-core-mode-pill">
        自选配置 · 已选 <span className="num nw">{selectedCount} 项</span>
      </span>
    ) : effectiveMode === 'full-tech' ? (
      <span className="ud-core-mode-pill ds-inline-sm ds-field-label" data-t="unit-core-mode-pill">
        帝王满科技 · <span className="num nw">{preview?.sources.appliedTechs.length ?? fullTechIds.length} 项</span>
      </span>
    ) : effectiveMode === 'civ-bonus' && preview ? (
      <span className="ud-core-mode-pill ds-inline-sm ds-field-label" data-t="unit-core-mode-pill">
        {ageShort(preview.activeAge)} · <span className="num nw">0 科技</span>
      </span>
    ) : (
      <span className="ud-core-mode-pill ds-inline-sm ds-field-label" data-t="unit-core-mode-pill">
        目录基础值
      </span>
    );

  return (
    <div className="ud-stats">
      <div className="ud-core-head ds-row-wrap-between">
        <div className="ud-core-title-group">
          <h2 id="unit-core-title" tabIndex={-1}>
            实时战力画像
          </h2>
          {lockedCiv ? (
            isSingleCiv ? (
              <span className="ud-core-civ-badge" data-t="unit-core-civ-badge">
                <CivIcon c={lockedCiv} alt="" />
                <span>{lockedCiv.zh}</span>
              </span>
            ) : (
              <button
                type="button"
                className="ud-core-civ-badge is-clickable"
                data-t="unit-core-civ-badge"
                onClick={(event) => openUnitCivFrom('unit-core-title', event.currentTarget)}
              >
                <CivIcon c={lockedCiv} alt="" />
                <span>{lockedCiv.zh}</span>
                <Icon name="chevron-down" />
              </button>
            )
          ) : null}
          {modePill}
        </div>
        <div className="ud-core-modes" role="radiogroup" aria-label="属性视图模式" data-t="unit-core-modes" onKeyDown={radioKeyboard}>
          {MODES.map((mode, idx) => {
            const checked = effectiveMode === mode.id;
            const disabled = invalidCombatProjection && mode.id !== 'base';
            const tabIndex = checked || (effectiveMode === 'custom' && idx === 0 && !disabled) ? 0 : -1;
            return (
              <button
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={tabIndex}
                disabled={disabled}
                data-mode={mode.id}
                data-value={mode.id}
                className={checked ? 'is-on' : undefined}
                key={mode.id}
                onClick={() => selectMode(mode.id)}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      <UnitCoreBanner
        u={u}
        isSingleCiv={isSingleCiv}
        context={context}
        cannotTrain={cannotTrain}
        invalidCombatProjection={invalidCombatProjection}
        guided={guided}
        needTrees={needTrees}
        treesReady={treesReady}
        treesPending={treesPending}
        treesError={treesError}
        retryTrees={retryTrees}
        setCiv={setCiv}
      />
      {preview?.mode === 'full-tech' && preview.fullTechSummary && (
        <div className="ud-core-subbar is-full ds-subcard ds-row-wrap-between ds-text2-sm" data-t="unit-core-full-bar">
          <AgeImg age={4} className="ud-core-age-ico" />
          {preview.fullTechSummary.hasTechs ? (
            <span>
              帝王时代 · 已计入{preview.civZh}全部 <span className="num nw">{preview.fullTechSummary.techCount} 项</span>生效科技（
              {preview.fullTechSummary.qualifier}）
            </span>
          ) : (
            <span>{preview.fullTechSummary.text}</span>
          )}
        </div>
      )}

      <div className={invalidCombatProjection ? 'ud-portrait-body is-invalid ds-stack-md' : 'ud-portrait-body ds-stack-md'}>
        <CatalogStats
          u={u}
          base={base}
          elite={isE && !alternate}
          meleeForm={Boolean(alternate) && alternate?.kind !== 'barrage'}
          preview={preview ?? undefined}
          showRadar={!invalidCombatProjection}
        />
      </div>

      {alternate ? (
        <FormDifference owner={owner} form={alternate} />
      ) : (
        <>
          <UnitTransportCapacity unit={u} civ={context} />
          <UnitCharge unit={u} base={isE ? base : undefined} />
        </>
      )}
      {preview && (
        <UnitCoreFooter preview={preview} multiCiv={!isSingleCiv} onOpenSim={() => openSimWithPreset(preview.civ, preview.activeAge, preview.simTechIds)} />
      )}
    </div>
  );
}
