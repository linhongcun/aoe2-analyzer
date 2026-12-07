/** issue 1629 / 1873：攻城拆建筑「同组合对照」表（透传 aage/dciv，逐行过滤守方防御科技，支持不可建造/打不掉/未核实）。 */
import { calculateSiege, siegeArmorTechs, SIEGE_COMPARE_IDS, type DecodedSiegeConfig, type SiegeTechContext } from '../../domain/siege';
import type { Building, Unit } from '../../domain/types';
import { Icon, type IconName } from '../../shared/ui/Icon';
import { formatSiegeRealSeconds, formatSiegeSeconds } from './siegeDisplay';

const buildingIcon = (id: number): IconName => (id === 82 ? 'castle' : id === 79 ? 'tower-control' : 'building-2');

function splitCompareTokens(segment: string): string[] {
  if (segment.length <= 14 || !segment.includes('、')) return [segment];
  const parts = segment.split('、');
  return parts.map((part, index) => (index < parts.length - 1 ? `${part}、` : part));
}

interface SiegeCompareTableProps {
  unit: Unit;
  counter: '头' | '台';
  config: DecodedSiegeConfig;
  buildingById: Record<number, Building>;
  catalog: SiegeTechContext;
  compareSegments: readonly string[];
  hitsLabel?: string;
  integerZeroReal?: boolean;
  onSelectBuilding: (bldg: number) => void;
}

export function SiegeCompareTable({
  unit,
  counter,
  config,
  buildingById,
  catalog,
  compareSegments,
  hitsLabel = '击数',
  integerZeroReal = false,
  onSelectBuilding,
}: SiegeCompareTableProps) {
  return (
    <section className="siege-panel siege-compare ds-panel" data-testid="siege-compare">
      <div className="sim-table-scroll" tabIndex={0} role="region" aria-label={`同组合对照表：${config.n} ${counter}${unit.zh}`}>
        <table aria-label={`同组合对照：${config.n} ${counter}${unit.zh}`}>
          <caption>
            <span className="siege-compare-title">
              同组合对照 ·{' '}
              <span className="num nw">
                {config.n} {counter}
              </span>
              {unit.zh}
            </span>
            <span className="siege-compare-cond ds-field-label" data-testid="siege-compare-conditions">
              {compareSegments.flatMap((segment, segIdx) =>
                splitCompareTokens(segment).map((token, tokIdx) => (
                  <span key={`${segIdx}-${tokIdx}`} className="nw">
                    {token}
                  </span>
                )),
              )}
            </span>
          </caption>
          <thead>
            <tr>
              <th scope="col">建筑</th>
              <th scope="col">{hitsLabel}</th>
              <th scope="col">游戏秒</th>
              <th scope="col">现实秒</th>
            </tr>
          </thead>
          <tbody>
            {SIEGE_COMPARE_IDS.map((id) => {
              const target = buildingById[id]!;
              const allowed = new Set(siegeArmorTechs(target, config.dciv, catalog).map((t) => t.id));
              const rowArmor = config.armor.filter((aid) => allowed.has(aid));
              const row = calculateSiege(unit, target, config.n, config.civ, rowArmor, config.techs, catalog, config.bage, config.aage, config.dciv);
              return (
                <tr key={id} aria-current={config.bldg === id ? 'true' : undefined}>
                  <th scope="row">
                    <button type="button" onClick={() => onSelectBuilding(id)}>
                      <Icon name={buildingIcon(id)} />
                      <span className="nw">{target.zh}</span>
                    </button>
                  </th>
                  {row.verified ? (
                    <>
                      <td className="num">{row.hits}</td>
                      <td className="num">{formatSiegeSeconds(row.gameSeconds)}</td>
                      <td className="num">{integerZeroReal && row.realSeconds === 0 ? '0' : formatSiegeRealSeconds(row.realSeconds)}</td>
                    </>
                  ) : (
                    <td colSpan={3} className="siege-note">
                      {row.code === 'unbuildable' ? '该守方不可建造' : row.code === 'unbreakable' ? '持续打不掉' : '暂不计算 · 数据未核实'}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="siege-note">点一行设为目标建筑；当前目标高亮。</p>
    </section>
  );
}
