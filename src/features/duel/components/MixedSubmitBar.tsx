/** 混编提交与当前配置复制操作条。 */
import type { RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';

export function MixedSubmitBar({
  canCompute,
  legacy,
  running,
  shareFallback,
  calcRef,
  shareFallbackRef,
  onCompute,
  onShare,
}: {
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
        <div><strong>{canCompute ? '双方配置已就绪' : legacy ? '等待按新规则重算' : '配置尚未就绪'}</strong></div>
        <button type="button" className="pri" disabled={!canCompute || running} onClick={onCompute}>
          <Icon name="calculator" />
          <span className="mix-calc-long">{running ? '正在计算本次对局…' : '计算混编结果'}</span>
          <span className="mix-calc-short">{running ? '计算中…' : '计算'}</span>
        </button>
        <button type="button" data-testid="mix-share" disabled={!canCompute} onClick={onShare}><Icon name="copy" />复制当前配置链接</button>
      </div>
      <p className="note">配置链接只保存当前配置；打开后按该配置重新计算，不包含旧战果。</p>
      {!canCompute && !legacy && <p className="note">修正配置后即可计算和复制链接。</p>}
      {shareFallback && canCompute && (
        <label className="mix-share-fallback">完整混编配置链接（可选择复制）<textarea ref={shareFallbackRef} readOnly rows={4} value={shareFallback} onFocus={(e) => e.currentTarget.select()} /></label>
      )}
    </>
  );
}
