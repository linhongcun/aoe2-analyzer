/** 单位详情首屏「实时战力画像」主工作卡：口径预设、武器与对比类型切换、同类雷达、8 格数值、攻击节奏与样本弹层。 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatAttackDelaySeconds } from '../../../domain/attackDelayFormat';
import { DPS_UNAVAILABLE_REASON } from '../../../domain/duel';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import type { Unit, UnitForm } from '../../../domain/types';
import { fmtFixed2, fmtTrim2, type UnitCoreMode } from '../../../domain/unitCorePreview';
import type { PeerStatAxisKey } from '../../../domain/unitPeerRadar';
import type { PeerComparisonResult } from '../../../domain/unitPeers';
import { unitHasAttack } from '../../../domain/unitPortrait';
import { AgeImg, CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { openUnitCivFrom } from '../unitCivGuide';
import type { UnitFormAnchorRequest } from '../unitFormAnchor';
import type { UnitCoreStateResult } from '../useUnitCoreState';
import { DisplayedReloadNote } from './DisplayedReloadNote';
import { FormDifference } from './UnitForms';
import { UnitCharge } from './UnitCharge';
import { UnitCoreBanner } from './UnitCoreBanners';
import { UnitCoreFooter } from './UnitCoreFooter';
import { UnitFormArchetypeSwitch, type TargetLinkSpec } from './UnitFormArchetypeSwitch';
import { UnitPeerRadarSvg } from './UnitPeerRadarSvg';
import { UnitPeerSampleModal, type PeerSampleModalState } from './UnitPeerSampleModal';
import { UnitPeerStatGrid } from './UnitPeerStatGrid';
import { UnitTransportCapacity } from './UnitTransportCapacity';
import { CoreDeltaParts } from './unitCoreDeltaParts';
import './unit-core.css';
import './unit-peer-radar.css';

const MODES: readonly { id: Exclude<UnitCoreMode, 'custom'>; label: string }[] = [
  { id: 'base', label: '基础属性' },
  { id: 'civ-bonus', label: '文明加成' },
  { id: 'full-tech', label: '帝王满科技' },
];

const ageShort = (age: number) => AGE_SHORT_ZH[age as keyof typeof AGE_SHORT_ZH] ?? String(age);

export interface UnitCorePanelProps {
  readonly u: Unit;
  readonly owner: Unit;
  readonly base: Unit;
  readonly elite: Unit | undefined;
  readonly alternate: UnitForm | null;
  readonly isE: boolean;
  readonly invalidCombatProjection: boolean;
  readonly peerComparison: PeerComparisonResult | null;
  readonly resources: { treesPending: boolean; treesError: boolean; retryTrees: () => void };
  readonly state: UnitCoreStateResult;
  readonly setCiv: (en: string) => void;
  readonly targetLinkFor: (targetId: number) => TargetLinkSpec;
  readonly onTransitionNotice?: (targetId: number, notice: string | null) => void;
  readonly captureFormSwitch?: (request: UnitFormAnchorRequest) => void;
  readonly openSimWithPreset: (civ: string, age: number, techIds: readonly number[]) => void;
}

export function UnitCorePanel({
  u, owner, base, elite, alternate, isE, invalidCombatProjection, peerComparison,
  resources, state, setCiv, targetLinkFor, onTransitionNotice, captureFormSwitch, openSimWithPreset,
}: UnitCorePanelProps) {
  const { treesPending, treesError, retryTrees } = resources;
  const {
    isSingleCiv, cannotTrain, invalidCiv, lockedCiv, treesReady, waitingTrees,
    fullTechIds, effectiveMode, preview, peerReference, portraitView, selectedCount, guided, needTrees, selectMode,
  } = state;

  const [modalState, setModalState] = useState<{ unitId: number; modal: PeerSampleModalState } | null>(null);
  const modalTriggerRef = useRef<HTMLElement | null>(null);

  const openModal = useCallback((next: PeerSampleModalState, trigger: HTMLElement | null) => {
    modalTriggerRef.current = trigger;
    setModalState({ unitId: u.id, modal: next });
  }, [u.id]);

  const closeModal = useCallback(() => {
    setModalState(null);
    const trigger = modalTriggerRef.current;
    modalTriggerRef.current = null;
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : document.getElementById('unit-core-title'))?.focus());
  }, []);

  const referenceState = !peerComparison ? 'no-table' : treesError ? 'error' : !treesReady ? 'loading' : 'ready';
  if (modalState && (modalState.unitId !== u.id || referenceState !== 'ready')) {
    setModalState(null);
  }
  const modal = modalState && modalState.unitId === u.id && referenceState === 'ready' ? modalState.modal : null;

  useEffect(() => {
    if (!modal) modalTriggerRef.current = null;
  }, [modal]);
  const modePillText = waitingTrees ? '待恢复'
    : effectiveMode === 'custom' ? <>自选科技 · 已选 <span className="num nw">{selectedCount} 项</span></>
    : effectiveMode === 'full-tech' ? <>帝王满科技 · <span className="num nw">{preview?.sources.appliedTechs.length ?? fullTechIds.length} 项</span></>
    : effectiveMode === 'civ-bonus' && preview ? <>{ageShort(preview.activeAge)} · <span className="num nw">0 科技</span></>
    : '基础属性 · 未计文明加成';

  const hasAttack = unitHasAttack(u);
  const packed = u.id === 331;
  const canShowInterval = packed || hasAttack;
  const rof = preview?.rof;
  const repeats = preview ? rof?.applicable === true : canShowInterval && u.rof > 0;
  const rofValue = preview ? rof?.valueText : fmtFixed2(u.rof);
  const delay = u.attackDelaySeconds;
  const hasDelay = typeof delay === 'number' && Number.isFinite(delay) && delay >= 0;
  const accVal = preview ? preview.simStats.acc : u.acc;

  return (
    <div className="ud-stats">
      <div className="ud-core-head ds-row-wrap-between">
        <div className="ud-core-title-group">
          <h2 id="unit-core-title" tabIndex={-1}>实时战力画像</h2>
          {lockedCiv && (isSingleCiv ? (
            <span className="ud-core-civ-badge" data-t="unit-core-civ-badge">
              <CivIcon c={lockedCiv} alt="" /><span>{lockedCiv.zh}</span>
            </span>
          ) : (
            <button type="button" className="ud-core-civ-badge is-clickable" data-t="unit-core-civ-badge" onClick={(e) => openUnitCivFrom('unit-core-title', e.currentTarget)}>
              <CivIcon c={lockedCiv} alt="" /><span>{lockedCiv.zh}</span><Icon name="chevron-down" />
            </button>
          ))}
          <span className={`ud-core-mode-pill${!waitingTrees && effectiveMode === 'custom' ? ' is-custom' : ''} ds-inline-sm ds-field-label`} data-t="unit-core-mode-pill">
            {modePillText}
          </span>
        </div>
        <div className="ud-core-modes" role="radiogroup" aria-label="属性视图模式" data-t="unit-core-modes" onKeyDown={radioKeyboard}>
          {MODES.map((mode, idx) => {
            const checked = effectiveMode === mode.id;
            const disabled = invalidCombatProjection && mode.id !== 'base';
            return (
              <button
                key={mode.id} type="button" role="radio" aria-checked={checked} disabled={disabled}
                tabIndex={checked || (effectiveMode === 'custom' && idx === 0 && !disabled) ? 0 : -1}
                data-mode={mode.id} data-value={mode.id} className={checked ? 'is-on' : undefined}
                onClick={() => selectMode(mode.id)}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      <UnitCoreBanner
        u={u} owner={owner} isSingleCiv={isSingleCiv} invalidCiv={invalidCiv} cannotTrain={cannotTrain}
        invalidCombatProjection={invalidCombatProjection} guided={guided} needTrees={needTrees}
        treesReady={treesReady} treesPending={treesPending} treesError={treesError} retryTrees={retryTrees} setCiv={setCiv}
      />

      <UnitFormArchetypeSwitch
        u={u} owner={owner} base={base} elite={elite} alternate={alternate} isE={isE}
        peerComparison={peerComparison} peerReference={peerReference} referenceState={referenceState}
        targetLinkFor={targetLinkFor} onTransitionNotice={onTransitionNotice} captureFormSwitch={captureFormSwitch}
      />

      {preview?.mode === 'full-tech' && preview.fullTechSummary && (
        <div className="ud-core-subbar is-full ds-subcard ds-row-wrap-between ds-text2-sm" data-t="unit-core-full-bar">
          <AgeImg age={4} className="ud-core-age-ico" />
          {preview.fullTechSummary.hasTechs ? (
            <span>
              帝王时代 · 已计入{preview.civZh}全部 <span className="num nw">{preview.fullTechSummary.techCount} 项</span>生效科技（{preview.fullTechSummary.qualifier}）
            </span>
          ) : <span>{preview.fullTechSummary.text}</span>}
        </div>
      )}

      {portraitView && (
        <div className={`ud-peer-stage${invalidCombatProjection || referenceState === 'no-table' ? ' is-no-radar' : ''}`} data-t="unit-core-radar-stage">
          {!invalidCombatProjection && (
            <UnitPeerRadarSvg view={portraitView} referenceState={referenceState} onOpenOverview={(trigger) => openModal({ kind: 'overview' }, trigger)} />
          )}
          <UnitPeerStatGrid
            u={u} preview={preview} view={portraitView} referenceState={referenceState}
            onInspectAxis={(axisKey: PeerStatAxisKey, trigger) => openModal({ kind: 'axis', axisKey }, trigger)}
          />
        </div>
      )}

      <div className="ud-rhythm-strip" role="group" aria-label={preview ? preview.timingHeading : '攻击节奏'}>
        <div className="ud-stat ud-rhythm-item" data-stat="rof">
          <div className="ud-stat-lab"><Icon name="clock" /><span>{packed ? '攻击间隔（展开态）' : '攻击间隔'}</span></div>
          <div className="ud-stat-val">
            {repeats ? <span className="num nw">{rofValue}{packed ? '秒' : ' 秒'}</span>
              : canShowInterval ? <span className="ud-stat-reason" data-t="rof-reason">{DPS_UNAVAILABLE_REASON}</span>
              : <span className="ud-stat-reason">不适用：无普通攻击</span>}
          </div>
          {repeats && rof?.delta ? <CoreDeltaParts parts={rof.delta.parts} inline /> : null}
        </div>

        {hasAttack && !packed && (
          <div className="ud-stat ud-rhythm-item" data-stat="attack-delay">
            <div className="ud-stat-lab"><Icon name="sword" /><span>出手前摇</span></div>
            <div className="ud-stat-val">
              {hasDelay ? <span className="num nw">{formatAttackDelaySeconds(delay)} 秒</span> : <span className="ud-stat-reason">暂无数据</span>}
            </div>
          </div>
        )}

        {hasAttack && accVal > 0 && (
          <div className="ud-stat ud-rhythm-item" data-stat="acc">
            <div className="ud-stat-lab"><Icon name="crosshair" /><span>命中率</span></div>
            <div className="ud-stat-val"><span className="num nw">{fmtTrim2(accVal)}%</span></div>
          </div>
        )}
      </div>

      <DisplayedReloadNote unit={u} hasAttack={hasAttack} />
      {alternate ? <FormDifference owner={owner} form={alternate} /> : (
        <>
          <UnitTransportCapacity unit={u} civ={lockedCiv ?? undefined} />
          <UnitCharge unit={u} base={isE ? base : undefined} />
        </>
      )}
      {preview && (
        <UnitCoreFooter preview={preview} multiCiv={!isSingleCiv} onOpenSim={() => openSimWithPreset(preview.civ, preview.activeAge, preview.simTechIds)} />
      )}
      <UnitPeerSampleModal modal={modal} reference={peerReference} view={portraitView} onClose={closeModal} />
    </div>
  );
}
