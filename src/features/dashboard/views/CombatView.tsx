import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { civs } from '../../../data';
import { computeDashboardCombatData, type DashboardCombatData } from '../../../domain/dashboardCombat';
import { makeSimContext } from '../../../domain/simulator';
import { Icon } from '../../../shared/ui/Icon';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { DashboardSliceSkeleton } from '../components/DashboardPrimitives';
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
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function CombatLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="dash-error combat-load-error" role="alert">
      <div className="dash-error-copy">
        <h3><Icon name="circle-alert" /> 战斗目录数据加载失败</h3>
        <p>战斗断点、机制目录或团队加成建模标签未能完整加载。为避免输出残缺结论，本视图已停止渲染；请检查网络后重试。</p>
      </div>
      <div className="dash-error-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <Icon name="rotate-ccw" /> 重新加载当前视图
        </button>
        <Link className="btn btn-secondary" to="/dashboard">返回默认看板</Link>
      </div>
    </div>
  );
}

export default function CombatView() {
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

  const resourceError = resources.core.error || resources.trees.error || bonusError || Boolean(computed.error);
  const pending = resources.core.pending || resources.trees.pending || !resources.core.data || !resources.trees.data || !bonusModule;

  const retry = () => {
    resources.retry();
    if (bonusError) {
      setBonusError(false);
      setBonusAttempt((value) => value + 1);
    }
  };

  if (resourceError) return <CombatLoadError onRetry={retry} />;
  if (pending || !computed.data) return <DashboardSliceSkeleton label="实战冷知识" />;

  return (
    <div className="dash-combat" data-testid="dashboard-combat-view">
      <div className="dash-view-controls combat-view-controls">
        <nav className="dash-anchor-nav" aria-label="战斗专题快跳">
          <button type="button" onClick={() => jumpTo('dash-combat-breakpoints')}>01 升级少打几下</button>
          <button type="button" onClick={() => jumpTo('dash-combat-mechanisms')}>02 克制与特殊机制</button>
          <button type="button" onClick={() => jumpTo('dash-combat-team-bonuses')}>03 1v1 团队加成</button>
        </nav>
      </div>
      <CombatBreakpointsSection cards={computed.data.breakpoints} />
      <CombatMechanismsSection
        highCounters={computed.data.highCounters}
        negativeArmor={computed.data.negativeArmor}
        specialMechanisms={computed.data.specialMechanisms}
      />
      <CombatTeamBonusSection catalog={computed.data.teamBonuses} />
    </div>
  );
}
