/** Two-stage team bonuses page: static civs list first, async bonusUsage badges (issue 2643). */
import { useEffect, useMemo, useState } from 'react';
import { civs } from '../../../data';
import { computeTeamBonusHighlights, type TeamBonusCategoryFilter, type TeamBonusScope } from '../../../domain/dashboardCombatTeamBonuses';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import type { DashboardViewProps } from '../boardMeta';
import { DashboardBoardShell } from '../components/DashboardBoardShell';
import { CombatTeamBonusSection } from '../views/CombatTeamBonusSection';
import '../views/combat-team-bonus.css';

type BonusUsageModule = typeof import('../../../domain/bonusUsage');
let bonusUsagePromise: Promise<BonusUsageModule> | null = null;
const loadBonusUsage = () =>
  (bonusUsagePromise ??= import('../../../domain/bonusUsage').catch((err: unknown) => { bonusUsagePromise = null; throw err; }));

function TeamBonusesBody({ search, onViewParamsChange }: DashboardViewProps) {
  const params = new URLSearchParams(search);
  const useParam = params.get('use');
  const category: TeamBonusCategoryFilter =
    useParam === 'trade' || useParam === 'speed' || useParam === 'unlock' || useParam === 'combat' || useParam === 'eco' || useParam === 'vision'
      ? useParam
      : 'all';
  const scopeParam = params.get('scope');
  const scope: TeamBonusScope =
    scopeParam === 'solo' || scopeParam === 'team-trade' || scopeParam === 'shared-unit' ? scopeParam : 'all';
  const query = params.get('q') ?? '';
  const waterOnly = params.get('water') === '1';
  const ageOnly = params.get('limited') === '1';

  const [bonusModule, setBonusModule] = useState<BonusUsageModule | null>(null);
  const [bonusError, setBonusError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (bonusModule) return;
    let live = true;
    void loadBonusUsage().then(
      (mod) => { if (live) { setBonusModule(mod); setBonusError(false); } },
      (error: unknown) => {
        handleDynamicImportError(error, () => { if (live) setBonusError(true); }, { manual: attempt > 0, shouldProceed: () => live });
      },
    );
    return () => { live = false; };
  }, [bonusModule, attempt]);

  const levelState = bonusModule ? 'ready' : bonusError ? 'unavailable' : 'loading';
  const catalog = useMemo(
    () => computeTeamBonusHighlights(civs, (bonus) => (bonusModule ? bonusModule.bonusLevel(bonus) : null), levelState),
    [bonusModule, levelState],
  );

  return (
    <div className="dash-combat" data-testid="dashboard-team-bonuses-view">
      <CombatTeamBonusSection
        catalog={catalog}
        category={category}
        scope={scope}
        query={query}
        waterOnly={waterOnly}
        ageOnly={ageOnly}
        levelState={levelState}
        onRetryLevels={() => { setBonusError(false); setAttempt((v) => v + 1); }}
        onCategoryChange={(next) => onViewParamsChange({ use: next === 'all' ? undefined : next })}
        onScopeChange={(next) => onViewParamsChange({ scope: next === 'all' ? undefined : next })}
        onQueryChange={(next) => onViewParamsChange({ q: next || undefined }, { replace: true })}
        onWaterOnlyChange={(next) => onViewParamsChange({ water: next ? '1' : undefined })}
        onAgeOnlyChange={(next) => onViewParamsChange({ limited: next ? '1' : undefined })}
        onClearFilters={() => onViewParamsChange({ use: undefined, scope: undefined, q: undefined, water: undefined, limited: undefined })}
      />
    </div>
  );
}

export default function TeamBonusesPage() {
  return <DashboardBoardShell slug="team-bonuses">{(props) => <TeamBonusesBody {...props} />}</DashboardBoardShell>;
}
