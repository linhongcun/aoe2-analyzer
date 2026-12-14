import { useEffect, useMemo, useState } from 'react';
import { civs } from '../../../data';
import { computeDashboardCombatData, type DashboardCombatData } from '../../../domain/dashboardCombat';
import { makeSimContext } from '../../../domain/simulator';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { DashboardSliceError, DashboardSliceSkeleton } from '../components/DashboardPrimitives';
import type { DashboardViewProps } from '../dashboardRegistry';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { CombatBreakpointsSection } from './CombatBreakpointsSection';
import { CombatMechanismsSection } from './CombatMechanismsSection';
import { CombatTeamBonusSection } from './CombatTeamBonusSection';
import './combat-view.css';

type BonusUsageModule = typeof import('../../../domain/bonusUsage');

let bonusUsagePromise: Promise<BonusUsageModule> | null = null;
function loadBonusUsage(): Promise<BonusUsageModule> {
  bonusUsagePromise ??= import('../../../domain/bonusUsage').catch((error: unknown) => {
    bonusUsagePromise = null;
    throw error;
  });
  return bonusUsagePromise;
}

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

export default function CombatView({ search, onViewParamsChange }: DashboardViewProps) {
  const params = new URLSearchParams(search);
  const ageParam = params.get('age');
  const breakpointEra = ageParam === '2' || ageParam === '3' || ageParam === '4' ? (Number(ageParam) as 2 | 3 | 4) : 0;
  const effectParam = params.get('effect');
  const breakpointEffect = effectParam === 'crossed' || effectParam === 'unchanged' ? effectParam : 'all';
  const armorMode = params.get('armor') === 'all' ? 'all' : 'melee';
  const useParam = params.get('use');
  const teamCategory = useParam === 'speed' || useParam === 'unlock' || useParam === 'combat' || useParam === 'eco' || useParam === 'vision' ? useParam : 'all';
  const teamQuery = params.get('q') ?? '';
  const waterOnly = params.get('water') === '1';
  const ageOnly = params.get('limited') === '1';
  const resources = useCoreTrees();
  const [bonusModule, setBonusModule] = useState<BonusUsageModule | null>(null);
  const [bonusError, setBonusError] = useState(false);
  const [bonusAttempt, setBonusAttempt] = useState(0);

  useEffect(() => {
    if (!resources.core.data || !resources.trees.data || bonusModule) return;
    let live = true;
    void loadBonusUsage().then(
      (mod) => {
        if (!live) return;
        setBonusModule(mod);
      },
      (error: unknown) => {
        handleDynamicImportError(
          error,
          () => {
            if (!live) return;
            setBonusError(true);
          },
          { manual: bonusAttempt > 0, shouldProceed: () => live },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [resources.core.data, resources.trees.data, bonusModule, bonusAttempt]);

  const computed = useMemo((): { data?: DashboardCombatData; error?: unknown } => {
    const core = resources.core.data;
    const trees = resources.trees.data;
    if (!core || !trees || !bonusModule) return {};
    try {
      return {
        data: computeDashboardCombatData({
          ctx: makeSimContext(core.techs, trees),
          civs,
          units: core.units,
          unitById: core.unitById,
          techs: core.techs,
          trees,
          resolveBonusLevel: bonusModule.bonusLevel,
        }),
      };
    } catch (error) {
      return { error };
    }
  }, [resources.core.data, resources.trees.data, bonusModule]);

  const pending = resources.core.pending || resources.trees.pending || !resources.core.data || !resources.trees.data || !bonusModule;
  const failure = resources.core.error
    ? {
        label: '核心目录',
        retry: () => {
          resources.core.retry();
          if (resources.trees.error) resources.trees.retry();
        },
      }
    : resources.trees.error
      ? { label: '科技树', retry: resources.trees.retry }
      : bonusError
        ? {
            label: '加成使用模块',
            retry: () => {
              setBonusError(false);
              setBonusAttempt((value) => value + 1);
            },
          }
        : computed.error
          ? { label: '实战冷知识', retry: resources.retry, incomplete: true }
          : null;

  if (failure)
    return <DashboardSliceError sliceLabel={failure.label} incomplete={'incomplete' in failure && failure.incomplete === true} onRetry={failure.retry} />;
  if (pending || !computed.data) return <DashboardSliceSkeleton label="实战冷知识" />;

  return (
    <div className="dash-combat" data-testid="dashboard-combat-view">
      <div className="dash-view-controls combat-view-controls ds-wrap">
        <nav className="dash-anchor-nav" aria-label="战斗专题快跳">
          <button type="button" onClick={() => jumpTo('dash-combat-breakpoints')}>
            01 升级少打几下
          </button>
          <button type="button" onClick={() => jumpTo('dash-combat-mechanisms')}>
            02 克制与特殊机制
          </button>
          <button type="button" onClick={() => jumpTo('dash-combat-team-bonuses')}>
            03 1v1 团队加成
          </button>
        </nav>
      </div>
      <CombatBreakpointsSection
        cards={computed.data.breakpoints}
        era={breakpointEra}
        result={breakpointEffect}
        onEraChange={(next) => onViewParamsChange({ age: next === 0 ? undefined : String(next) })}
        onResultChange={(next) => onViewParamsChange({ effect: next === 'all' ? undefined : next })}
      />
      <CombatMechanismsSection
        highCounters={computed.data.highCounters}
        negativeArmor={computed.data.negativeArmor}
        specialMechanisms={computed.data.specialMechanisms}
        armorMode={armorMode}
        onArmorModeChange={(next) => onViewParamsChange({ armor: next === 'melee' ? undefined : next })}
      />
      <CombatTeamBonusSection
        catalog={computed.data.teamBonuses}
        category={teamCategory}
        query={teamQuery}
        waterOnly={waterOnly}
        ageOnly={ageOnly}
        onCategoryChange={(next) => onViewParamsChange({ use: next === 'all' ? undefined : next })}
        onQueryChange={(next) => onViewParamsChange({ q: next || undefined }, { replace: true })}
        onWaterOnlyChange={(next) => onViewParamsChange({ water: next ? '1' : undefined })}
        onAgeOnlyChange={(next) => onViewParamsChange({ limited: next ? '1' : undefined })}
        onClearFilters={() => onViewParamsChange({ use: undefined, q: undefined, water: undefined, limited: undefined })}
      />
    </div>
  );
}
