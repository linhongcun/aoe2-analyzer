/** 科技模拟器左栏「勾选科技」（含窄屏吸顶摘要条插槽、圣物条件、分组勾选行与本方常驻团队加成，Issue 1912）。 */
import type { ReactNode } from 'react';
import { costTechBadgeMap } from '../../../domain/simEffectiveCost';
import type { SimReadyState } from '../../../domain/simWorkbench';
import { SimTeamBonusCard, type SimTeamBonusItem } from '../../../shared/ui/sim/SimTeamBonusCard';
import { SimTechGroupList } from '../../../shared/ui/sim/SimTechGroups';

export interface SimTechColumnProps {
  state: SimReadyState;
  teamBonuses: readonly SimTeamBonusItem[];
  summaryBar: ReactNode;
  onToggleTech: (techId: number) => void;
  onChangeRelics: (relics: number) => void;
}

export function SimTechColumn({ state, teamBonuses, summaryBar, onToggleTech, onChangeRelics }: SimTechColumnProps) {
  return (
    <div className="simw-left">
      {summaryBar}
      <h2 className="simw-col-title simw-left-title">勾选科技</h2>
      <SimTechGroupList
        avail={state.avail}
        civ={state.civ}
        age={state.age}
        sel={state.sel}
        isCheckable={(item) => state.selectableAll.has(item.t.id)}
        onToggle={onToggleTech}
        costTechBadges={costTechBadgeMap(state.costTechs)}
        relicControl={state.relicBonus ? { value: state.relics, bonus: state.relicBonus, onChange: onChangeRelics } : undefined}
      />
      <SimTeamBonusCard civ={state.civ} teamBonuses={teamBonuses} headingLevel={2} />
    </div>
  );
}
