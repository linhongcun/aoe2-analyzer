import { type ChangeEvent } from 'react';
import type { FormationBatchProjection, FormationCatalog } from '../../../domain/civFormations';
import type { FormationImperialSteadySuccess } from '../../../domain/formationImperialSteady';
import type { FormationBackfillReceipt } from '../../../domain/formationProductionOrigin';
import type { FormationQueueRowSpec } from '../../../domain/formationRoute';
import type { FormationSteadyQuery, FormationSteadyQueryValues } from '../../../domain/formationSteadyRoute';
import { TechIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtDurationSec, fmtInt, fmtOneDec, fmtPopMilli, formatSteadyModeBadge, formatSteadyPaceShort } from '../logic/formationQueryParams';
import type { FormationSteadyControlPatch } from '../logic/useFormationsBatchControls';

const PACE_OPTIONS = [
  { value: 4.5 as const, label: '稳健 4 分 30 秒' },
  { value: 3 as const, label: '常规 3 分' },
  { value: 2 as const, label: '激战 2 分' },
];
const SPLIT_QUICK = [100, 120, 130] as const;
const DISTANCES = [0, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const RES_LABELS = { Food: '食', Wood: '木', Gold: '金', Stone: '石' } as const;

const sameIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && [...a].sort((x, y) => x - y).every((id, index) => id === [...b].sort((x, y) => x - y)[index]);

function currentStechIds(steady: FormationImperialSteadySuccess, values: FormationSteadyQueryValues): readonly number[] {
  if (values.stech === undefined) return steady.productionTechResolution.defaultStechIds;
  return values.stech === 'none' ? [] : values.stech;
}

export function FormationSteadyWorkspace({
  batch,
  catalog,
  steadyQuery,
  manualTotal,
  disabled,
  inputsDisabled = false,
  splitDraft,
  countDrafts,
  effectiveQueueRows,
  scopeKey,
  splitInvalid,
  draftError,
  backfillReceipt = null,
  onSplitDraftChange,
  onCountDraftChange,
  onClearDrafts,
  onUpdateSteady,
  onApplySteadyArmy,
  onResetDefaultImperial,
  onDismissBackfillReceipt,
}: {
  readonly batch: FormationBatchProjection;
  readonly catalog: FormationCatalog;
  readonly steadyQuery: FormationSteadyQuery;
  readonly manualTotal?: number;
  readonly disabled: boolean;
  readonly inputsDisabled?: boolean;
  readonly splitDraft: string;
  readonly countDrafts: Readonly<Record<number, string>>;
  readonly effectiveQueueRows?: readonly FormationQueueRowSpec[];
  readonly scopeKey: string;
  readonly splitInvalid: boolean;
  readonly draftError: string | null;
  readonly backfillReceipt?: FormationBackfillReceipt | null;
  readonly onSplitDraftChange: (scope: string, value: string | null) => void;
  readonly onCountDraftChange: (scope: string, drafts: Record<number, string> | null) => void;
  readonly onClearDrafts: () => void;
  readonly onUpdateSteady: (patch: FormationSteadyControlPatch) => void;
  readonly onApplySteadyArmy: () => void;
  readonly onResetDefaultImperial: () => void;
  readonly onDismissBackfillReceipt: () => void;
}) {
  const steady = batch.production.steady;
  if (batch.evaluation.age !== 4 || steadyQuery.kind !== 'valid' || !steady?.ok) return null;
  const values = steadyQuery.values;
  const result = steady.productionResult;
  const armyBudgetMilli = steady.heroPopMilli + steady.remainingPopMilli;
  const selectedStech = currentStechIds(steady, values);
  const candidateStech = steady.productionTechResolution.overrideCandidateIds;
  const queueRows = effectiveQueueRows ?? batch.production.activeQueue;
  const hasNonDefaultAssumptions =
    values.mode !== 'pace' ||
    values.paceMinutes !== 3 ||
    values.walk !== 3 ||
    values.farm !== 1 ||
    values.stech !== undefined ||
    values.sites.length > 0 ||
    (batch.evaluation.civ === 'Bengalis' && values.mahayana === false);
  const update = (patch: FormationSteadyControlPatch) => { if (!disabled) onUpdateSteady(patch); };

  const setSite = (unitId: number, building: number, defaultBuilding: number) => {
    const rest = values.sites.filter((row) => row.unit !== unitId);
    update({ sites: building === defaultBuilding ? rest : [...rest, { unit: unitId, building }] });
  };
  const onDistance = (key: 'walk' | 'farm') => (event: ChangeEvent<HTMLSelectElement>) => update({ [key]: Number(event.target.value) });
  const toggleStech = (techId: number) => {
    const next = selectedStech.includes(techId) ? selectedStech.filter((id) => id !== techId) : [...selectedStech, techId].sort((a, b) => a - b);
    if (sameIds(next, steady.productionTechResolution.defaultStechIds)) update({ stech: 'default' });
    else update({ stech: next.length ? next : 'none' });
  };

  const manualRowByUnit = new Map((batch.evaluation.rows ?? []).map((r) => [r.unitId, r]));
  const splitTargetArmyPop = Math.max(0, 200 - values.splitVillagerPop);
  const splitDiffers =
    steady.villagerPopMilli !== values.splitVillagerPop * 1000 ||
    armyBudgetMilli !== splitTargetArmyPop * 1000;

  return (
    <section className="fm-steady-section ds-stack-md" aria-label="补兵安排" data-testid="fm-steady-workspace">
      <div className="fm-steady-head ds-row-wrap-between">
        <h2>补兵安排</h2>
        <span className="fm-steady-mode-badge nw">{formatSteadyModeBadge(values)}</span>
      </div>

      {backfillReceipt && (
        <section className="fm-backfill-banner" role="region" aria-label="已应用持续生产调整" tabIndex={-1} data-testid="fm-backfill-summary">
          <div className="fm-backfill-copy">
            <h3><Icon name="check" /><span>已应用持续生产调整</span></h3>
            {backfillReceipt.changes.length > 0 ? (
              <ul className="fm-backfill-list">
                {backfillReceipt.changes.map((line) => <li key={line}>{line}</li>)}
              </ul>
            ) : <p>队列与科技均与出发时一致。</p>}
            {backfillReceipt.removedUnits.length > 0 && <p>已暂停：{backfillReceipt.removedUnits.join('、')}</p>}
            {backfillReceipt.extraUnits.length > 0 && <p>已忽略非本阵容兵种：{backfillReceipt.extraUnits.join('、')}</p>}
            {backfillReceipt.ignoredExternalSupplies.length > 0 && <p>仅在持续生产生效（未计入 200 人口稳态）：{backfillReceipt.ignoredExternalSupplies.join('、')}</p>}
            {(() => {
              const currentMissing = new Set(batch.evaluation.missingUnlocks.map((u) => u.zh));
              const stillMissing = backfillReceipt.missingPaidUnlocks.filter((name) => currentMissing.has(name));
              return stillMissing.length > 0 ? <p>尚未确认解锁科技：{stillMissing.join('、')}</p> : null;
            })()}
          </div>
          <div className="fm-backfill-actions">
            <button type="button" className="fm-btn fm-btn-primary" data-testid="fm-reset-default-imperial" disabled={inputsDisabled} onClick={onResetDefaultImperial}>
              <Icon name="rotate-ccw" /><span>恢复默认帝王假设</span>
            </button>
            <button type="button" className="fm-btn" data-testid="fm-dismiss-backfill-summary" onClick={onDismissBackfillReceipt}>收起提示</button>
          </div>
        </section>
      )}

      {!backfillReceipt && hasNonDefaultAssumptions && (
        <p className="fm-steady-manual-note" role="status" data-testid="fm-steady-nondefault-note">
          已调整生产假设（{values.mode === 'bldg' ? '按建筑座数' : values.mode === 'split' ? '按农军人口' : formatSteadyPaceShort(values.paceMinutes)}{values.stech !== undefined ? ' · 已覆盖科技' : ''}{values.walk !== 3 || values.farm !== 1 ? ' · 已改距离' : ''}）。
          <button type="button" className="fm-inline-btn" data-testid="fm-reset-default-imperial" disabled={inputsDisabled} onClick={onResetDefaultImperial}>
            恢复默认帝王假设
          </button>
        </p>
      )}

      {manualTotal !== undefined && (
        <p className="fm-steady-manual-note is-manual" role="status" data-testid="fm-steady-manual-note">
          手动核费 <span className="num nw">{fmtInt(manualTotal)} 人口</span>，产能按稳态计算。
          <button type="button" className="fm-inline-btn" data-testid="fm-apply-steady-army" disabled={disabled || steady.status !== 'ok'} onClick={onApplySteadyArmy}>
            应用稳态余军（<span className="num nw">{fmtPopMilli(armyBudgetMilli)} 人口</span>）
          </button>
        </p>
      )}

      {steady.status === 'unreachable' && (
        <p className="fm-steady-alert" role="alert" data-testid="fm-steady-unreachable">当前建筑满产所需村民已达人口上限，无法留出军队。请减少建筑座数。</p>
      )}
      {steady.status === 'insufficient-army' && (
        <p className="fm-steady-alert" role="alert" data-testid="fm-steady-insufficient">余军不足以编齐各路，请减少建筑座数。</p>
      )}
      {steady.status === 'hero-only' && <p className="fm-steady-note" data-testid="fm-steady-hero-only">仅有固定英雄，无需持续补兵。</p>}
      {steady.adjustments.length > 0 && (
        <div className="fm-steady-note" data-testid="fm-steady-adjustments">
          {steady.adjustments.map((item) => <p key={item.unitId}>已为人口上限调低{item.buildingZh}至 <span className="num nw">{item.toCount} 座</span>。</p>)}
        </div>
      )}

      <div className="fm-steady-mode-grid">
        <div className="fm-segmented" role="group" aria-label="稳态模式" data-testid="fm-steady-mode-control">
          {([
            ['pace', '按战损节奏'],
            ['split', '按农军人口'],
            ['bldg', '按建筑座数'],
          ] as const).map(([mode, label]) => (
            <button key={mode} type="button" data-testid={`fm-steady-mode-${mode}`} aria-pressed={values.mode === mode} disabled={disabled} onClick={() => update({ mode })}>{label}</button>
          ))}
        </div>
        {values.mode === 'pace' && (
          <div className="fm-segmented" role="group" aria-label="战损节奏" data-testid="fm-steady-pace-control">
            {PACE_OPTIONS.map((opt) => (
              <button key={String(opt.value)} type="button" id={opt.value === 3 ? 'fm-steady-pace-3' : undefined} data-testid={`fm-steady-pace-${String(opt.value).replace('.', '-')}`} aria-pressed={values.paceMinutes === opt.value} disabled={disabled} onClick={() => update({ mode: 'pace', paceMinutes: opt.value })}>{opt.label}</button>
            ))}
          </div>
        )}
        {values.mode === 'split' && (
          <div className="fm-steady-split-control" data-testid="fm-steady-split-control">
            <label>
              目标农人口
              <input type="text" inputMode="numeric" maxLength={3} data-testid="fm-steady-split-input" aria-invalid={splitInvalid || undefined} value={splitDraft} disabled={inputsDisabled} onChange={(e) => {
                const raw = e.target.value;
                onSplitDraftChange(scopeKey, raw);
                const trimmed = raw.trim();
                const n = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
                if (Number.isSafeInteger(n) && n >= 20 && n <= 180) {
                  onSplitDraftChange(scopeKey, null);
                  onUpdateSteady({ mode: 'split', splitVillagerPop: n });
                }
              }} />
            </label>
            <div className="fm-segmented fm-steady-quick" role="group" aria-label="农人口快捷档">
              {SPLIT_QUICK.map((n) => <button key={n} type="button" data-testid={`fm-steady-split-${n}`} aria-pressed={values.splitVillagerPop === n} disabled={inputsDisabled} onClick={() => { onClearDrafts(); onUpdateSteady({ mode: 'split', splitVillagerPop: n }); }}><span className="num nw">{n}</span></button>)}
            </div>
            {splitInvalid && draftError && (
              <div className="fm-steady-draft-bar" role="alert" data-testid="fm-steady-split-error">
                <span>{draftError}</span>
                <button type="button" className="fm-inline-btn" data-testid="fm-steady-restore-draft" onClick={onClearDrafts}>恢复有效值</button>
              </div>
            )}
          </div>
        )}
      </div>

      {values.mode === 'split' && (
        <div className="fm-steady-note fm-steady-split-compare" data-testid="fm-steady-split-compare">
          <p>
            已选目标　<span className="num nw">{fmtInt(values.splitVillagerPop)} 农</span> / <span className="num nw">{fmtInt(splitTargetArmyPop)} 军</span>
            <span className="fm-steady-compare-sep" aria-hidden="true">·</span>
            实际人口　<span className="num nw">{fmtPopMilli(steady.villagerPopMilli)} 农</span> / <span className="num nw">{fmtPopMilli(armyBudgetMilli)} 军</span>
          </p>
          {splitDiffers && <p className="fm-steady-compare-reason">建筑按整座安排，实际分配与目标有差异。</p>}
        </div>
      )}

      {values.mode === 'bldg' && steady.status === 'ok' && (
        <p className="fm-steady-note fm-steady-bldg-echo" data-testid="fm-steady-bldg-echo">
          实际人口　<span className="num nw">{fmtPopMilli(steady.villagerPopMilli)} 农</span> / <span className="num nw">{fmtPopMilli(armyBudgetMilli)} 军</span>
          {steady.actualRebuildMinutes !== null && (
            <> · 约 <span className="num nw">{fmtDurationSec(steady.actualRebuildMinutes)}</span>{steady.hasPausedRows ? '补齐在产兵种' : '补齐整队'}</>
          )}
        </p>
      )}

      <div className="fm-steady-rows" data-testid="fm-steady-rows">
        {steady.rows.map((row, rowIndex) => {
          const unit = catalog.core.unitById[row.unitId];
          const site = batch.production.rowSites.find((item) => item.unitId === row.unitId);
          const queueRow = queueRows.find((item) => item.unit === row.unitId) ?? { unit: row.unitId, building: row.building, count: row.count };
          const countDraft = countDrafts[row.unitId] ?? String(queueRow.count);
          const perMinute = result.lines[rowIndex]?.perMinute ?? 0;
          const setBuilding = (building: number) => {
            if (values.mode === 'bldg') update({ mode: 'bldg', queueRows: queueRows.map((item) => (item.unit === row.unitId ? { ...item, building } : item)) });
            else setSite(row.unitId, building, site?.defaultBuildingId ?? row.building);
          };
          const handleCountChange = (raw: string) => {
            const nextDrafts = { ...countDrafts, [row.unitId]: raw };
            onCountDraftChange(scopeKey, nextDrafts);
            const mergedRows = queueRows.map((item) => {
              const draft = nextDrafts[item.unit];
              if (draft === undefined) return { valid: true, row: item };
              const trimmed = draft.trim();
              if (!/^\d+$/.test(trimmed)) return { valid: false, row: item };
              const count = Number(trimmed);
              if (!Number.isSafeInteger(count) || count < 0 || count > 100) return { valid: false, row: item };
              return { valid: true, row: { ...item, count } };
            });
            if (mergedRows.some((entry) => !entry.valid)) return;
            const nextRows = mergedRows.map((entry) => entry.row);
            if (nextRows.every((item) => item.count === 0)) return;
            onUpdateSteady({ mode: 'bldg', queueRows: nextRows });
          };
          const hideAllocation = steady.status === 'unreachable' || steady.status === 'insufficient-army';
          const manualRow = manualRowByUnit.get(row.unitId);
          const showSteadyQtyDiff =
            !hideAllocation &&
            manualTotal !== undefined &&
            row.allocation !== null &&
            (manualRow === undefined || manualRow.qty !== row.allocation.qty);
          const rowDuration = fmtDurationSec(row.rebuildMinutes);
          const rowMetaParts: string[] = [];
          if (hideAllocation) {
            rowMetaParts.push(row.paused ? '暂停补兵' : '余军不足');
          } else {
            if (showSteadyQtyDiff && row.allocation) {
              rowMetaParts.push(
                row.popPerUnitMilli !== 1000
                  ? `稳态 ${fmtInt(row.allocation.qty)} 只 / ${fmtPopMilli(row.allocation.popUsedMilli)} 人口`
                  : `稳态 ${fmtInt(row.allocation.qty)} 只`,
              );
            }
            if (row.paused) rowMetaParts.push('暂停补兵');
            else if (rowDuration) rowMetaParts.push(`${rowDuration}补齐`);
            if (row.isBottleneck) rowMetaParts.push('瓶颈');
          }
          return (
            <article key={row.unitId} className={`fm-steady-row${!hideAllocation && row.isBottleneck ? ' is-bottleneck' : ''}${row.paused ? ' is-paused' : ''}`} data-testid={`fm-steady-row-${row.unitId}`}>
              <div className="fm-steady-row-main">
                {unit && <UnitIcon u={unit} />}
                <div>
                  <strong>{row.unitZh}</strong>
                  {rowMetaParts.length > 0 && (
                    <span className="fm-steady-row-meta">
                      {rowMetaParts.map((part, idx) => (
                        <span key={`${idx}-${part}`} className={part === '瓶颈' ? 'fm-steady-bottleneck-tag nw' : 'num nw'}>
                          {idx > 0 ? ' · ' : ''}{part}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              </div>
              <div className="fm-steady-row-controls">
                <label className="fm-steady-mini-field">
                  <span>训练地点</span>
                  <select data-testid={`fm-steady-site-${row.unitId}`} value={queueRow.building} disabled={inputsDisabled || (site?.allowedSites.length ?? 1) <= 1} onChange={(e) => setBuilding(Number(e.target.value))}>
                    {(site?.allowedSites.length ? site.allowedSites : [row.building]).map((bid) => <option key={bid} value={bid}>{batch.production.buildingZhById[bid] ?? catalog.core.buildingById[bid]?.zh ?? `建筑 ${bid}`}</option>)}
                  </select>
                </label>
                <label className="fm-steady-mini-field">
                  <span>建筑座数</span>
                  <input type="text" inputMode="numeric" maxLength={3} data-testid={`fm-steady-count-${row.unitId}`} aria-invalid={countDrafts[row.unitId] !== undefined && (!/^\d+$/.test(countDraft.trim()) || Number(countDraft.trim()) > 100) || undefined} value={countDraft} disabled={inputsDisabled} onChange={(e) => handleCountChange(e.target.value)} />
                </label>
                <span className="fm-steady-theory num nw" data-testid={`fm-steady-rate-${row.unitId}`}>
                  {row.paused ? '暂停产出' : `产速 ${fmtOneDec(perMinute)} / 分`}
                </span>
              </div>
            </article>
          );
        })}
      </div>

      {!splitInvalid && draftError && (
        <div className="fm-steady-draft-bar" role="alert" data-testid="fm-steady-draft-error">
          <span>{draftError}</span>
          <button type="button" className="fm-inline-btn" data-testid="fm-steady-restore-draft" onClick={onClearDrafts}>恢复有效值</button>
        </div>
      )}

      <div className="fm-steady-settings" data-testid="fm-steady-settings">
        <label>木金石单程距离
          <select data-testid="fm-steady-walk" value={values.walk} disabled={disabled} onChange={onDistance('walk')}>
            {DISTANCES.map((d) => <option key={d} value={d}>{d} 格</option>)}
          </select>
        </label>
        <label>农田单程距离
          <select data-testid="fm-steady-farm" value={values.farm} disabled={disabled} onChange={onDistance('farm')}>
            {DISTANCES.map((d) => <option key={d} value={d}>{d} 格</option>)}
          </select>
        </label>
        {batch.evaluation.civ === 'Bengalis' && (
          <label className="fm-steady-check">
            <input type="checkbox" data-testid="fm-steady-maha" checked={values.mahayana !== false} disabled={disabled} onChange={(e) => update({ mahayana: e.target.checked })} />
            <span>大乘佛教（村民占 0.9 人口）</span>
          </label>
        )}
      </div>

      <div className="fm-steady-resources" data-testid="fm-steady-resources">
        {result.resources.map((res) => (
          <div key={res.key}><span>{RES_LABELS[res.key]}需求</span><strong className="num nw">{fmtInt(res.spend)} / 分 · {res.rounded} 农</strong></div>
        ))}
      </div>

      {candidateStech.length > 0 && (
        <details className="fm-steady-techs" data-testid="fm-steady-techs">
          <summary>生产科技覆盖（默认 {steady.productionTechResolution.defaultStechIds.length} 项）</summary>
          <div className="fm-steady-tech-list">
            {candidateStech.map((techId) => {
              const tech = catalog.core.techById[techId];
              const checked = selectedStech.includes(techId);
              return (
                <button
                  key={techId}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  className={`fm-steady-tech-btn ds-check${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}`}
                  data-testid={`fm-steady-tech-${techId}`}
                  disabled={disabled}
                  onClick={() => toggleStech(techId)}
                >
                  <span className={`fm-steady-tech-box ds-check-box${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}`} aria-hidden="true">{checked ? <Icon name="check" /> : null}</span>
                  {tech && <TechIcon t={tech} />}
                  <span>{tech?.zh ?? `科技 ${techId}`}</span>
                </button>
              );
            })}
          </div>
        </details>
      )}
    </section>
  );
}
