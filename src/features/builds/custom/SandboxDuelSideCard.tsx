/**
 * 导出预览确认层：快照侧（A 侧 / A/B 模式的 B 侧）阵容核对卡（issue 1959）。
 * 覆盖 Generic CivPicker 拦截、0 兵跳首兵、超 3 种主力勾选、混编上下移行序、超 200 缩放/手调与 C5 显式军科。
 */
import { useMemo } from 'react';
import { civByEn, civs, type Core } from '../../../data';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { civSupportsSnapshotUnits, formatSandboxClock } from '../../../domain/sandboxDuelExport';
import type { SandboxDuelSidePlan } from '../../../domain/sandboxDuelTypes';
import type { Trees } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitAvatar } from '../../../shared/ui/UnitOptionPicker';

export interface SandboxDuelSideCardProps {
  readonly side: 'a' | 'b';
  readonly headingTag: string;
  readonly label: string;
  readonly plan: SandboxDuelSidePlan;
  readonly core: Core;
  readonly trees: Trees;
  readonly civOverride: string | undefined;
  readonly includeScoutRequested: boolean;
  readonly manualQtyDrafts: Readonly<Record<number, string>>;
  readonly onCivOverrideChange: (civ: string) => void;
  readonly onJumpFirstUnit: (sec: number) => void;
  readonly onToggleCandidate: (unitId: number, checked: boolean) => void;
  readonly onMoveRow: (unitId: number, delta: -1 | 1) => void;
  readonly onCapModeChange: (mode: 'scale' | 'manual') => void;
  readonly onManualQtyChange: (unitId: number, raw: string) => void;
}

function rankLabel(idx: number, total: number): string {
  if (idx === 0) return '第 1 排 · 前排';
  if (idx === total - 1) return `第 ${idx + 1} 排 · 后排`;
  return `第 ${idx + 1} 排 · 中排`;
}

export function SandboxDuelSideCard({
  side,
  headingTag,
  label,
  plan,
  core,
  trees,
  civOverride,
  includeScoutRequested,
  manualQtyDrafts,
  onCivOverrideChange,
  onJumpFirstUnit,
  onToggleCandidate,
  onMoveRow,
  onCapModeChange,
  onManualQtyChange,
}: SandboxDuelSideCardProps) {
  const civObj = !plan.isGeneric ? civByEn(plan.civ) : undefined;
  const ageZh = `${AGE_SHORT_ZH[plan.age]}时代`;
  const selectedCount = plan.eligibleCandidates.filter((c) => c.selected).length;
  const selectionBlocker = plan.blockers.find((b) => b.code === 'invalid_selection');

  const civSupportMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof civSupportsSnapshotUnits>>();
    if (plan.requiredUnitIdsForCivCheck.length === 0) return map;
    for (const c of civs) {
      map.set(c.en, civSupportsSnapshotUnits(core, trees, c.en, plan.requiredUnitIdsForCivCheck, plan.age));
    }
    return map;
  }, [core, trees, plan.requiredUnitIdsForCivCheck, plan.age]);
  const civSupportFor = (en: string) => civSupportMap.get(en) ?? { supported: true, missingUnitIds: [], missingUnitNames: [] };

  const pickerValue = civOverride && civOverride !== 'Generic' ? civOverride : '';
  const showGenericBox = plan.isGeneric || plan.resolvedFromGeneric;

  return (
    <section className={`sde-side-card sde-side-${side}`} aria-labelledby={`sde-side-title-${side}`} data-testid={`sde-side-${side}`}>
      <header className="sde-side-head">
        <div className="sde-side-title-wrap">
          <span className="sde-side-tag nw">{headingTag}</span>
          <h3 id={`sde-side-title-${side}`} className="sde-side-title">
            {label}
          </h3>
        </div>
        <div className="sde-side-meta">
          <span className="sde-civ-chip">
            {civObj && <CivIcon c={civObj} />}
            <span>{plan.civZh}</span>
          </span>
          <span className="sde-age-chip nw">{ageZh}</span>
          {plan.resolvedFromGeneric && (
            <span className="sde-resolved-badge nw" data-testid={`sde-generic-resolved-${side}`}>
              已从通用指定
            </span>
          )}
        </div>
      </header>

      {showGenericBox && (
        <div className={`ds-grid-sm sde-generic-box ${plan.isGeneric ? 'is-warn' : 'is-resolved'}`} data-testid={`sde-generic-box-${side}`}>
          {plan.isGeneric ? (
            <p className="sde-generic-prompt ds-row-sm">
              <Icon name="triangle-alert" />
              <span>单位 PK 不接受通用文明（混编拒算、单兵会静默换文明），请先指定具体对战文明：</span>
            </p>
          ) : (
            <p className="sde-generic-prompt is-ok ds-row-sm">
              <Icon name="check" />
              <span>已指定具体对战文明（可随时切换其他兼容文明）：</span>
            </p>
          )}
          <CivPicker
            id={`sde-civ-${side}`}
            value={pickerValue}
            onChange={onCivOverrideChange}
            label={`${headingTag}具体对战文明`}
            emptyText="选择具体对战文明"
            isEnabled={(en) => civSupportFor(en).supported}
            disabledGroup="缺少本方案已成军兵种"
            disabledNoteFor={(en) => civSupportFor(en).reasonZh}
            invalid={plan.isGeneric}
          />
        </div>
      )}

      {includeScoutRequested && !plan.startingScout.available && plan.startingScout.disabledReasonZh && (
        <p className="sde-side-scout-skip" data-testid={`sde-scout-skip-${side}`}>
          未计入初始侦察单位：{plan.startingScout.disabledReasonZh}
        </p>
      )}

      {plan.eligibleCandidates.length === 0 ? (
        <div className="sde-empty-box" data-testid={`sde-empty-${side}`}>
          <p className="sde-empty-title">
            <Icon name="ban" />
            <span>
              <span className="num nw">{formatSandboxClock(plan.atSec ?? 0)}</span> 尚无已成军可战部队
            </span>
          </p>
          {plan.inTraining.length > 0 ? (
            <p className="sde-empty-desc">
              此时刻仅有在训部队（如 {plan.inTraining[0]!.unitZh} <span className="num nw">× {plan.inTraining[0]!.count}</span>
              ）或辅助/经济单位；单位 PK 不接受 <span className="num nw">0</span> 兵开战。
            </p>
          ) : plan.omittedUnits.length > 0 ? (
            <p className="sde-empty-desc">
              此时刻仅有辅助或不可战单位；单位 PK 不接受 <span className="num nw">0</span> 兵开战。
            </p>
          ) : null}
          {plan.firstCombatUnitAt !== null ? (
            <button type="button" className="sde-jump-btn ds-row-sm" data-testid={`sde-jump-first-${side}`} onClick={() => onJumpFirstUnit(plan.firstCombatUnitAt!)}>
              <Icon name="clock" />
              <span>
                跳至首兵成军时刻（<span className="num nw">{formatSandboxClock(plan.firstCombatUnitAt)}</span>）
              </span>
            </button>
          ) : (
            <p className="sde-empty-desc">
              该方案全程未规划可战军事产线（纯经济扩张）；可更换方案，或勾选上方「计入初始侦察单位（<span className="num nw">+1</span>）」仅以侦察单位验算。
            </p>
          )}
        </div>
      ) : (
        <>
          {plan.eligibleCandidates.length > 3 && (
            <div className="sde-cand-box ds-surface-2 ds-grid-sm" data-testid={`sde-candidates-${side}`}>
              <div className="sde-cand-head">
                <span>
                  检测到 <span className="num nw">{plan.eligibleCandidates.length}</span> 种可战兵种，混编最多支持 <span className="num nw">3</span> 行主力
                </span>
                <span className="sde-cand-count num nw">已选 {selectedCount} / 3</span>
              </div>
              <div className="sde-cand-grid">
                {plan.eligibleCandidates.map((cand) => {
                  const disableNewCheck = !cand.selected && selectedCount >= 3;
                  return (
                    <label key={cand.unitId} className={`ds-surface ds-row sde-cand-item${cand.selected ? ' is-on' : ''}`}>
                      <input
                        type="checkbox"
                        checked={cand.selected}
                        disabled={disableNewCheck}
                        onChange={(e) => onToggleCandidate(cand.unitId, e.currentTarget.checked)}
                      />
                      <UnitAvatar pic={cand.unit.pic} zh={cand.unit.zh} size="sm" />
                      <span className="sde-cand-info">
                        <span className="sde-cand-name">
                          {cand.unit.zh} <span className="num nw">× {cand.rawCount}</span>
                        </span>
                        <span className="sde-cand-cost ds-text2-xs">
                          总造价 <span className="num nw">{Math.round(cand.totalEffectiveCost)}</span>
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {selectionBlocker && <p className="sde-field-err">{selectionBlocker.messageZh}</p>}
            </div>
          )}

          {plan.overCap && (
            <div className="sde-cap-box ds-surface-2 ds-grid-sm" data-testid={`sde-overcap-${side}`}>
              <p className="sde-cap-title">
                <Icon name="triangle-alert" />
                <span>
                  已选主力共 <span className="num nw">{plan.rawSelectedTotal}</span> 人，超出 PK 单侧 <span className="num nw">200</span> 人上限
                </span>
              </p>
              <div className="sde-radio-seg ds-wrap" role="radiogroup" aria-label={`${headingTag}超 200 人处置方式`}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={plan.capMode === 'scale'}
                  className={`ds-surface sde-radio-btn${plan.capMode === 'scale' ? ' is-on' : ''}`}
                  data-testid={`sde-cap-scale-${side}`}
                  onClick={() => onCapModeChange('scale')}
                >
                  等比缩放至 <span className="num nw">200</span>（默认）
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={plan.capMode === 'manual'}
                  className={`ds-surface sde-radio-btn${plan.capMode === 'manual' ? ' is-on' : ''}`}
                  data-testid={`sde-cap-manual-${side}`}
                  onClick={() => onCapModeChange('manual')}
                >
                  手动微调各行数量
                </button>
              </div>
              {plan.totalQtyError && (
                <p className="sde-field-err" data-testid={`sde-total-qty-err-${side}`}>
                  {plan.totalQtyError}
                </p>
              )}
            </div>
          )}

          {plan.rows.length > 0 && (
            <div className="sde-rows-section">
              {plan.rows.length >= 2 && (
                <p className="sde-frontline-head ds-row-sm">
                  <Icon name="shield" />
                  <span>
                    受击顺序（第 <span className="num nw">1</span> 排最先承伤）
                  </span>
                </p>
              )}
              <ol className="sde-rows-list" data-testid={`sde-rows-${side}`}>
                {plan.rows.map((row, idx) => {
                  const rowErr = plan.qtyErrors[row.unitId];
                  const rowErrId = `sde-row-err-${side}-${row.unitId}`;
                  const manualVal = manualQtyDrafts[row.unitId] ?? String(row.qty);
                  return (
                    <li key={row.unitId} className="sde-row ds-surface-2 ds-row-wrap-between" data-testid={`sde-row-${side}-${row.unitId}`} data-unit-id={row.unitId}>
                      <div className="sde-row-main">
                        <UnitAvatar pic={row.unit.pic} zh={row.unit.zh} size="md" />
                        <div className="sde-row-info">
                          <div className="sde-row-line">
                            <strong className="sde-row-name">{row.unit.zh}</strong>
                            <span className="sde-role-tag nw">{row.ranged ? '远程' : '近战'}</span>
                            {plan.rows.length >= 2 && <span className="sde-rank-tag nw">{rankLabel(idx, plan.rows.length)}</span>}
                          </div>
                          {plan.capMode === 'scale' && plan.scaled && row.rawCount !== row.qty && (
                            <span className="sde-scaled-note ds-field-label">
                              原 <span className="num nw">{row.rawCount}</span>
                              <Icon name="arrow-right" className="ic sde-arrow-ic" />
                              <span className="num nw">{row.qty} 人</span>
                            </span>
                          )}
                          {plan.capMode === 'manual' && rowErr && (
                            <span id={rowErrId} className="sde-field-err">
                              {rowErr}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="sde-row-controls">
                        {plan.capMode === 'manual' ? (
                          <input
                            type="text"
                            inputMode="numeric"
                            className={`sde-qty-input num${rowErr ? ' is-invalid' : ''}`}
                            aria-label={`${row.unit.zh} 数量`}
                            aria-invalid={rowErr ? true : undefined}
                            aria-describedby={rowErr ? rowErrId : undefined}
                            value={manualVal}
                            onChange={(e) => onManualQtyChange(row.unitId, e.currentTarget.value)}
                          />
                        ) : (
                          <strong className="sde-row-qty num nw">{row.qty} 人</strong>
                        )}
                        {plan.rows.length >= 2 && (
                          <div className="sde-move-group">
                            <button
                              type="button"
                              className="sde-move-btn ds-surface ds-center"
                              aria-label={`上移 ${row.unit.zh}`}
                              data-testid={`sde-move-up-${side}-${row.unitId}`}
                              disabled={idx === 0}
                              onClick={() => onMoveRow(row.unitId, -1)}
                            >
                              <Icon name="arrow-up" />
                            </button>
                            <button
                              type="button"
                              className="sde-move-btn ds-surface ds-center"
                              aria-label={`下移 ${row.unit.zh}`}
                              data-testid={`sde-move-down-${side}-${row.unitId}`}
                              disabled={idx === plan.rows.length - 1}
                              onClick={() => onMoveRow(row.unitId, 1)}
                            >
                              <Icon name="arrow-down" />
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </>
      )}

      <div className="sde-techs-box" data-testid={`sde-techs-${side}`}>
        <span className="sde-techs-head">已生效适用军科（显式导出 · 不套满科）</span>
        {plan.techs.length > 0 ? (
          <div className="sde-tech-pills ds-wrap">
            {plan.techs.map((t) => (
              <span key={t.id} className="sde-tech-pill nw">
                {t.zh}
              </span>
            ))}
          </div>
        ) : (
          <p className="sde-techs-empty">无已完成适用军科（导出科技字段为空，绝不补套满科）</p>
        )}
      </div>
    </section>
  );
}
