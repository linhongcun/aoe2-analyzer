/** 单位详情「科技模拟器」区块及子形态口径横幅（Issue 1456 从 UnitDetail 抽离，零直引 SimPanel）。 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { siegeAttackerTechs } from '../../../domain/siege';
import type { SimRoute } from '../../../domain/simulator';
import type { Trees, Unit, UnitForm } from '../../../domain/types';
import { FORM_KIND_META } from '../../../domain/unitForm';
import type { SimNavigationAdapter } from '../../../shared/hooks/useSimState';
import { Icon } from '../../../shared/ui/Icon';
import Simulator from '../../../shared/ui/sim/Simulator';
import { TractionSiegeEntry } from './TractionSiegeEntry';

export function UnitSimSection({
  u,
  owner,
  alternate,
  trees,
  treeWaiting,
  workspace,
  showEngine,
  contextCiv,
  invalidCombatProjection,
  simulatorRoute,
  simNavigationAdapter,
  openSim,
  closeSim,
}: {
  u: Unit;
  owner: Unit;
  alternate: UnitForm | undefined;
  trees: Trees | null;
  treeWaiting: ReactNode;
  workspace: boolean;
  showEngine: boolean;
  contextCiv?: string;
  invalidCombatProjection: boolean;
  simulatorRoute: SimRoute;
  simNavigationAdapter: SimNavigationAdapter;
  openSim: () => void;
  closeSim: () => void;
}) {
  const meta = alternate ? FORM_KIND_META[alternate.kind] : null;
  const ownerBuilding = owner.bz.replace(/\s+/g, '');
  return (
    <section className="ud-section" id="unit-sim" aria-label="科技模拟器">
      <div className="ud-sim-entry ds-panel ds-wrap">
        <div>
          <h2>科技模拟器</h2>
          <p data-t="unit-sim-lede">选择文明与科技，查看当前形态的近似属性和费用。展开后配置区标题「文明与科技」。</p>
        </div>
        {workspace ? (
          <button type="button" className="ud-btn" onClick={closeSim}>
            返回概览
          </button>
        ) : (
          <button type="button" className="ud-btn" onClick={openSim}>
            打开科技模拟器 <Icon name="arrow-right" />
          </button>
        )}
      </div>
      {workspace && (
        <div className="ud-workspace" data-t="workspace-open">
          {alternate && meta && (
            <div className="sim-form-banner ds-row-wrap-between" role="region" aria-label="形态模拟口径" data-t="sim-form-banner">
              <div className="sim-form-banner-main">
                <div className="sim-form-banner-head ds-row-wrap">
                  <strong>当前模拟：{u.zh}</strong>
                  <span className="sim-form-kind-tag nw">
                    <Icon name={meta.icon} className="ic" />
                    {meta.simTag}
                  </span>
                </div>
                <p className="sim-form-banner-sub ds-muted-sm">
                  {alternate.kind === 'dismount'
                    ? `由骑乘形态被击倒后单向生成，无独立训练建筑与造价（归属骑乘原单位「${owner.zh}」，${ownerBuilding}）；不进入持续生产。`
                    : `造价与训练建筑归属原单位「${owner.zh}」（${ownerBuilding}）；本形态不可直接训练，不进入持续生产。`}
                </p>
              </div>
              <Link className="ud-btn sim-form-banner-back" to={`/unit/${owner.id}?tab=sim`} data-t="sim-form-back">
                <Icon name="arrow-left" className="ic" />
                {meta.simBackLabel}
              </Link>
            </div>
          )}
          {!trees ? (
            treeWaiting
          ) : showEngine ? (
            <Simulator
              key={u.id}
              u={u}
              route={simulatorRoute}
              navigationAdapter={simNavigationAdapter}
              renderToolEntry={(S, unit) => {
                if (unit.id !== 1942) return null;
                const techs = siegeAttackerTechs(unit, S.civ, S.ctx).filter((t) => S.sel.has(t.id));
                return <TractionSiegeEntry civ={S.civ} techs={techs.map((t) => t.id)} techNames={techs.map((t) => t.zh)} testId="sim-siege-entry" />;
              }}
            />
          ) : invalidCombatProjection ? (
            <p role="alert" data-t="workspace-invalid-target">
              本单位攻击或护甲类别资料异常，已停用模拟器；不会用清理后的零值代替原始数据。
            </p>
          ) : (
            <>
              {u.id === 1942 && contextCiv && <TractionSiegeEntry civ={contextCiv} techs={[]} techNames={[]} testId="sim-siege-entry" />}
              <p>该文明无法训练本单位，因此不给出该文明的近似模拟值。</p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
