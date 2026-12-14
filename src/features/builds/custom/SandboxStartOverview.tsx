import { useMemo } from 'react';
import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import type { Trees } from '../../../domain/types';
import { BuildingIcon, StatIcon, UnitIcon } from '../../../shared/ui/art';
import { naturalFoodConfigFromDraft } from './plannerAdapter';
import { resolveSandboxStartState } from './sandboxStartState';
import type { CustomBuildDraft } from './customBuildCodec';

const RES_ORDER: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const RES_LABEL: Record<Res, string> = { food: '食物', wood: '木材', gold: '黄金', stone: '石料' };
const RES_ICON: Record<Res, string> = { food: 'food', wood: 'wood', gold: 'gold', stone: 'stone' };

/** 初始情况只读标准开局卡：单位、建筑、库存与地图自然食源。 */
export function SandboxStartOverview({ draft, core, trees }: { draft: CustomBuildDraft; core: Core; trees: Trees }) {
  const start = useMemo(() => resolveSandboxStartState(draft.civ, draft.mapId, core, trees), [draft.civ, draft.mapId, core, trees]);
  const food = useMemo(() => naturalFoodConfigFromDraft(draft), [draft]);
  const villager = core.unitById[start.villagerUnitId];
  const scout = start.scoutUnitId === null ? null : core.unitById[start.scoutUnitId];
  const tc = core.buildingById[start.townCenterBuildingId];
  const extras = start.extraBuildings.filter((row) => row.buildingId !== start.townCenterBuildingId);
  const herdName = food.herd === 'cow' ? '牛' : '羊';

  return (
    <div className="cbo-start-overview" data-testid="cbo-start-overview">
      <div className="cbo-start-entities">
        <div className="cbo-start-card">
          {tc ? <BuildingIcon b={tc} /> : null}
          <span>城镇中心</span>
          <strong className="num nw">{start.townCenterCount} 座</strong>
        </div>
        <div className="cbo-start-card">
          {scout ? <UnitIcon u={scout} /> : null}
          <span>侦察单位</span>
          <strong className="num nw">{scout && start.scoutCount > 0 ? `${start.scoutCount} 个` : '无'}</strong>
        </div>
        <div className="cbo-start-card">
          {villager ? <UnitIcon u={villager} /> : null}
          <span>村民</span>
          <strong className="num nw">{start.villagers} 人</strong>
        </div>
      </div>
      {extras.length > 0 && (
        <p className="cbo-start-extra ds-muted-xs">
          额外起始建筑：
          {extras.map((row, index) => (
            <span key={row.buildingId}>
              {index > 0 ? ' · ' : ''}
              {core.buildingById[row.buildingId]?.zh ?? `建筑 ${row.buildingId}`} <span className="num nw">×{row.count}</span>
            </span>
          ))}
        </p>
      )}
      <div className="cbo-start-stock" aria-label="起始库存">
        {RES_ORDER.map((res) => (
          <div className={`cbo-start-res is-${res}`} key={res}>
            <span className="ds-inline-sm">
              <StatIcon k={RES_ICON[res]} t={RES_LABEL[res]} /> {RES_LABEL[res]}
            </span>
            <strong className="num nw">{Math.round(start.stock[res])}</strong>
          </div>
        ))}
      </div>
      <p className="cbo-map-food ds-muted-xs">
        地图食源：<span className="num nw">{food.sheep} {herdName}</span> · <span className="num nw">{food.boar} 野猪</span> ·{' '}
        <span className="num nw">{food.berries} 浆果丛</span>
        {food.deerCount > 0 && <> · 另设 <span className="num nw">{food.deerCount} 鹿</span>推回</>}
      </p>
    </div>
  );
}
