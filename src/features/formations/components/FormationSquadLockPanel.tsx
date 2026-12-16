import { useMemo, useRef, useState } from 'react';
import type {
  DirectedFormationProjection,
  FormationBatchEvaluation,
  FormationCatalog,
} from '../../../domain/civFormations';
import { allocateFormationBatchBaseline, type FormationBatchRowConstraint } from '../../../domain/formationBatchAlloc';
import { Icon } from '../../../shared/ui/Icon';

const POSITIVE_INT_RE = /^[1-9]\d*$/;

interface FormationSquadLockPanelProps {
  readonly directed: DirectedFormationProjection;
  readonly evaluation: FormationBatchEvaluation;
  readonly catalog: FormationCatalog;
  readonly onApplySquadLock: (unitId: number, lockedQty: number, unitZh: string, restoreFromFieldDrop: boolean) => void;
}

export function FormationSquadLockPanel({
  directed,
  evaluation,
  catalog,
  onApplySquadLock,
}: FormationSquadLockPanelProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('9');

  const dropSpec = directed.match?.proposal?.optionalFieldDrop;
  const eligible = Boolean(
    dropSpec &&
      (!dropSpec.requireAdopted || directed.adopted) &&
      (directed.fieldDropActive || evaluation.lockableUnitIds.includes(dropSpec.unitId)),
  );

  const unitId = dropSpec?.unitId ?? 0;
  const unitZh = catalog.core.unitById[unitId]?.zh ?? `单位 ${unitId}`;
  const isRestoring = directed.fieldDropActive;
  const existingLock = evaluation.activeLocks.find((l) => l.uid === unitId);

  const targetUnits = useMemo(() => {
    if (!eligible || !dropSpec) return [] as number[];
    if (isRestoring) {
      const preDrop = directed.adopted && directed.match?.proposal ? directed.match.proposal.proposedUnits : directed.baseUnits;
      return preDrop.includes(unitId) ? [...preDrop] : [...evaluation.unitIds, unitId];
    }
    return [...evaluation.unitIds];
  }, [directed.adopted, directed.baseUnits, directed.match, dropSpec, eligible, evaluation.unitIds, isRestoring, unitId]);

  const currentQtyByUnit = useMemo(() => {
    const map = new Map<number, number>();
    if (evaluation.rows) {
      for (const row of evaluation.rows) map.set(row.unitId, row.qty);
    }
    return map;
  }, [evaluation.rows]);

  const unitNameById = useMemo(() => {
    const map: Record<number, string> = {};
    for (const uid of targetUnits) map[uid] = catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;
    return map;
  }, [catalog.core.unitById, targetUnits]);

  const maxAllowed = Math.max(1, evaluation.total - Math.max(1, targetUnits.length - 1));
  const parsedQty = POSITIVE_INT_RE.test(draft.trim()) ? Number(draft.trim()) : null;

  const previewResult = useMemo(() => {
    if (!eligible || !open) return null;
    if (parsedQty === null) {
      return {
        ok: false as const,
        message: `锁定人数须为 1–${maxAllowed} 的整数。`,
      };
    }
    const constraints: FormationBatchRowConstraint[] = targetUnits.map((uid) => {
      const otherLock = uid === unitId ? parsedQty : evaluation.activeLocks.find((l) => l.uid === uid)?.qty;
      const existing = evaluation.constraints.find((constraint) => constraint.unitId === uid);
      const role = directed.route.batchRoleOverrides?.[String(uid)] ?? existing?.role;
      return {
        unitId: uid,
        minQty: existing?.minQty ?? 1,
        unitZh: unitNameById[uid],
        ...(role !== undefined ? { role } : {}),
        ...(existing?.allowedDonorIds ? { allowedDonorIds: existing.allowedDonorIds } : {}),
        ...(otherLock !== undefined ? { lockedQty: otherLock } : {}),
      };
    });
    const alloc = allocateFormationBatchBaseline(constraints, evaluation.total, unitNameById, directed.route.batchRoleOverrides);
    if (!alloc.ok) {
      return { ok: false as const, message: alloc.message };
    }
    return {
      ok: true as const,
      rows: targetUnits.map((uid, idx) => {
        const prev = currentQtyByUnit.get(uid) ?? 0;
        const next = alloc.qtys[idx]!;
        return { unitId: uid, unitZh: unitNameById[uid]!, prev, next, delta: next - prev };
      }),
    };
  }, [currentQtyByUnit, directed.route.batchRoleOverrides, eligible, evaluation.activeLocks, evaluation.constraints, evaluation.total, maxAllowed, open, parsedQty, targetUnits, unitId, unitNameById]);

  if (!eligible || !dropSpec) return null;

  const openPanel = () => {
    const initial = existingLock?.qty ?? Math.min(9, maxAllowed);
    setDraft(String(Math.max(1, initial)));
    setOpen(true);
  };

  const closePanel = () => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const stepDraft = (delta: number) => {
    const cur = parsedQty ?? 1;
    const next = Math.max(1, Math.min(maxAllowed, cur + delta));
    setDraft(String(next));
  };

  return (
    <section className="fm-squad-lock-panel" data-testid="fm-squad-lock-panel" aria-label={`${unitZh}独立小队数量`}>
      {!open ? (
        <div className="fm-squad-lock-bar">
          <div className="fm-squad-lock-copy">
            <b>{isRestoring ? `恢复${unitZh}` : `${unitZh}独立小队`}</b>
            <span>{dropSpec.note}</span>
          </div>
          <button
            ref={triggerRef}
            type="button"
            className="fm-btn fm-btn-sm"
            data-testid="fm-open-squad-lock"
            onClick={openPanel}
          >
            {isRestoring ? `恢复${unitZh}并锁定人数` : existingLock ? `修改${unitZh}锁定（当前 ${existingLock.qty} 名）` : `锁定${unitZh}人数`}
          </button>
        </div>
      ) : (
        <div className="fm-squad-lock-editor" data-testid="fm-squad-lock-editor">
          <div className="fm-squad-lock-editor-head">
            <h5>{isRestoring ? `恢复${unitZh}` : `锁定${unitZh}人数`}</h5>
            <p>{dropSpec.note}</p>
          </div>
          <div className="fm-stepper-bar">
            <label className="fm-stepper-label" htmlFor="fm-squad-lock-input">
              锁定人数
            </label>
            <div className="fm-stepper-control">
              <button
                type="button"
                className="fm-step-btn"
                aria-label="减少锁定人数"
                disabled={parsedQty !== null && parsedQty <= 1}
                onClick={() => stepDraft(-1)}
              >
                <Icon name="minus" />
              </button>
              <input
                id="fm-squad-lock-input"
                type="text"
                inputMode="numeric"
                className="fm-step-input num"
                data-testid="fm-squad-lock-input"
                value={draft}
                aria-invalid={previewResult && !previewResult.ok ? true : undefined}
                aria-describedby={previewResult && !previewResult.ok ? 'fm-squad-lock-error' : undefined}
                onChange={(event) => setDraft(event.target.value)}
              />
              <span className="fm-step-unit nw" aria-hidden="true">
                名
              </span>
              <button
                type="button"
                className="fm-step-btn"
                aria-label="增加锁定人数"
                disabled={parsedQty !== null && parsedQty >= maxAllowed}
                onClick={() => stepDraft(1)}
              >
                <Icon name="plus" />
              </button>
            </div>
            <span className="fm-stepper-hint num nw">范围 1–{maxAllowed} 名</span>
          </div>

          {previewResult && !previewResult.ok && (
            <p id="fm-squad-lock-error" className="fm-inline-error-text" role="alert" data-testid="fm-squad-lock-error">
              {previewResult.message}
            </p>
          )}

          {previewResult && previewResult.ok && (
            <ul className="fm-squad-preview-list" data-testid="fm-squad-preview-list">
              {previewResult.rows.map((row) => {
                const deltaStr = row.delta === 0 ? '不变' : row.delta > 0 ? `+${row.delta}` : `−${Math.abs(row.delta)}`;
                return (
                  <li key={row.unitId}>
                    <span>{row.unitZh}</span>
                    <span className="num nw">
                      原 {row.prev} 名，改为 <b>{row.next} 名</b>（{deltaStr}）
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="fm-squad-lock-actions">
            <button
              type="button"
              className="fm-btn fm-btn-sm fm-btn-primary"
              data-testid="fm-confirm-squad-lock"
              disabled={!previewResult?.ok || parsedQty === null}
              onClick={() => {
                if (!previewResult?.ok || parsedQty === null) return;
                setOpen(false);
                onApplySquadLock(unitId, parsedQty, unitZh, isRestoring);
              }}
            >
              {isRestoring ? '确认恢复' : '确认锁定'}
            </button>
            <button type="button" className="fm-btn fm-btn-sm" data-testid="fm-cancel-squad-lock" onClick={closePanel}>
              取消
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
