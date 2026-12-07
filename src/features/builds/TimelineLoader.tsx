import { useEffect, useState, type ComponentType } from 'react';
import { CircleAlert, RotateCw } from 'lucide-react';
import { LazyBoundary } from '../../shared/ui/LazyBoundary';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

/** 按需加载时间线页（含 eco/units 数据）；失败可重试 */
export default function TimelineLoader() {
  const [attempt, setAttempt] = useState(0);
  const [View, setView] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    import('./BuildTimelineView')
      .then((m) => live && setView(() => m.default))
      .catch((error: unknown) => {
        if (live) handleDynamicImportError(error, () => live && setFailed(true), { manual: attempt > 0, shouldProceed: () => live });
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  const retry = () => {
    setFailed(false);
    setView(null);
    setAttempt((a) => a + 1);
  };
  if (failed)
    return (
      <section className="pane tl" id="builds" data-t="timeline-error">
        <div className="tl-error" role="alert">
          <CircleAlert size={20} aria-hidden />
          <div>
            <b>时间线没能加载出来</b>
            <p className="note">可能是网络不稳定或数据下载失败，重试一下通常就好。</p>
          </div>
          <button type="button" className="tl-primary tl-retry" onClick={retry}>
            <RotateCw size={16} aria-hidden /> 重试
          </button>
        </div>
      </section>
    );
  if (!View)
    return (
      <p className="note" role="status" data-t="timeline-loading">
        正在计算时间线…
      </p>
    );
  return (
    <LazyBoundary key={attempt} onError={() => setFailed(true)}>
      <View />
    </LazyBoundary>
  );
}
