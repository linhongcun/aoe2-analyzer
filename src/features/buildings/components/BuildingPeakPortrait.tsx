/** 建筑详情统一条件七轴属性画像、档位/时代切换、另列读数与攻防明细。 */
import { useEffect, useId, useRef, useState } from 'react';
import { civByEn } from '../../../data';
import type { BuildingProfileMode, RemovedBuildingTech } from '../../../domain/buildingConditionState';
import type { BuildingPeakPortraitViewModel } from '../../../domain/buildingPeakPortraitView';
import type { BuildingPeakAxisKey } from '../../../domain/buildingPeakScale';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building } from '../../../domain/types';
import { AgePicker, buildAgeOptions, type AgeNum } from '../../../shared/ui/AgePicker';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { BuildingArmourDetails } from './BuildingArmourDetails';
import { BuildingAttackDetails } from './BuildingAttackDetails';
import { BuildingPeakRadarSvg } from './BuildingPeakRadarSvg';

export const POP_ANCHOR = 'pop';

const AXIS_ICON: Readonly<Record<BuildingPeakAxisKey, IconName>> = {
  hp: 'heart',
  ma: 'shield',
  pa: 'shield-half',
  atk: 'sword',
  rng: 'crosshair',
  gar: 'users',
  los: 'eye',
};

const EXTRA_ICON: Readonly<Record<'pop' | 'rof' | 'minr', IconName>> = {
  pop: 'home',
  rof: 'clock',
  minr: 'crosshair',
};

export interface BuildingPeakPortraitProps {
  readonly b: Building;
  readonly civ: string | null;
  readonly invalidCivKind: 'unknown' | 'unowned' | null;
  readonly unavailableCivZh: string | null;
  readonly singleOwnerEn: string | null;
  readonly singleOwnerZh: string | null;
  readonly age: number;
  readonly minAge: number;
  readonly ageAdjustedTo: number | null;
  readonly profile: BuildingProfileMode;
  readonly selectedTechCount: number;
  readonly removedTechs: readonly RemovedBuildingTech[];
  readonly portrait: BuildingPeakPortraitViewModel;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly armourOpen: boolean;
  readonly onArmourOpenChange: (open: boolean) => void;
  readonly onSelectBase: () => void;
  readonly onSelectFull: (trigger: HTMLElement | null) => void;
  readonly onSelectAge: (age: number) => void;
  readonly onClearCiv: () => void;
  readonly onRequestChangeCiv: (trigger: HTMLElement | null) => void;
  readonly onRetryTrees: () => void;
  readonly onReloadPeak?: () => void;
  readonly onOpenHolders: (axis: BuildingPeakAxisKey, trigger: HTMLElement | null) => void;
  readonly onVerifyAxis?: (axis: BuildingPeakAxisKey, trigger: HTMLElement | null) => void;
}

export function BuildingPeakPortrait({
  b,
  civ,
  invalidCivKind,
  unavailableCivZh,
  singleOwnerEn,
  singleOwnerZh,
  age,
  minAge,
  ageAdjustedTo,
  profile,
  selectedTechCount,
  removedTechs,
  portrait,
  treesPending,
  treesError,
  armourOpen,
  onArmourOpenChange,
  onSelectBase,
  onSelectFull,
  onSelectAge,
  onClearCiv,
  onRequestChangeCiv,
  onRetryTrees,
  onReloadPeak,
  onOpenHolders,
  onVerifyAxis,
}: BuildingPeakPortraitProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [baseCheckOpen, setBaseCheckOpen] = useState(false);
  const helpId = useId();
  const helpBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!helpOpen || typeof document === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setHelpOpen(false);
        helpBtnRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [helpOpen]);

  const civZh = civ ? (civByEn(civ)?.zh ?? civ) : null;
  const availableAges = ([1, 2, 3, 4] as const).filter((a) => a >= minAge);

  const scopeText =
    invalidCivKind === 'unknown'
      ? '无法识别这个文明。当前显示基础属性。'
      : invalidCivKind === 'unowned'
        ? `${unavailableCivZh ?? '所选文明'}没有这座建筑，无法建造${b.zh}。当前显示基础属性。`
        : !civZh
          ? '未指定文明 · 未计文明加成与科技'
          : profile === 'base'
            ? `${civZh} · 无自选科技 · 近似模型`
            : profile === 'full'
              ? `${civZh} · 帝王满科技 · 近似模型`
              : `${civZh} · 自选 ${selectedTechCount} 项 · 近似模型`;

  const helpCopy =
    portrait.mode === 'single-civ'
      ? '差额等于当前值减去同一建筑的基础值。不包含外部队友、驻军或目标护甲。'
      : '差额等于当前值减去同一建筑的基础值。虚线外圈按各文明帝王时代的满科技取峰值。分数表示有效样本数与帝王时代可建文明数。负数、零峰值、缺项或超过参照时只列数值。不包含外部队友、驻军或目标护甲。';

  return (
    <section className="bd-core ds-panel" id="building-core" aria-label="属性画像">
      <div className="bd-portrait-head">
        <div className="bd-portrait-title-row">
          <h2>属性画像</h2>
          <button
            ref={helpBtnRef}
            type="button"
            className="bd-help-btn"
            aria-label="怎么读这张图"
            aria-expanded={helpOpen}
            aria-controls={helpId}
            data-t="portrait-help-btn"
            onClick={() => setHelpOpen((prev) => !prev)}
          >
            <Icon name="circle-help" />
          </button>
        </div>
        <div className="bd-portrait-controls">
          <div className="bd-profile-seg" role="radiogroup" aria-label="属性档位" onKeyDown={radioKeyboard}>
            <button
              type="button"
              role="radio"
              className="bd-seg-btn"
              aria-checked={profile === 'base'}
              tabIndex={profile !== 'full' ? 0 : -1}
              data-t="profile-base"
              onClick={onSelectBase}
            >
              基础属性
            </button>
            <button
              type="button"
              role="radio"
              className="bd-seg-btn"
              aria-checked={profile === 'full'}
              tabIndex={profile === 'full' ? 0 : -1}
              data-t="profile-full"
              onClick={(e) => onSelectFull(e.currentTarget)}
            >
              帝王满科技
            </button>
          </div>
          {civ && availableAges.length > 1 && (
            <AgePicker
              variant="inline"
              inlineStyle="chips"
              compact
              className="bd-age-seg"
              label="当前时代"
              value={String(age)}
              options={buildAgeOptions(availableAges as AgeNum[])}
              onChange={(v) => onSelectAge(Number(v))}
            />
          )}
          {singleOwnerEn && civ && (
            <button type="button" className="bd-btn bd-clear-single-btn" data-t="clear-single-civ" onClick={onClearCiv}>
              清除
            </button>
          )}
        </div>
      </div>

      {helpOpen && (
        <div id={helpId} className="bd-help-popover" data-t="portrait-help-panel">
          <div className="bd-help-popover-head">
            <strong>怎么读这张图</strong>
            <button
              type="button"
              className="bd-btn bd-help-close"
              onClick={() => {
                setHelpOpen(false);
                helpBtnRef.current?.focus();
              }}
            >
              收起
            </button>
          </div>
          <p>{helpCopy}</p>
        </div>
      )}

      <div className="bd-scope-row">
        <p className="bd-kicker bd-scope-text" data-t="civ-scope">
          {scopeText}
        </p>
        {invalidCivKind && (
          <button type="button" className="bd-btn bd-scope-action" data-t="invalid-civ-recover" onClick={(e) => onRequestChangeCiv(e.currentTarget)}>
            {singleOwnerZh ? `改选${singleOwnerZh}` : '改选文明'}
          </button>
        )}
        {civZh && profile === 'base' && (
          <button type="button" className="bd-link-btn" aria-expanded={baseCheckOpen} onClick={() => setBaseCheckOpen((prev) => !prev)}>
            核对基础属性与计入项
          </button>
        )}
      </div>

      {baseCheckOpen && civZh && profile === 'base' && (
        <div className="bd-base-check" data-t="base-check-panel">
          <p>
            当前为 {civZh} 在{AGE_ZH[age] ?? `第 ${age} 时代`}
            的无自选科技模型：已计入该时代自动效果、文明被动与本方常驻团队加成各一次，未计自选科技、外部队友、驻军或目标护甲。
          </p>
        </div>
      )}

      {ageAdjustedTo !== null && (
        <p className="bd-inline-notice" data-t="age-adjusted-note">
          已调整至{AGE_ZH[ageAdjustedTo] ?? `第 ${ageAdjustedTo} 时代`}。
        </p>
      )}

      {portrait.singleCivNote && (
        <p className="bd-inline-notice" data-t="single-civ-note">
          {portrait.singleCivNote}
        </p>
      )}

      {portrait.dockNote && (
        <p className="bd-inline-notice" data-t="dock-note">
          {portrait.dockNote}
        </p>
      )}

      {treesPending && (
        <p className="bd-inline-notice" data-t="trees-pending">
          正在读取文明数据，基础属性仍可查。
        </p>
      )}

      {treesError && (
        <div className="bd-inline-notice is-warn" role="alert" data-t="trees-error">
          <span>文明数据未能读取，基础属性仍可查。</span>
          <button type="button" className="bd-btn" onClick={onRetryTrees}>
            <Icon name="rotate-ccw" />
            <span>重试</span>
          </button>
        </div>
      )}

      {portrait.losNotice && (
        <div className="bd-inline-notice is-warn" data-t="los-notice">
          <span>{portrait.losNotice}</span>
          {onReloadPeak && (
            <button type="button" className="bd-btn" onClick={onReloadPeak}>
              重新读取
            </button>
          )}
        </div>
      )}

      {removedTechs.length > 0 && (
        <details className="bd-removed-techs" data-t="removed-techs-notice">
          <summary>已移除不适用的科技（{removedTechs.length} 项）</summary>
          <ul>
            {removedTechs.map((item) => (
              <li key={item.id}>
                {item.zh}：{item.reason}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className={`bd-portrait-body${portrait.geometry.canRenderPolygon ? ' has-radar' : ''}`}>
        {portrait.geometry.canRenderPolygon ? (
          <BuildingPeakRadarSvg portrait={portrait} onVerifyAxis={onVerifyAxis} />
        ) : (
          portrait.mode === 'multi-civ' &&
          !treesPending &&
          !treesError &&
          portrait.geometry.plottableCount < 3 && (
            <p className="bd-kicker bd-radar-fallback" data-t="radar-fallback">
              只画可比较的轴，缺口请查对应数值。各项峰值可能来自不同文明，不能合成一套配置。
            </p>
          )
        )}

        <div className="bd-stat-grid bd-peak-grid" data-t="building-peak-grid">
          {portrait.cells.map((cell) => {
            const showCov =
              portrait.mode === 'multi-civ' && cell.applicable && cell.refStatus !== 'loading' && cell.refStatus !== 'error' && cell.refStatus !== 'single-civ';
            return (
              <div key={cell.key} className={`bd-stat bd-peak-cell${!cell.applicable ? ' is-na' : ''}`} data-stat={cell.key} data-ref-status={cell.refStatus}>
                <div className="bd-peak-cell-head">
                  <span className="bd-stat-lab ds-row ds-muted-sm">
                    <Icon name={AXIS_ICON[cell.key]} />
                    {cell.label}
                  </span>
                  {showCov && (
                    <span className="bd-peak-cov num nw" aria-label={`有效样本 ${cell.validCount}，帝王可建 ${cell.expectedCount}`}>
                      {cell.validCount}/{cell.expectedCount}
                    </span>
                  )}
                </div>

                <div className="bd-peak-val-row">
                  <span className="bd-stat-val num nw" data-t="stat-value">
                    {cell.currentText}
                  </span>
                  {cell.deltaText !== null && (
                    <span className={`bd-peak-delta num nw${cell.deltaValue !== null && cell.deltaValue !== 0 ? ' is-changed' : ''}`} data-t="stat-delta">
                      {cell.deltaText}
                    </span>
                  )}
                </div>

                {cell.ratio !== null && (
                  <div className="bd-peak-bar" aria-hidden="true">
                    <span className="bd-peak-bar-fill" style={{ width: `${Math.min(100, Math.max(0, cell.ratio * 100))}%` }} />
                  </div>
                )}

                {cell.exceedsPeak && <p className="bd-peak-sub">当前值超出帝王参照，仅列实值。</p>}

                {cell.canOpenHolders && cell.peakSummaryText ? (
                  <button type="button" className="bd-peak-trigger" data-peak-axis={cell.key} onClick={(e) => onOpenHolders(cell.key, e.currentTarget)}>
                    <span>{cell.peakSummaryText}</span>
                    <Icon name="chevron-right" />
                  </button>
                ) : cell.peakSummaryText ? (
                  <p className="bd-peak-meta">{cell.peakSummaryText}</p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {portrait.extraStats.length > 0 && (
        <div className="bd-extra-stats" data-t="building-extra-stats">
          {portrait.extraStats.map((item) =>
            item.anchorId === POP_ANCHOR ? (
              <div key={item.key} id={POP_ANCHOR} className="bd-extra-stat" data-stat={item.key}>
                <span className="bd-stat-lab ds-row ds-muted-sm">
                  <Icon name={EXTRA_ICON[item.key]} />
                  {item.label}
                </span>
                <span className="bd-extra-val num nw">{item.valueText}</span>
              </div>
            ) : (
              <div key={item.key} className="bd-extra-stat" data-stat={item.key}>
                <span className="bd-stat-lab ds-row ds-muted-sm">
                  <Icon name={EXTRA_ICON[item.key]} />
                  {item.label}
                </span>
                <span className="bd-extra-val num nw">{item.valueText}</span>
              </div>
            ),
          )}
        </div>
      )}

      <BuildingArmourDetails armours={b.armours} buildingId={b.id} open={armourOpen} onOpenChange={onArmourOpenChange} />
      <BuildingAttackDetails atk={b.atk} atks={b.atks} />
    </section>
  );
}
