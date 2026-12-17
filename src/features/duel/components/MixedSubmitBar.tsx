/** 混编提交与当前配置复制操作条。 */
import type { RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';

export function MixedSubmitBar({
  bPending = false,
  canCompute,
  legacy,
  running,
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
  shareFallback: string;
  calcRef: (el: HTMLDivElement | null) => void;
  shareFallbackRef: RefObject<HTMLTextAreaElement>;
  onCompute: () => void;
  onShare: () => void;
}) {
  return (
    <>
      <div className="mix-calculate" ref={calcRef}>
        <div>
          <strong>{bPending ? '等待配置 B 方' : canCompute ? '双方配置已就绪' : legacy ? '等待按新规则重算' : '配置尚未就绪'}</strong>
        </div>
        <button type="button" className="pri" disabled={!canCompute || running} onClick={onCompute}>
          <Icon name="calculator" />
          <span className="mix-calc-long">{running ? '正在计算本次对局…' : '计算混编结果'}</span>
          <span className="mix-calc-short">{running ? '计算中…' : '计算'}</span>
        </button>
        <button type="button" data-testid="mix-share" disabled={!canCompute} onClick={onShare}>
          <Icon name="copy" />
          复制当前配置链接
        </button>
      </div>
      <p className="note">链接只带配置，打开后重新计算。设备异常导致的回落可能不同。</p>
      {!canCompute && !legacy && <p className="note">{bPending ? '选好对手后即可计算和复制链接。' : '修正配置后即可计算和复制链接。'}</p>}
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
