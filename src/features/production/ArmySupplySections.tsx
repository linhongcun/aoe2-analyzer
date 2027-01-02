import { Fragment, useRef } from 'react';
import { Link } from 'react-router-dom';
import type { ArmySupplyRow, ArmySupplySettings, projectArmySupply } from '../../domain/armySupply';
import type { ProductionContext, ProductionLine } from '../../domain/production';
import { BuildingThumb, UnitIcon } from '../../shared/ui/art';
import { EntityOptionPicker, type EntityOptionItem } from '../../shared/ui/EntityOptionPicker';
import { PairHintLine } from '../../shared/ui/PairTrainingHint';
import { SUPPLY_COUNT_INPUT_LIMIT } from './armySupplyCodec';
import { formatProductionNumber as num, ProductionLineMetrics } from './ProductionResources';

export type SupplyProjection = ReturnType<typeof projectArmySupply>;
export type ArmySupplyResearchState = 'S1' | 'S2' | 'S3a' | 'S3b' | 'S3c' | 'S4';
export type ArmySupplyReturnTarget = { to: string; state: unknown };

export interface ArmySupplyResearchGuidance {
  state: ArmySupplyResearchState;
  blocked: boolean;
  lead: string;
  detail: string;
  actionKind: 'none' | 'add' | 'adjust' | 'review';
  showClearInvalid: boolean;
  hideEmptyPlannedSection: boolean;
}

export interface ArmySupplyResultBlocker {
  kind: 'research' | 'row';
  label: string;
  message: string;
}

const COUNT_UNIT_RE = /(\d+\s*项)/g;

/** 仅按既有 origins 字段识别形态升级与前置条目，不另建科技名单（issue 2699）。 */
export const isShapeResearchEntry = (entry: SupplyProjection['research']['planned'][number]['entry']): boolean =>
  entry.origins.some((o) => o.row !== undefined);

const nonAppliedResearch = (status: 'done' | 'inferred-done' | 'free' | 'planned' | 'invalid') =>
  status === 'invalid' ? '账本研究待核对，供给不计入' : '供给模型无可直接带入的设置';

export function renderCountText(text: string) {
  return text.split(COUNT_UNIT_RE).map((part, idx) =>
    idx % 2 === 1 ? <span key={idx} className="num nw">{part}</span> : <Fragment key={idx}>{part}</Fragment>,
  );
}

/** 按 issue 2699 状态优先级归类科技口径：S4（仅计划态失效）→ S1 → S2 → S3c → S3a → S3b。 */
export function classifyArmySupplyResearch(projected: SupplyProjection, settings: ArmySupplySettings): ArmySupplyResearchState {
  if (settings.stance === 'plan' && projected.invalidPlan) return 'S4';
  if (projected.availablePlan.length > 0) return 'S1';
  const { planned } = projected.research;
  if (planned.length === 0) return 'S2';
  if (planned.some(({ entry }) => entry.status === 'invalid')) return 'S3c';
  if (planned.every(({ entry }) => isShapeResearchEntry(entry))) return 'S3a';
  return 'S3b';
}

export function deriveArmySupplyResearchGuidance(
  projected: SupplyProjection,
  settings: ArmySupplySettings,
): ArmySupplyResearchGuidance | null {
  const state = classifyArmySupplyResearch(projected, settings);
  if (settings.stance === 'current') return null;
  const availableCount = projected.availablePlan.length;
  const planned = projected.research.planned;
  const plannedCount = planned.length;
  const hasShape = planned.some(({ entry }) => isShapeResearchEntry(entry));
  const blocked = Boolean(projected.researchIssue);

  if (state === 'S4') {
    return {
      state,
      blocked,
      lead: '已选研究中有不可用项',
      detail: '部分选择在原账本或当前供给模型中无效。清除后保留有效项。',
      actionKind: plannedCount === 0 ? 'add' : 'adjust',
      showClearInvalid: true,
      hideEmptyPlannedSection: false,
    };
  }
  if (state === 'S1') {
    if (settings.stance === '') {
      return {
        state,
        blocked,
        lead: '请选择科技口径',
        detail: `有 ${availableCount} 项计划研究可选。选择计划口径后再勾选。`,
        actionKind: 'none',
        showClearInvalid: false,
        hideEmptyPlannedSection: false,
      };
    }
    const validSelectedCount = settings.planned.filter((id) => projected.availablePlan.includes(id)).length;
    if (validSelectedCount === 0) {
      return {
        state,
        blocked,
        lead: '请明确选择要纳入的计划研究。',
        detail: `下方有 ${availableCount} 项可选，至少勾选 1 项。`,
        actionKind: 'none',
        showClearInvalid: false,
        hideEmptyPlannedSection: false,
      };
    }
    return {
      state,
      blocked,
      lead: `已纳入 ${validSelectedCount} 项计划研究`,
      detail: '仅用于计划情景，原账本不变。',
      actionKind: 'none',
      showClearInvalid: false,
      hideEmptyPlannedSection: false,
    };
  }
  if (state === 'S2') {
    return {
      state,
      blocked,
      lead: '没有可纳入的计划研究',
      detail: '原账本暂无计划研究。',
      actionKind: 'add',
      showClearInvalid: false,
      hideEmptyPlannedSection: true,
    };
  }
  if (state === 'S3a') {
    return {
      state,
      blocked,
      lead: '没有可纳入的计划研究',
      detail: `${plannedCount} 项均为形态升级或前置，由各行确认。`,
      actionKind: 'adjust',
      showClearInvalid: false,
      hideEmptyPlannedSection: false,
    };
  }
  if (state === 'S3c') {
    return {
      state,
      blocked,
      lead: '没有可纳入的计划研究',
      detail: `原账本含待核对的计划研究。${hasShape ? '形态升级由各行确认。' : ''}`,
      actionKind: 'review',
      showClearInvalid: false,
      hideEmptyPlannedSection: false,
    };
  }
  return {
    state: 'S3b',
    blocked,
    lead: '没有可纳入的计划研究',
    detail: `${plannedCount === 1 ? '1 项计划研究在此没有直接选项。' : `${plannedCount} 项计划研究在此均无直接选项。`}${hasShape ? '形态升级由各行确认。' : ''}`,
    actionKind: 'adjust',
    showClearInvalid: false,
    hideEmptyPlannedSection: false,
  };
}

export function plannedItemStatusText(
  item: SupplyProjection['research']['planned'][number],
  opts: { supplyEnabled: boolean; syncedSet: ReadonlySet<number> },
): string {
  const { entry } = item;
  if (entry.status === 'invalid') return '账本研究待核对，供给不计入';
  if (isShapeResearchEntry(entry)) return '逐行确认，不直接纳入';
  if (opts.supplyEnabled && entry.id !== null && opts.syncedSet.has(entry.id)) return '无法在此直接纳入 · 同步自原账本';
  return '无法在此直接纳入';
}

/** 派生结果区精准缺项清单：先口径后行号，保留原行下标加一（issue 2699）。 */
export function deriveArmySupplyResultBlockers(
  projected: SupplyProjection,
  settings: ArmySupplySettings,
): ArmySupplyResultBlocker[] {
  const blockers: ArmySupplyResultBlocker[] = [];
  if (projected.researchIssue) {
    const state = classifyArmySupplyResearch(projected, settings);
    let message: string;
    if (settings.stance === '') {
      message = '尚未选择。请在「确认科技口径」选择估算依据。';
    } else if (state === 'S4') {
      message = '请清除不可用计划研究，或改选当前口径。';
    } else if (projected.availablePlan.length > 0) {
      message = '请在「确认科技口径」勾选至少 1 项计划研究，或改选当前口径。';
    } else if (state === 'S3a') {
      message = '当前无可选计划研究。形态升级由各行确认。改选「仅按当前已完成研究」或返回原阵容账本调整研究。';
    } else {
      message = '当前无可选计划研究。改选「仅按当前已完成研究」或返回原阵容账本调整研究。';
    }
    blockers.push({ kind: 'research', label: '科技口径', message });
  }
  projected.rows.forEach((row, index) => {
    if (row.issue) blockers.push({ kind: 'row', label: `第 ${index + 1} 行`, message: row.issue });
  });
  return blockers;
}

export function ResearchScope({
  projected,
  settings,
  editResearch,
  returnTarget,
  syncedSet,
}: {
  projected: SupplyProjection;
  settings: ArmySupplySettings;
  editResearch: (stance: ArmySupplySettings['stance'], planned?: number[]) => void;
  returnTarget: ArmySupplyReturnTarget;
  syncedSet: ReadonlySet<number>;
}) {
  const { completed, planned, automatic } = projected.research;
  const guidance = deriveArmySupplyResearchGuidance(projected, settings);
  const describedBy = guidance ? 'army-supply-research-guidance' : undefined;
  const supplyEnabled = settings.supply?.enabled === true;

  const handleClearInvalid = () => {
    editResearch('plan', settings.planned.filter((id) => projected.availablePlan.includes(id)));
    requestAnimationFrame(() => document.getElementById('army-supply-stance-plan')?.focus());
  };

  return (
    <section className="production-summary supply-research-card" aria-labelledby="army-supply-research-title">
      <h2 id="army-supply-research-title">确认科技口径</h2>
      <fieldset className="production-tech-group supply-stance-group">
        <legend>供给方案的研究状态</legend>
        <div className="supply-stance-options">
          <label className="production-checkbox supply-stance-option">
            <input
              id="army-supply-stance-current"
              type="radio"
              name="army-supply-stance"
              aria-describedby={describedBy}
              checked={settings.stance === 'current'}
              onChange={() => editResearch('current')}
            />
            <span>仅按当前已完成研究</span>
          </label>
          <label className="production-checkbox supply-stance-option">
            <input
              id="army-supply-stance-plan"
              type="radio"
              name="army-supply-stance"
              aria-describedby={describedBy}
              checked={settings.stance === 'plan'}
              onChange={() => editResearch('plan')}
            />
            <span>按所选计划研究完成后估算</span>
          </label>
        </div>
        {guidance && (
          <div
            className={`supply-research-guidance${guidance.blocked ? ' is-blocked' : ' is-ready'}`}
            id="army-supply-research-guidance"
            data-supply-state={guidance.state}
          >
            <p className="supply-research-guidance-copy" role="status">
              <strong className="supply-research-lead">{renderCountText(guidance.lead)}</strong>
              {' '}
              <span className="supply-research-detail">{renderCountText(guidance.detail)}</span>
            </p>
            {guidance.actionKind !== 'none' && (
              <p className="supply-research-action">
                {guidance.actionKind === 'review' ? (
                  <>
                    <Link className="supply-inline-return" to={returnTarget.to} state={returnTarget.state}>返回原阵容账本</Link>
                    <span>核对研究。也可选「仅按当前已完成研究」估算。</span>
                  </>
                ) : (
                  <>
                    <span>选「仅按当前已完成研究」估算，或</span>
                    <Link className="supply-inline-return" to={returnTarget.to} state={returnTarget.state}>返回原阵容账本</Link>
                    <span>{guidance.actionKind === 'add' ? '补充目标研究。' : '调整研究。'}</span>
                  </>
                )}
              </p>
            )}
            {guidance.showClearInvalid && (
              <button
                id="army-supply-clear-invalid"
                type="button"
                className="btn btn-secondary supply-clear-invalid-btn"
                onClick={handleClearInvalid}
              >
                清除不可用计划研究
              </button>
            )}
          </div>
        )}
      </fieldset>
      {completed.length ? (
        <>
          <h3>账本 · 已完成</h3>
          <ul className="supply-completed-list">
            {completed.map(({ entry, supported }) => (
              <li key={entry.key}>
                {entry.name} · {supported ? '可带入当前科技条件' : nonAppliedResearch(entry.status)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="supply-research-empty-row">
          <h3>账本 · 已完成</h3>
          <span className="note">原账本暂无已完成研究。</span>
        </div>
      )}
      {!guidance?.hideEmptyPlannedSection && (
        planned.length ? (
          <>
            <h3>账本 · 计划研究</h3>
            <ul className="supply-plan-list">
              {planned.map((item) => {
                const { entry, supported } = item;
                if (supported && entry.id !== null) {
                  const id = entry.id;
                  return (
                    <li key={entry.key} className="supply-plan-check-row">
                      <label className="production-checkbox supply-plan-checkbox">
                        <input
                          type="checkbox"
                          disabled={settings.stance !== 'plan'}
                          checked={settings.stance === 'plan' && settings.planned.includes(id)}
                          onChange={(e) =>
                            editResearch('plan', e.target.checked ? [...settings.planned, id] : settings.planned.filter((v) => v !== id))
                          }
                        />
                        <span>纳入{entry.name}</span>
                      </label>
                    </li>
                  );
                }
                return (
                  <li key={entry.key} className="supply-plan-note-row">
                    <span className="supply-plan-name">{entry.name}</span>
                    <span className="supply-plan-status note">{plannedItemStatusText(item, { supplyEnabled, syncedSet })}</span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="supply-research-empty-row">
            <h3>账本 · 计划研究</h3>
            <span className="note">原账本暂无计划研究。</span>
          </div>
        )
      )}
      {automatic.length > 0 && (
        <p className="note supply-automatic-note">原账本自动项：{automatic.map((e) => e.name).join('、')}。供给按现有模型判定自动效果。</p>
      )}
    </section>
  );
}

export function SupplyRow({ context, row, index, update, onCommitCount, line }: {
  context: ProductionContext;
  row: SupplyProjection['rows'][number];
  index: number;
  update: (patch: Partial<ArmySupplyRow>) => void;
  onCommitCount: () => void;
  line?: ProductionLine;
}) {
  const { original, setup, unit, buildings, issue, availableBuilding, validCount, isHeroExempt, trainLimit } = row;
  const composingRef = useRef(false);
  const label = `第 ${index + 1} 行`, id = `army-supply-row-${index}`;
  const sourceCount = /^[1-9]\d*$/.test(original.qty) && Number(original.qty) >= 1 && Number(original.qty) <= 1000 ? Number(original.qty) : null;
  if (isHeroExempt) {
    return (
      <article className="production-row supply-row is-hero-exempt" aria-labelledby={id + '-title'} data-testid="army-supply-hero-row">
        <div className="supply-unit">
          {unit && <UnitIcon u={unit} />}
          <h3 id={id + '-title'}>
            <span className="num nw">{label}</span> · {unit?.zh ?? original.unit}
          </h3>
          {sourceCount === null ? <small className="note">来源数量待核对</small> : <small className="note">来源 <span className="num nw">{sourceCount} 名</span></small>}
        </div>
        <p className="note supply-hero-exempt-note">唯一英雄 · 同场限 <span className="num nw">{trainLimit ?? 1} 名</span>，不计入持续补给</p>
      </article>
    );
  }
  return (
    <article className="production-row supply-row" aria-labelledby={id + '-title'} data-testid="army-supply-row">
      <div className="supply-unit">
        {unit && <UnitIcon u={unit} />}
        <h3 id={id + '-title'}>
          <span className="num nw">{label}</span> · {unit?.zh ?? (original.unit ? <>未知兵种形态 <span className="num nw">{original.unit}</span></> : '待选形态')}
        </h3>
        {sourceCount === null ? <small className="note">来源数量待核对</small> : <small className="note">来源 <span className="num nw">{sourceCount} 名</span></small>}
      </div>
      <label className="production-checkbox">
        <input type="checkbox" aria-label={label + ' 确认形态'} disabled={!buildings.length} checked={buildings.length > 0 && setup.confirmed} onChange={(e) => update({ confirmed: e.target.checked })} />
        确认该具体形态可训练
      </label>
      <div className="production-row-controls ds-grid-2">
        <div className="production-field">
          <label htmlFor={`army-supply-building-${index}`}>专用生产建筑</label>
          <EntityOptionPicker
            id={`army-supply-building-${index}`}
            label={`${label} 专用生产建筑`}
            dialogTitle="选择专用生产建筑"
            searchable={false}
            popoverPreset="site"
            value={availableBuilding ? String(setup.building) : ''}
            disabled={!buildings.length}
            describedBy={issue ? id + '-issue' : undefined}
            placeholder={!buildings.length ? '暂无可用建筑' : '请选择建筑'}
            placeholderIcon="castle"
            emptyOptionsText="暂无可用建筑"
            options={buildings.map<EntityOptionItem>((building) => {
              const b = context.core.buildingById[building];
              return {
                value: String(building),
                label: b?.zh ?? `建筑 ${building}`,
                icon: <BuildingThumb pic={b?.pic} />,
                dataAttrs: { 'data-building': String(building) },
              };
            })}
            clearAction={availableBuilding ? { label: '清除选择', onClear: () => update({ building: 0 }) } : undefined}
            onChange={(val) => update({ building: Number(val) })}
          />
        </div>
        <label>
          建筑座数
          <input
            id={`army-supply-count-${index}`} type="text" inputMode="numeric" maxLength={SUPPLY_COUNT_INPUT_LIMIT}
            aria-label={label + ' 建筑座数'} aria-describedby={issue ? id + '-issue' : undefined} aria-invalid={!!setup.count && !validCount}
            disabled={!buildings.length} value={setup.count}
            onCompositionStart={() => { composingRef.current = true; }} onCompositionEnd={() => { composingRef.current = false; }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !composingRef.current && !e.nativeEvent.isComposing) onCommitCount(); }}
            onBlur={() => { composingRef.current = false; onCommitCount(); }}
            onChange={(e) => update({ count: e.target.value })}
          />
        </label>
      </div>
      {issue && <p className="note" id={id + '-issue'}>{issue}</p>}
      {line && <ProductionLineMetrics line={line} className="production-line-metrics supply-line-metrics" outputUnit="名" outputTestId="army-supply-rate" outputAsStrong />}
      {line && line.trainCount > 1 && (
        <PairHintLine dataT="army-supply-pair-hint">每次训练 <span className="num nw">{line.trainCount} 只</span>，合 <span className="num nw">{num(line.batchesPerMinute)} 对 / 分钟</span>。</PairHintLine>
      )}
    </article>
  );
}
