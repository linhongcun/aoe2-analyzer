import type { FormationImperialSteadySuccess } from '../../../domain/formationImperialSteady';
import type { FormationSteadyQueryValues } from '../../../domain/formationSteadyRoute';
import {
  describePopulationDiff,
  fmtDurationSec,
  fmtInt,
  fmtPopMilli,
  formatBuildingSummary,
  formatSteadyModeBadge,
  formatSteadyReseedNotice,
} from '../logic/formationQueryParams';
import type { SplitDisplayState } from '../logic/formationSteadySplitActions';
import { rememberSteadyDetailsTrigger } from '../logic/useSteadyFeedback';

interface FormationSteadyConclusionProps {
  readonly steady: FormationImperialSteadySuccess;
  readonly steadyValues: FormationSteadyQueryValues;
  readonly displayState: SplitDisplayState;
  readonly variant: 'desktop' | 'mobile';
  readonly detailsOpen?: boolean;
  readonly detailsBodyId?: string;
  readonly onOpenSteadyDetails?: () => void;
  readonly onJumpToSteady?: () => void;
}

export function FormationSteadyConclusion({
  steady,
  steadyValues,
  displayState,
  variant,
  detailsOpen = false,
  detailsBodyId,
  onOpenSteadyDetails,
  onJumpToSteady,
}: FormationSteadyConclusionProps) {
  const modeBadge = formatSteadyModeBadge(steadyValues);
  const armyBudgetMilli = steady.heroPopMilli + steady.remainingPopMilli;
  const usedMilli = steady.heroPopMilli + steady.armyPopUsedMilli;
  const hasHero = steady.heroPopMilli > 0;
  const allocRows = steady.allocation?.ok ? steady.allocation.rows : [];
  const totalQty = allocRows.reduce((sum, r) => sum + r.qty, 0);
  const allCapped = allocRows.length > 0 && allocRows.every((r) => r.hitCap || r.lockedByTrainLimit);
  const diff = describePopulationDiff({
    targetMilli: armyBudgetMilli,
    usedMilli,
    unspentMilli: steady.unspentPopMilli,
    totalQty,
    hasHero,
    allCapped,
  });
  const bldgSummary = formatBuildingSummary(steady.rows);
  const duration = fmtDurationSec(steady.actualRebuildMinutes);
  const reseedNotice = !displayState.isBlocked && steady.status === 'ok' ? formatSteadyReseedNotice(steady) : null;
  const pastureReseed = !displayState.isBlocked && steady.status === 'ok' && steady.farmReseed.kind === 'ok' && steady.farmReseed.isPasture ? steady.farmReseed : null;
  const isBlocked = displayState.isBlocked;
  const isWarn = isBlocked && displayState.topTone === 'warn';
  const popCap = Math.floor(steady.popCapMilli / 1000);

  return (
    <section
      id="fm-steady-conclusion"
      className={`fm-steady-conclusion is-${variant}${isBlocked ? (isWarn ? ' is-warn' : ' is-blocked') : ''}`}
      tabIndex={-1}
      aria-label="帝王稳态"
      data-testid="fm-steady-conclusion"
    >
      <div className="fm-sc-head">
        <span className="fm-sc-title">
          帝王稳态 · <span className="num nw">{popCap} 人口</span>
          {popCap > 200 && (
            <span className="fm-sc-popcap-bonus nw" data-testid="fm-sc-popcap-bonus">含哥特帝王 +{popCap - 200} 人口上限</span>
          )}
        </span>
        <span className="fm-sc-badge nw">{modeBadge}</span>
      </div>

      {isBlocked ? (
        <div className="fm-sc-blocked-row">
          <p
            className={isWarn ? 'fm-sc-warn' : 'fm-sc-alert'}
            data-testid={displayState.kind === 'facility-full' ? 'fm-steady-facility-full' : undefined}
          >
            {displayState.topTitle}
          </p>
          {displayState.showJumpButton && onJumpToSteady && (
            <button
              type="button"
              className="fm-inline-btn fm-sc-jump-btn"
              data-testid="fm-sc-jump-steady"
              onClick={onJumpToSteady}
            >
              查看补兵安排
            </button>
          )}
        </div>
      ) : steady.status === 'hero-only' ? (
        <p className="fm-sc-empty-hero">仅有固定英雄，无需持续补兵。</p>
      ) : (
        <>
          <div className="fm-sc-main">
            <span className="fm-sc-stat" data-testid="fm-steady-villagers">
              <strong className="num nw">{fmtInt(steady.villagers)}</strong>
              <span className="nw"> 名村民</span>
              {steady.villagers * 1000 !== steady.villagerPopMilli && (
                <span className="fm-sc-sub nw">（占 <span className="num">{fmtPopMilli(steady.villagerPopMilli)}</span> 人口）</span>
              )}
            </span>
            {steady.facilityPopMilli > 0 && (
              <>
                <span className="fm-sc-sep" aria-hidden="true">·</span>
                <span className="fm-sc-stat" data-testid="fm-steady-facility-pop">
                  <span className="nw">设施 </span>
                  <strong className="num nw">{fmtPopMilli(steady.facilityPopMilli)}</strong>
                  <span className="nw"> 人口</span>
                </span>
              </>
            )}
            <span className="fm-sc-sep" aria-hidden="true">·</span>
            <span className="fm-sc-stat" data-testid="fm-steady-remaining">
              <span className="nw">余军 </span>
              <strong className="num nw">{fmtPopMilli(armyBudgetMilli)}</strong>
              <span className="nw"> 人口</span>
            </span>
          </div>

          {!diff.isSimple && (
            <div className="fm-sc-diff" data-testid="fm-steady-pop-diff">
              {diff.showUsed && (
                <span className="nw" data-testid="fm-steady-army-used">实占 <span className="num">{fmtPopMilli(usedMilli)}</span> 人口</span>
              )}
              {diff.showQty && (
                <span className="nw" data-testid="fm-steady-army-qty">实编 <span className="num">{fmtInt(totalQty)}</span> 只</span>
              )}
              {diff.showUnspent && (
                <span className="nw" data-testid="fm-steady-unspent">未用 <span className="num">{fmtPopMilli(steady.unspentPopMilli)}</span> 人口（{diff.unspentReason}）</span>
              )}
            </div>
          )}

          {(bldgSummary || duration) && (
            <p className="fm-sc-meta">
              {bldgSummary && <span className="fm-sc-bldgs">{bldgSummary}</span>}
              {bldgSummary && duration && <span className="fm-sc-dot" aria-hidden="true">·</span>}
              {duration && (
                <span className="fm-sc-time">
                  约 <strong className="num nw">{duration}</strong>
                  {steady.hasPausedRows ? '补齐在产兵种（不含暂停兵种）' : '补齐整队'}
                </span>
              )}
            </p>
          )}

          {reseedNotice && (
            <div className="fm-sc-reseed" data-testid="fm-steady-reseed">
              <p className="fm-sc-reseed-primary">
                {pastureReseed ? (
                  <>
                    牧场补种 <span className="num nw">{pastureReseed.woodPerMin.toFixed(2)} 木/分</span> · <span className="num nw">{fmtInt(pastureReseed.farmWoodCost)} 木</span> / <span className="num nw">{fmtInt(pastureReseed.foodPerFarm)} 食</span>
                  </>
                ) : (
                  reseedNotice.primary
                )}
              </p>
              {reseedNotice.detail && (
                <p className="fm-sc-reseed-detail">
                  {pastureReseed ? (
                    steady.farmReseedClosed ? (
                      <>
                        牧场补种 · 已计入总人数。直产 <span className="num nw">{fmtInt(steady.baseVillagers)} 名</span> + 补种 <span className="num nw">{fmtInt(steady.reseedVillagersApplied)} 名</span> = <span className="num nw">{fmtInt(steady.villagers)} 名</span>村民（畜牧季移 <span className="num nw">{fmtInt(pastureReseed.pastureAnimals ?? 9)} 只</span>）。产食村民人数暂以农田速率代理，双牧民实收待实测。
                      </>
                    ) : (
                      <>
                        牧场补种 · 另计。补种另需 <span className="num nw">{fmtInt(pastureReseed.villagers)} 名</span>伐木工，未计入总人数。产食村民人数暂以农田速率代理，双牧民实收待实测。
                      </>
                    )
                  ) : (
                    reseedNotice.detail
                  )}
                  {steady.farmReseedClosed && steady.farmReseed.kind === 'ok' && onOpenSteadyDetails && (
                    <button
                      type="button"
                      className="fm-inline-btn fm-sc-detail-link"
                      aria-expanded={detailsOpen}
                      aria-controls={detailsBodyId}
                      onClick={(e) => {
                        rememberSteadyDetailsTrigger(e.currentTarget);
                        onOpenSteadyDetails();
                      }}
                    >
                      查看明细
                    </button>
                  )}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
