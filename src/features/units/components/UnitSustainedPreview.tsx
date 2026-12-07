/* issue 1881：单位详情右栏「1 座主建筑不停出兵所需村民」紧凑摘要组件（全语义令牌，数字+单位包 .num.nw 防折行）。 */
import { formatProductionNumber } from '../../../domain/formatTime';
import type { UnitSustainedPreviewResult } from '../../../domain/unitSustainedPreview';
import { RK, StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

interface UnitSustainedPreviewProps {
  readonly preview: UnitSustainedPreviewResult;
}

export function UnitSustainedPreview({ preview }: UnitSustainedPreviewProps) {
  if (preview.kind === 'loading') {
    return (
      <div className="usp-box usp-loading" data-t="unit-sustained-loading">
        <div className="usp-head ds-wrap">
          <h3 className="usp-title ds-title-sm">
            <span className="num nw">1 座</span>
            {preview.buildingName}不停出兵
          </h3>
        </div>
        <p className="usp-loading-note ds-muted-xs">正在按科技树计算持续出兵村民…</p>
      </div>
    );
  }

  return (
    <div className="usp-box" data-t="unit-sustained-preview">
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
        {preview.trainCount > 1 && (
          <p className="usp-pair-note ds-text2-xs" data-t="usp-pair-note">
            成对训练：每次 <span className="num nw">{preview.trainCount} 只</span>，持续约{' '}
            <span className="num nw">{formatProductionNumber(preview.perMinute)} 只/分钟</span>
          </p>
        )}
      </div>

      <p className="usp-basis ds-muted-xs" data-t="usp-basis">
        {preview.mode === 'civ' ? (
          <>
            {preview.civZh} · {preview.ageLabel}
            {preview.unlockTechName ? ` · 含前置：${preview.unlockTechName}` : ''} ·{' '}
          </>
        ) : (
          <>通用基准（未选文明）· {preview.ageLabel} · </>
        )}
        零手动采集升级，<span className="num nw">步距 3 格</span> / <span className="num nw">农田 1 格</span>，不含补种、建造与住房。
      </p>

      {preview.hasEcoWarnings && (
        <p className="usp-warn ds-row" data-t="usp-warn">
          <Icon name="info" />
          <span>部分经济机制未计入，详见持续生产。</span>
        </p>
      )}
    </div>
  );
}
