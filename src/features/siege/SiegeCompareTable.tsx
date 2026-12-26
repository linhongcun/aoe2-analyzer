/** 攻城拆建筑「同组合换建筑」对照区（固定 5 目标、逐行重验防御科技、移除预告、相对用时差与归一化短条）。 */
import { calculateSiege, siegeArmorTechs, SIEGE_COMPARE_IDS, type DecodedSiegeConfig, type SiegeTechContext, type SiegeUnitCounter } from '../../domain/siege';
import type { Building, Tech, Unit } from '../../domain/types';
import { Icon, type IconName } from '../../shared/ui/Icon';
import { formatSiegeRealSeconds, formatSiegeSeconds, siegeBarPercent, siegeTimeDelta } from './siegeDisplay';

const buildingIcon = (id: number): IconName => (id === 82 ? 'castle' : id === 79 ? 'tower-control' : 'building-2');

interface SiegeCompareTableProps {
  unit: Unit;
  counter: SiegeUnitCounter;
  config: DecodedSiegeConfig;
  buildingById: Record<number, Building>;
  techById: Record<number, Tech>;
  catalog: SiegeTechContext;
  currentGameSeconds: number | null;
  hitsLabel?: string;
  integerZeroReal?: boolean;
  onSelectBuilding: (bldg: number) => void;
}

export function SiegeCompareTable({
  unit,
  counter,
  config,
  buildingById,
  techById,
  catalog,
  currentGameSeconds,
  hitsLabel = '轮',
  integerZeroReal = false,
  onSelectBuilding,
}: SiegeCompareTableProps) {
  const rows = SIEGE_COMPARE_IDS.map((id) => {
    const target = buildingById[id]!;
    const allowed = new Set(siegeArmorTechs(target, config.dciv, catalog).map((t) => t.id));
    const rowArmor = config.armor.filter((aid) => allowed.has(aid));
    const removedArmorNames = config.armor.filter((aid) => !allowed.has(aid)).map((aid) => techById[aid]?.zh ?? `科技 ${aid}`);
    const row = calculateSiege(unit, target, config.n, config.civ, rowArmor, config.techs, catalog, config.bage, config.aage, config.dciv);
    return { id, target, row, removedArmorNames };
  });

  const maxSeconds = rows.reduce((max, item) => (item.row.verified && item.row.gameSeconds > max ? item.row.gameSeconds : max), 0);

  return (
    <section className="siege-panel siege-compare ds-panel" data-testid="siege-compare" aria-labelledby="siege-compare-title">
      <div className="siege-compare-head">
        <div>
          <h2 id="siege-compare-title">同组合换建筑</h2>
          <p className="siege-note">
            <span className="num nw">
              {config.n} {counter}
            </span>
            {unit.zh} · 点一项换目标并清理不适用防御科技；切回不自动恢复已移除科技。
          </p>
        </div>
      </div>

      <div className="siege-compare-list" role="list" aria-label={`同组合换建筑：${config.n} ${counter}${unit.zh}`}>
        {rows.map(({ id, target, row, removedArmorNames }) => {
          const isCurrent = config.bldg === id;
          const delta = !isCurrent && row.verified ? siegeTimeDelta(row.gameSeconds, currentGameSeconds) : null;
          const barWidth = row.verified ? siegeBarPercent(row.gameSeconds, maxSeconds) : 0;
          const realText = row.verified ? (integerZeroReal && row.realSeconds === 0 ? '0' : formatSiegeRealSeconds(row.realSeconds)) : null;

          return (
            <div key={id} role="listitem" className="siege-compare-item">
              <button
                type="button"
                className={isCurrent ? 'siege-compare-row is-current' : 'siege-compare-row'}
                aria-current={isCurrent ? 'true' : undefined}
                data-testid={`siege-compare-row-${id}`}
                onClick={() => onSelectBuilding(id)}
              >
                <span className="siege-compare-row-top">
                  <span className="siege-compare-name">
                    <Icon name={buildingIcon(id)} />
                    <span className="nw">{target.zh}</span>
                    {isCurrent && <span className="siege-badge-current nw">当前目标</span>}
                  </span>
                  {row.verified ? (
                    <span className="siege-compare-time">
                      <strong className="num nw">{formatSiegeSeconds(row.gameSeconds)} 游戏秒</strong>
                      <span className="siege-compare-sub num nw">
                        {row.hits} {hitsLabel} · 现实 {realText} 秒
                      </span>
                    </span>
                  ) : (
                    <span className="siege-compare-unavail">
                      {row.code === 'unbuildable' ? '该文明不可建造' : row.code === 'unbreakable' ? '持续打不掉' : '规则未核实'}
                    </span>
                  )}
                </span>

                {row.verified && (
                  <span className="siege-compare-row-meta">
                    <span className="siege-bar-track" aria-hidden="true">
                      {barWidth > 0 && <span className={isCurrent ? 'siege-bar-fill is-current' : 'siege-bar-fill'} style={{ width: `${barWidth}%` }} />}
                    </span>
                    <span className="siege-compare-tags">
                      {delta && (
                        <span className={`siege-delta is-${delta.kind} num nw`} data-testid={`siege-compare-delta-${id}`}>
                          {delta.text}
                        </span>
                      )}
                      {removedArmorNames.length > 0 && (
                        <span className="siege-remove-hint" data-testid={`siege-compare-remove-${id}`}>
                          切换会移除{removedArmorNames.join('、')}
                        </span>
                      )}
                    </span>
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
