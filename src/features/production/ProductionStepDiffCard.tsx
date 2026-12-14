import { formatProductionNumber as num } from '../../domain/formatTime';
import { Icon } from '../../shared/ui/Icon';
import {
  describeSignedChange,
  formatSignedDelta,
  type ProductionStepDiffView,
} from './productionStepDiff';

function StepArrow() {
  return <Icon name="arrow-right" className="ic production-inline-arrow" />;
}

export function ProductionStepDiffCard({
  diff,
  onUndo,
}: {
  diff: ProductionStepDiffView;
  onUndo: () => void;
}) {
  return (
    <section
      className="production-step-diff"
      aria-labelledby="production-step-diff-title"
      data-testid="production-step-diff"
    >
      <div className="production-step-diff-head">
        <h3 id="production-step-diff-title">
          <span className="sr-only">{diff.headlineSr}</span>
          <span aria-hidden="true" className="production-step-diff-headline">
            {diff.crossesEmpty ? (
              diff.headline
            ) : (
              <>
                上一步 ·{' '}
                <span className="num nw">
                  {num(diff.beforeTotal)} <StepArrow /> {num(diff.afterTotal)} 人（{formatSignedDelta(diff.totalDelta)}）
                </span>
              </>
            )}
          </span>
        </h3>
        <button
          type="button"
          className="btn production-undo-btn"
          data-testid="production-undo-btn"
          onClick={onUndo}
        >
          <Icon name="rotate-ccw" />
          撤销上一步
        </button>
      </div>
      <div className="production-step-diff-meta">
        <div className="production-step-diff-line">
          <span className="production-step-diff-k num nw">{diff.rowLabel}</span>
          <span className="production-step-diff-v">
            {diff.actionParts.prefix}
            {diff.actionParts.before}
            {diff.actionParts.after && (
              <>
                {' '}
                <StepArrow /> {diff.actionParts.after}
              </>
            )}
            {diff.actionParts.suffix}
          </span>
        </div>
        {diff.outputParts && (
          <div className="production-step-diff-line">
            <span className="production-step-diff-k">本行产量</span>
            <span className="production-step-diff-v num">
              {diff.outputParts.before}
              {diff.outputParts.after && (
                <>
                  {' '}
                  <StepArrow /> {diff.outputParts.after}
                </>
              )}
              {diff.outputParts.suffix}
            </span>
          </div>
        )}
      </div>
      {!diff.crossesEmpty && (
        <>
          {diff.resources.length > 0 ? (
            <div className="production-step-diff-table" role="region" aria-label="全队资源与分民变化">
              <div className="production-step-diff-row is-head" aria-hidden="true">
                <span>全队</span>
                <span>毛开销 / 分</span>
                <span>采集村民</span>
              </div>
              {diff.resources.map((res) => {
                const spendDeltaText = formatSignedDelta(res.spendDelta);
                const vilDeltaText = formatSignedDelta(res.villagersDelta);
                const vilTone = res.villagersDelta > 0 ? ' is-up' : res.villagersDelta < 0 ? ' is-down' : '';
                const spendTone = res.spendDelta > 0 ? ' is-up' : res.spendDelta < 0 ? ' is-down' : '';
                return (
                  <div className="production-step-diff-group" key={res.key} data-testid={`production-diff-${res.key}`}>
                    <div className="production-step-diff-row">
                      <span className="production-step-diff-res">
                        <span className={`production-res-dot res-${res.key.toLowerCase()}`} aria-hidden="true" />
                        {res.label}
                      </span>
                      <span className={`production-step-diff-cell num${spendTone}`}>
                        <span className="sr-only">
                          毛开销每分钟原 {num(res.beforeSpend)}，现 {num(res.afterSpend)}，{describeSignedChange(res.spendDelta)}
                        </span>
                        <span aria-hidden="true">
                          <span className="nw">
                            {num(res.beforeSpend)} <StepArrow /> {num(res.afterSpend)}
                          </span>{' '}
                          <span className="production-step-delta nw">({spendDeltaText})</span>
                        </span>
                      </span>
                      <span className={`production-step-diff-cell num${vilTone}`}>
                        <span className="sr-only">
                          采集村民原 {num(res.beforeVillagers)} 人，现 {num(res.afterVillagers)} 人，{describeSignedChange(res.villagersDelta, '人')}
                        </span>
                        <span aria-hidden="true">
                          <span className="nw">
                            {num(res.beforeVillagers)} <StepArrow /> {num(res.afterVillagers)}
                          </span>{' '}
                          <span className="production-step-delta nw">({vilDeltaText})</span>
                        </span>
                      </span>
                    </div>
                    {res.hasNetGap && (
                      <div className="production-step-diff-net" data-testid={`production-diff-net-${res.key}`}>
                        <span className="sr-only">
                          {res.label}净缺口原 {num(res.beforeNetGap)}，现 {num(res.afterNetGap)} 每分钟，{describeSignedChange(res.netGapDelta)}
                        </span>
                        <span aria-hidden="true">
                          净缺口{' '}
                          <span className="num nw">
                            {num(res.beforeNetGap)} <StepArrow /> {num(res.afterNetGap)} / 分
                          </span>
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
              {diff.unchangedCount > 0 && <p className="production-step-diff-foot">其余资源不变</p>}
            </div>
          ) : (
            <p className="production-step-diff-foot">全队毛开销和分民不变</p>
          )}
        </>
      )}
    </section>
  );
}
