/** 方案命名保存与同名冲突二选一确认条（issue 1846）。 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { MODEL_VERSION } from '../../../domain/buildSim';
import type { CustomBuildDraft } from './customBuildCodec';
import { goalFromDraft } from './plannerAdapter';
import {
  currentDataPatchLabel,
  SAVED_BUILD_NAME_MAX,
  savedBuildsStore,
  type SavedCustomBuild,
} from './savedBuildsStore';

interface ConflictState {
  existingName: string;
  suggestedName: string;
  messageZh: string;
}

export function SaveBuildDialogBar({
  draft,
  defaultName,
  onClose,
  onSaved,
}: {
  draft: CustomBuildDraft;
  defaultName: string;
  onClose: () => void;
  onSaved: (item: SavedCustomBuild, meta: { overwritten: boolean; memoryFallback: boolean; total: number }) => void;
}) {
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const overwriteBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    if (!conflict) return;
    const id = requestAnimationFrame(() => overwriteBtnRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [conflict]);

  const commit = (onDuplicate: 'ask' | 'overwrite' | 'rename') => {
    const goal = goalFromDraft(draft);
    const res = savedBuildsStore.save(
      {
        name,
        goal,
        simParams: goal.simParams,
        ...(draft.mapId
          ? { mapEnv: { mapId: draft.mapId, tier: draft.tier, ...(draft.herd === 'cow' ? { herd: 'cow' as const } : {}) } }
          : {}),
        modelVersion: MODEL_VERSION,
        dataPatch: currentDataPatchLabel(),
      },
      { onDuplicate },
    );
    if (res.ok) {
      setError(null);
      setConflict(null);
      onSaved(res.item, { overwritten: res.overwritten, memoryFallback: res.memoryFallback, total: res.items.length });
      onClose();
      return;
    }
    if (res.reason === 'duplicate_name') {
      setError(null);
      setConflict({ existingName: res.existingName, suggestedName: res.suggestedName, messageZh: res.messageZh });
      return;
    }
    setConflict(null);
    setError(res.messageZh);
  };

  const errId = 'cbo-save-name-err';

  return (
    <div className="cbo-save-bar ds-subcard ds-grid-sm" role="region" aria-label="保存自定义方案">
      <div className="cbo-save-row ds-row-wrap">
        <label htmlFor="cbo-save-input" className="cbo-label ds-muted-xs">
          方案名称（<span className="num nw">1–{SAVED_BUILD_NAME_MAX}</span> 字）
        </label>
        <input
          ref={inputRef}
          id="cbo-save-input"
          type="text"
          maxLength={SAVED_BUILD_NAME_MAX}
          value={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          placeholder="例如：孟加拉 24+0 买石抢堡"
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
            if (conflict) setConflict(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit('ask');
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
        />
        <div className="cbo-save-actions ds-wrap">
          <button type="button" className="cbo-primary-sm" onClick={() => commit('ask')}>
            <Icon name="check" /> 确认保存
          </button>
          <button type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </div>
      {error && (
        <p id={errId} className="cbo-inline-error">
          {error}
        </p>
      )}
      {conflict && (
        <div className="cbo-conflict-bar ds-row" role="status">
          <Icon name="triangle-alert" />
          <div className="cbo-conflict-body ds-grid-sm">
            <p>{conflict.messageZh}</p>
            <div className="cbo-conflict-actions ds-wrap">
              <button ref={overwriteBtnRef} type="button" className="cbo-primary-sm" onClick={() => commit('overwrite')}>
                覆盖原方案
              </button>
              <button type="button" onClick={() => commit('rename')}>
                另存为「{conflict.suggestedName}」
              </button>
              <button type="button" onClick={() => setConflict(null)}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
