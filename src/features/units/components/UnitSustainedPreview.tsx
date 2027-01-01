/* issue 1881 / issue 2627 / issue 2759：单位详情右栏「1 座主建筑不停出兵所需村民」紧凑摘要组件（全语义令牌，数字+单位包 .num.nw 防折行）。 */
import { useId, useState } from 'react';
import { formatProductionNumber } from '../../../domain/formatTime';
import type { UnitSustainedPreviewResult } from '../../../domain/unitSustainedPreview';
import { RK, StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

interface UnitSustainedPreviewProps {
  readonly preview: UnitSustainedPreviewResult;
  readonly onSelectBuilding?: (buildingId: number) => void;
  readonly onRetryTrees?: () => void;
}

export function UnitSustainedPreview({ preview, onSelectBuilding, onRetryTrees }: UnitSustainedPreviewProps) {
  const radioName = useId();
  const [liveState, setLiveState] = useState<{ sig: string | null; msg: string }>({ sig: null, msg: '' });

  const readySig =
    preview.kind === 'ready'
      ? `${preview.mode}:${preview.civEn ?? ''}:${preview.age}:${preview.buildingId}:${formatProductionNumber(preview.seconds)}:${preview.total}:${preview.inheritedTechIds.join(',')}:${preview.hasUnapplicableSelection ? 1 : 0}`
      : null;
  if (preview.kind === 'ready' && readySig !== null && liveState.sig !== readySig) {
    const techTail = preview.inheritedTechNames.length > 0
      ? `，已同步${preview.inheritedTechNames.join('、')}`
      : preview.hasUnapplicableSelection
        ? '，已选科技均不适用'
        : '';
    const msg = liveState.sig === null
      ? ''
      : `${preview.buildingName}，每批 ${formatProductionNumber(preview.seconds)} 秒，共 ${preview.total} 名村民${techTail}`;
    setLiveState({ sig: readySig, msg });
  }

  if (preview.kind === 'loading') {
    return (
      <div className="usp-box usp-loading" data-t="unit-sustained-loading">
        <div className="usp-head ds-wrap">
          <h3 className="usp-title ds-title-sm">
            <span className="num nw">1 座</span>
            {preview.buildingName}不停出兵
          </h3>
        </div>
        {preview.mode === 'generic' && <p className="usp-basis-line ds-muted-xs">通用基准（未选文明 · 零手动升级）</p>}
        <p className="usp-loading-note ds-muted-xs">正在按科技树计算持续出兵村民…</p>
      </div>
    );
  }

  if (preview.kind === 'single-train') {
    return (
      <div className="usp-box" data-t="unit-sustained-single">
        <div className="usp-head ds-wrap">
          <h3 className="usp-title ds-title-sm">单次训练</h3>
        </div>
        <p className="ds-muted-sm">
          同场限 <span className="num nw">{preview.trainLimit} 名</span>，阵亡后可再训练。
        </p>
      </div>
    );
  }

  if (preview.kind === 'error') {
    return (
      <div className="usp-box usp-error" role="alert" data-t="unit-sustained-error">
        <div className="usp-head ds-wrap">
          <h3 className="usp-title ds-title-sm">
            <span className="num nw">1 座</span>
            {preview.buildingName}不停出兵
          </h3>
        </div>
        {preview.mode === 'generic' && <p className="usp-basis-line ds-muted-xs">通用基准（未选文明 · 零手动升级）</p>}
        <p className="usp-error-note ds-muted-xs">暂时无法核对训练点。</p>
        {onRetryTrees && (
          <button type="button" className="ud-btn usp-retry-btn" data-t="usp-retry-btn" onClick={onRetryTrees}>
            重新核对
          </button>
        )}
      </div>
    );
  }

  const exactTotal = preview.resources.reduce((sum, r) => sum + r.villagers, 0);

  return (
    <div className="usp-box" data-t="unit-sustained-preview">
      {preview.siteOptions.length >= 2 && onSelectBuilding && (
        <div className="usp-site-block" data-t="usp-site-block">
          <div className="usp-site-head">
            <span className="usp-site-title">持续生产</span>
            <span className="usp-site-sec num nw" data-t="usp-site-seconds">
              每批 {formatProductionNumber(preview.seconds)} 秒
            </span>
          </div>
          <div className="usp-site-group" role="radiogroup" aria-label="持续生产训练点">
            {preview.siteOptions.map((opt) => {
              const checked = opt.buildingId === preview.buildingId;
              return (
                <label key={opt.buildingId} className={`usp-site-option${checked ? ' is-checked' : ''}`}>
                  <input
                    type="radio"
                    className="usp-site-input"
                    name={`usp-site-${radioName}`}
                    value={opt.buildingId}
                    checked={checked}
                    onChange={() => onSelectBuilding(opt.buildingId)}
                  />
                  <span className="usp-site-face">
                    {checked && <Icon name="check" />}
                    <span>{opt.buildingName}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
      <div className="usp-head ds-wrap">
        <h3 className="usp-title ds-title-sm">
          <span className="num nw">1 座</span>
          {preview.buildingName}不停出兵
        </h3>
        <span className="usp-total ds-field-label" data-t="unit-sustained-total">
          共 <strong className="num nw">{preview.total} 名村民</strong>
        </span>
      </div>

      <div className="usp-tray ds-surface-2">
        <div className="usp-res-list">
          {preview.resources.map((res) => (
            <span key={res.key} className="usp-res-item" data-t={`usp-res-${res.key.toLowerCase()}`}>
              <StatIcon k={RK[res.key]!} t="" />
              <span className="usp-res-text">
                <span className="usp-res-task">{res.taskLabel}</span> <strong className="usp-res-val num nw">{res.rounded} 人</strong>
              </span>
            </span>
          ))}
        </div>
        <p className="usp-exact ds-text2-xs" data-t="usp-exact">
          理论 <span className="num nw">{exactTotal.toFixed(2)} 人</span>
        </p>
        {preview.trainCount > 1 && (
          <p className="usp-pair-note ds-text2-xs" data-t="usp-pair-note">
            成对训练：每次 <span className="num nw">{preview.trainCount} 只</span>，持续约{' '}
            <span className="num nw">{formatProductionNumber(preview.perMinute)} 只/分钟</span>
          </p>
        )}
      </div>

      <div className="usp-basis ds-muted-xs" data-t="usp-basis">
        {preview.mode === 'civ' ? (
          <>
            <p className="usp-basis-line">
              {preview.civZh} · {preview.ageLabel}
              {preview.unlockTechName ? ` · 含前置：${preview.unlockTechName}` : ''}
            </p>
            {preview.inheritedTechNames.length > 0 ? (
              <>
                <p className="usp-basis-line">已同步上方已选：{preview.inheritedTechNames.join('、')}</p>
                <p className="usp-basis-line">
                  <span className="num nw">步距 3 格</span> / <span className="num nw">农田 1 格</span>，不含补种、建造与住房。
                </p>
              </>
            ) : preview.hasUnapplicableSelection ? (
              <>
                <p className="usp-basis-line">已选科技均不适用于持续生产。</p>
                <p className="usp-basis-line">
                  零手动采集升级，<span className="num nw">步距 3 格</span> / <span className="num nw">农田 1 格</span>，不含补种、建造与住房。
                </p>
              </>
            ) : (
              <p className="usp-basis-line">
                零手动采集升级，<span className="num nw">步距 3 格</span> / <span className="num nw">农田 1 格</span>，不含补种、建造与住房。
              </p>
            )}
          </>
        ) : (
          <>
            <p className="usp-basis-line">通用基准（未选文明 · 零手动升级）</p>
            <p className="usp-basis-line">
              {preview.ageLabel} · <span className="num nw">步距 3 格</span> / <span className="num nw">农田 1 格</span>，不含补种、建造与住房。
            </p>
          </>
        )}
      </div>

      {preview.hasEcoWarnings && (
        <p className="usp-warn ds-row" data-t="usp-warn">
          <Icon name="info" />
          <span>部分经济机制未计入，详见持续生产。</span>
        </p>
      )}
      <span className="sr-only" role="status" aria-live="polite" data-t="usp-live-status">
        {liveState.msg}
      </span>
    </div>
  );
}
