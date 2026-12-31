import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import { entityCivLink } from '../../../domain/civRoute';
import { formatProductionNumber } from '../../../domain/formatTime';
import { mapucheSettlementUnitTimes } from '../../../domain/production';
import { AGE_ZH } from '../../../domain/ratings';
import type { Unit } from '../../../domain/types';
import { MAPUCHE_CIV, SETTLEMENT, type trainingSites } from '../../../domain/unitTrainingSites';
import { ECO } from '../../../data/eco';
import { TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { BuildingTag } from './unitDetailParts';

const MONASTERY = 104;
const validPos = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);

export function hasDistinctDualSiteIdentity(training: ReturnType<typeof trainingSites>): boolean {
  return (
    training?.kind === 'available' &&
    Boolean(training.additional?.some(({ building }) => building === MONASTERY && building !== training.primary.building))
  );
}

export function UnitTrainingConditions({
  training,
  core,
  unit,
  civ,
}: {
  training: ReturnType<typeof trainingSites>;
  core: Core;
  unit: Pick<Unit, 'id' | 'age'>;
  civ?: string;
}) {
  if (!training) return null;
  if (training.kind === 'unavailable') return <p className="ud-kicker">当前文明无法训练这个单位。</p>;

  const { primary, conditional, exceptions, additional } = training;
  if (hasDistinctDualSiteIdentity(training)) {
    const ecoUnit = ECO.units[unit.id];
    const primaryRow = core.buildingById[primary.building];
    const primarySec = validPos(ecoUnit?.timeAt?.[primary.building] ?? ecoUnit?.trainTime);
    return (
      <>
        <div className="ud-obtain-sites" data-t="ud-obtain-sites">
          <div className="ud-obtain-site-item">
            <BuildingTag building={primaryRow} id={primary.building} zh={primaryRow?.zh ?? '资料待核'} civ={primary.civ} />
            <span className="num nw">
              <Icon name="clock" />
              {primarySec !== null ? `基础 ${formatProductionNumber(primarySec)} 秒` : '资料待核'}
            </span>
          </div>
          {additional?.map(({ civ: owner, building }) => {
            const row = core.buildingById[building];
            const sec = building === MONASTERY ? validPos(ecoUnit?.timeAt?.[MONASTERY]) : validPos(ecoUnit?.timeAt?.[building] ?? ecoUnit?.trainTime);
            return (
              <div className="ud-obtain-site-item" key={`${owner}-${building}`}>
                <BuildingTag building={row} id={building} zh={row?.zh ?? '资料待核'} civ={owner} />
                <span className="num nw">
                  <Icon name="clock" />
                  {sec !== null ? `基础 ${formatProductionNumber(sec)} 秒` : '资料待核'}
                </span>
              </div>
            );
          })}
        </div>
        <p className="ud-kicker">基础耗时不含科技。征招不作用于修道院。</p>
        <p className="ud-kicker">城堡时代可在修道院训练普通神庙护卫，无需建造城堡。精锐升级仍在兵营研究。</p>
      </>
    );
  }

  const tech = conditional && core.techById[conditional.tech];
  const alternate = conditional && core.buildingById[conditional.building];
  return (
    <>
      {exceptions?.map(({ civ: owner, building }) => {
        const row = core.buildingById[building];
        if (!row || !owner) return null;
        return (
          <p className="ud-training-condition ds-row-wrap" key={owner}>
            <span>{civByEn(owner)?.zh ?? owner}：</span>
            <BuildingTag building={row} id={row.id} zh={row.zh} civ={owner} />
          </p>
        );
      })}
      {conditional && (
        <p className="ud-training-condition ds-row-wrap">
          <span className="ud-training-requirement ds-row">
            研究
            {tech ? (
              <Link className="ud-tag" to={entityCivLink('tech', tech.id, conditional.civ)}>
                <TechIcon t={tech} />
                {tech.zh}
              </Link>
            ) : (
              <span>相应科技</span>
            )}
            后：
          </span>
          <BuildingTag building={alternate} id={conditional.building} zh={alternate?.zh ?? '资料待核'} civ={conditional.civ} />
        </p>
      )}
      {additional?.map(({ civ: owner, building }) => {
        const row = core.buildingById[building];
        if (!row) return null;
        const isSettlement = owner === MAPUCHE_CIV && building === SETTLEMENT;
        const prefix = isSettlement && civ === owner ? '另可在：' : `${civByEn(owner)?.zh ?? owner}另可在：`;
        const schedule = isSettlement ? mapucheSettlementUnitTimes(unit) : [];
        return (
          <Fragment key={`${owner}-${building}`}>
            <p className="ud-training-condition ds-row-wrap">
              <span>{prefix}</span>
              <BuildingTag building={row} id={row.id} zh={row.zh} civ={owner} />
            </p>
            {schedule.length > 0 && (
              <p className="ud-kicker">
                聚落训练较慢，时间随时代缩短：
                {schedule.map((item, idx) => (
                  <Fragment key={item.age}>
                    {idx > 0 && ' · '}
                    {AGE_ZH[item.age]} <span className="num nw">{formatProductionNumber(item.seconds)} 秒</span>
                  </Fragment>
                ))}
                。不含科技；征招不作用于聚落。
              </p>
            )}
          </Fragment>
        );
      })}
    </>
  );
}
