import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { civByEn } from '../../../data';
import { makeSimContext } from '../../../domain/simulator';
import type { Civ, Tech, Trees, Unit, UnitForm } from '../../../domain/types';
import { buildUnitCorePreview, type UnitCoreMode, type UnitCorePreviewResult } from '../../../domain/unitCorePreview';
import { AgeImg, CivIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { FormDifference } from './UnitForms';
import { UnitCharge } from './UnitCharge';
import { UnitCoreFooter } from './UnitCoreFooter';
import { UnitTransportCapacity } from './UnitTransportCapacity';
import { CatalogStats } from './unitDetailParts';
import './unit-core-preview.css';

const MODES: { id: UnitCoreMode; label: string }[] = [
  { id: 'base', label: '基础属性' },
  { id: 'civ-bonus', label: '文明加成' },
  { id: 'full-tech', label: '帝王满科技' },
];
const AGE_SHORT: Record<number, string> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };

function moveRadio(event: KeyboardEvent<HTMLElement>, values: readonly string[], current: string, select: (value: string) => void, disabled = false) {
  if (disabled) return;
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  const index = values.indexOf(current);
  const next =
    event.key === 'Home'
      ? values[0]
      : event.key === 'End'
        ? values[values.length - 1]
        : values[(index + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) + values.length) % values.length];
  if (!next || next === current) return;
  const root = (event.currentTarget.closest('[role="radiogroup"]') ?? document) as ParentNode;
  select(next);
  requestAnimationFrame(() => {
    (root.querySelector(`[role="radio"][data-value="${next}"]`) as HTMLButtonElement | null)?.focus();
  });
}

function Banner({
  tone,
  icon,
  role,
  title,
  children,
  action,
  dataT,
}: {
  tone: 'info' | 'warn' | 'bad';
  icon: IconName;
  role: 'status' | 'alert';
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  dataT: string;
}) {
  return (
    <div className={`ud-core-banner is-${tone}`} role={role} data-t={dataT}>
      <Icon name={icon} />
      <div>
        <strong>{title}</strong>
        {children ? <p>{children}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function UnitCorePanel({
  u,
  owner,
  base,
  alternate,
  isE,
  context,
  canTrain,
  invalidCombatProjection,
  techs,
  resources,
  setCiv,
  openSimWithPreset,
}: {
  u: Unit;
  owner: Unit;
  base: Unit;
  alternate: UnitForm | null;
  isE: boolean;
  context?: Civ;
  canTrain: boolean;
  invalidCombatProjection: boolean;
  techs: Tech[];
  resources: { trees: Trees | null; treesPending: boolean; treesError: boolean; retryTrees: () => void };
  setCiv: (en: string) => void;
  openSimWithPreset: (civ: string, age: number, techIds: readonly number[]) => void;
}) {
  const [modeState, setModeState] = useState<{ familyId: number; mode: UnitCoreMode }>({ familyId: base.id, mode: 'base' });
  const [ageState, setAgeState] = useState<{ unitId: number; civ: string; age: number } | null>(null);
  const isSingleCiv = Boolean(alternate) || u.civs.length === 1;
  const cannotTrain = !alternate && Boolean(context) && !canTrain;
  const effectiveCiv = cannotTrain ? null : isSingleCiv ? (u.civs[0] ?? null) : context && canTrain ? context.en : null;
  const sameFamily = modeState.familyId === base.id;
  const effectiveMode: UnitCoreMode = invalidCombatProjection || !sameFamily ? 'base' : modeState.mode;
  const { trees, treesPending, treesError, retryTrees } = resources;
  const requestedAge = ageState && effectiveCiv && ageState.unitId === u.id && ageState.civ === effectiveCiv ? ageState.age : undefined;
  const ready = effectiveMode !== 'base' && Boolean(effectiveCiv && trees) && !cannotTrain && !invalidCombatProjection && !treesError && !treesPending;
  const simCtx = useMemo(() => (trees ? makeSimContext(techs, trees) : null), [techs, trees]);
  const preview = useMemo<UnitCorePreviewResult | null>(() => {
    if (!ready || !effectiveCiv || !simCtx) return null;
    return buildUnitCorePreview({ ctx: simCtx, unit: u, owner, civ: effectiveCiv, mode: effectiveMode as 'civ-bonus' | 'full-tech', requestedAge });
  }, [ready, effectiveCiv, simCtx, u, owner, effectiveMode, requestedAge]);

  const selectMode = (mode: string) => {
    if (invalidCombatProjection && mode !== 'base') return;
    setModeState({ familyId: base.id, mode: mode as UnitCoreMode });
  };
  const openCoreCivPicker = () => {
    const trigger = document.getElementById('unit-core-civ');
    if (!trigger) return;
    trigger.focus();
    if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
  };
  const lockedCiv = civByEn(isSingleCiv ? (u.civs[0] ?? '') : (effectiveCiv ?? ''));
  const guided = effectiveMode !== 'base' && !effectiveCiv && !cannotTrain && !invalidCombatProjection;

  let banner: ReactNode = null;
  if (invalidCombatProjection) {
    banner = (
      <Banner
        tone="bad"
        icon="triangle-alert"
        role="alert"
        title="本单位攻击或护甲类别资料异常，已停用加成与满科技计算，仅展示目录基础属性。"
        dataT="unit-core-invalid"
      />
    );
  } else if (cannotTrain && context) {
    const ownerCiv = u.civs[0];
    banner = (
      <Banner
        tone="warn"
        icon="triangle-alert"
        role="alert"
        title={`${context.zh}无法训练${u.zh}，当前维持目录基础属性`}
        dataT="unit-core-cannot-train"
        action={
          <button
            type="button"
            className="ud-btn"
            onClick={() => {
              if (isSingleCiv) {
                if (ownerCiv) setCiv(ownerCiv);
              } else {
                openCoreCivPicker();
              }
            }}
          >
            {isSingleCiv ? `切回${(ownerCiv ? civByEn(ownerCiv)?.zh : undefined) ?? '归属文明'}` : '切换可用文明'}
          </button>
        }
      >
        {isSingleCiv
          ? '已拦截不可训练文明的加成与满科技计算；可一键切回归属文明查看加成与满科技。'
          : `已拦截不可训练文明的加成与满科技计算；请选择可训练${u.zh}的文明以查看实算结果。`}
      </Banner>
    );
  } else if (guided) {
    banner = (
      <Banner
        tone="info"
        icon="info"
        role="status"
        title={
          <>
            请先选择可训练{u.zh}的文明（共 <span className="num nw">{u.civs.length} 个</span>可用文明）
          </>
        }
        dataT="unit-core-guide"
        action={
          <button type="button" className="ud-btn" onClick={openCoreCivPicker}>
            选择可用文明
          </button>
        }
      >
        不同文明的科技树与被动加成各异，本站不构造无归属文明的通用满科技；下方暂保留目录基础属性。
      </Banner>
    );
  } else if (effectiveMode !== 'base' && treesError) {
    banner = (
      <Banner
        tone="bad"
        icon="circle-alert"
        role="alert"
        title="科技树资料加载失败，暂无法计算加成与满科技"
        dataT="unit-core-trees-error"
        action={
          <button type="button" className="ud-btn" onClick={retryTrees} disabled={treesPending}>
            {treesPending ? '正在重试…' : '重试科技树'}
          </button>
        }
      >
        目录基础属性仍可正常查看，可点击重试恢复。
      </Banner>
    );
  } else if (effectiveMode !== 'base' && (treesPending || !trees)) {
    banner = (
      <Banner tone="info" icon="refresh-cw" role="status" title="正在加载文明科技树，稍后自动显示计算结果" dataT="unit-core-trees-loading">
        加载完成前，下方暂保留目录基础属性。
      </Banner>
    );
  }

  return (
    <div className="ud-stats">
      <div className="ud-core-head">
        <div className="ud-core-title-group">
          <h2>核心属性</h2>
          {isSingleCiv ? (
            lockedCiv ? (
              <span className="ud-core-civ-badge" data-t="unit-core-civ-badge">
                <CivIcon c={lockedCiv} alt="" />
                <span>{lockedCiv.zh}</span>
              </span>
            ) : null
          ) : (
            <span className={guided ? 'ud-core-civ-pick is-guided' : 'ud-core-civ-pick'}>
              <CivPicker
                id="unit-core-civ"
                label="可用文明"
                emptyText="选择文明"
                hideEmptyIcon
                compactTrigger
                allowed={u.civs}
                value={canTrain && context ? context.en : ''}
                onChange={setCiv}
              />
            </span>
          )}
        </div>
        <div className="ud-core-modes" role="radiogroup" aria-label="属性视图模式" data-t="unit-core-modes">
          {MODES.map((mode) => {
            const checked = effectiveMode === mode.id;
            const disabled = invalidCombatProjection && mode.id !== 'base';
            return (
              <button
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                disabled={disabled}
                data-mode={mode.id}
                data-value={mode.id}
                className={checked ? 'on' : undefined}
                key={mode.id}
                onClick={() => selectMode(mode.id)}
                onKeyDown={(event) =>
                  moveRadio(
                    event,
                    MODES.map((x) => x.id),
                    effectiveMode,
                    selectMode,
                    invalidCombatProjection,
                  )
                }
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>
      {banner}
      {preview?.mode === 'civ-bonus' && preview.availableAges.length > 0 && (
        <div className="ud-core-subbar" data-t="unit-core-agebar">
          <div className="ud-core-age-wrap">
            <span className="ud-core-sub-lab">加成时代</span>
            <div className="ud-core-ages" role="radiogroup" aria-label="文明加成查看时代">
              {preview.availableAges.map((age) => {
                const checked = preview.activeAge === age;
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
                    data-age={age}
                    data-value={String(age)}
                    className={checked ? 'on' : undefined}
                    key={age}
                    onClick={() => setAgeState({ unitId: u.id, civ: preview.civ, age })}
                    onKeyDown={(event) =>
                      moveRadio(event, preview.availableAges.map(String), String(preview.activeAge), (value) =>
                        setAgeState({ unitId: u.id, civ: preview.civ, age: Number(value) }),
                      )
                    }
                  >
                    <AgeImg age={age} className="ud-core-age-ico" />
                    <span>{AGE_SHORT[age] ?? age}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <span className="ud-core-sub-note">
            <span className="num nw">0 科技</span> · 仅计常驻被动与升时代变化
          </span>
        </div>
      )}
      {preview?.mode === 'full-tech' && preview.fullTechSummary && (
        <div className="ud-core-subbar is-full" data-t="unit-core-full-bar">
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
      <CatalogStats u={u} base={base} elite={isE && !alternate} meleeForm={!!alternate && alternate.kind !== 'barrage'} preview={preview ?? undefined} />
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
