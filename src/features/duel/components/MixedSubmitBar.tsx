/** 混编提交与当前配置复制操作条（紧贴摘要后、编辑字段前，折起编辑仍可见 stale 重算提示）。 */
import type { RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';

export function MixedSubmitBar({
  bPending = false,
  canCompute,
  legacy,
  running,
  stale = false,
  hasVisibleResult = false,
  hasTechInvalid = false,
  shareFallback,
  calcRef,
  shareFallbackRef,
  onCompute,
  onShare,
}: {
  bPending?: boolean;
  canCompute: boolean;
  legacy: boolean;
  running: boolean;
  stale?: boolean;
  hasVisibleResult?: boolean;
  hasTechInvalid?: boolean;
  shareFallback: string;
  calcRef: (el: HTMLDivElement | null) => void;
  shareFallbackRef: RefObject<HTMLTextAreaElement>;
  onCompute: () => void;
  onShare: () => void;
}) {
  const statusText = running
    ? '正在计算…'
    : stale
      ? '配置已变更，原战果已失效。'
      : bPending
        ? '请先配置 B 方'
        : hasTechInvalid
          ? '请先清理失效科技'
          : !canCompute
            ? legacy ? '等待按新规则重算' : '请先修正配置'
            : hasVisibleResult
              ? '已显示当前战果'
              : '双方配置已就绪';
  const btnLabel = running
    ? '正在计算…'
    : stale
      ? '重新计算并查看结果'
      : '开始计算混编结果';
  const btnShort = running ? '计算中…' : stale ? '重新计算' : '计算';

  return (
    <>
      <div className={`mix-calculate${stale ? ' is-stale' : ''}`} ref={calcRef} data-state={running ? 'running' : stale ? 'stale' : bPending ? 'pending' : hasVisibleResult ? 'current' : canCompute ? 'ready' : 'invalid'}>
        <div role="status" aria-live="polite">
          <strong>{statusText}</strong>
        </div>
        <button type="button" className="pri" disabled={!canCompute || running} onClick={onCompute}>
          <Icon name={stale ? 'rotate-ccw' : 'calculator'} />
          <span className="mix-calc-long">{btnLabel}</span>
          <span className="mix-calc-short">{btnShort}</span>
        </button>
        <button type="button" data-testid="mix-share" disabled={!canCompute} onClick={onShare}>
          <Icon name="copy" />
          复制当前配置链接
        </button>
      </div>
      {stale && <p className="note">链接只带配置，打开后重新计算。修改环境不复活旧结果。</p>}
      {!stale && !canCompute && !legacy && <p className="note">{bPending ? '选好对手后即可计算和复制链接。' : hasTechInvalid ? '清理失效科技后即可计算和复制链接。' : '修正配置后即可计算和复制链接。'}</p>}
      {shareFallback && canCompute && (
        <div className="mix-share-fallback" data-t="mix-share-fallback">
          <label>
            完整配置链接（可选择复制）
            <textarea ref={shareFallbackRef} readOnly rows={4} value={shareFallback} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <button
            type="button"
            data-t="mix-share-select-all"
            onClick={() => {
              shareFallbackRef.current?.focus();
              shareFallbackRef.current?.select();
            }}
          >
            全选链接
          </button>
        </div>
      )}
    </>
  );
}
