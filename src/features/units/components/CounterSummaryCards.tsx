import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { PositiveBonusIconSpec, PositiveBonusSummary, ReverseThreatSummary } from '../../../domain/unitCounterSummary';
import { BuildingIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtBonusNum } from '../../../shared/utils/simFormat';
import './unit-counters-rank.css';

function PositiveBonusIcon({ spec, core }: { spec: PositiveBonusIconSpec | null; core: Core }) {
  let content = <Icon name="shield" />;
  if (spec?.kind === 'unit') {
    const unit = core.unitById[spec.unitId];
    if (unit) content = <UnitIcon u={unit} />;
  } else if (spec?.kind === 'building') {
    const building = core.buildingById[spec.buildingId];
    if (building) content = <BuildingIcon b={building} />;
  } else if (spec?.kind === 'lucide') {
    content = <Icon name={spec.icon} />;
  }
  return (
    <span className="ud-counter-icon ds-surface ds-center" aria-hidden="true">
      {content}
    </span>
  );
}

export function CounterSummaryCards({
  targetId,
  positive,
  threats,
  core,
  detailsOpen,
  onJumpToBonusBasis,
  onJumpToKnightCase,
}: {
  targetId: number;
  positive: PositiveBonusSummary;
  threats: ReverseThreatSummary;
  core: Core;
  detailsOpen: boolean;
  onJumpToBonusBasis: () => void;
  onJumpToKnightCase: () => void;
}) {
  return (
    <div className="ud-counter-summary ds-grid-2" data-t="counter-summary-cards">
      <section className="ud-counter-card is-positive ds-surface" aria-labelledby="ud-counter-positive-title" data-t="counter-positive-card">
        <div className="ud-counter-card-heading ds-wrap">
          <h3 id="ud-counter-positive-title">
            <Icon name="check" /> 适于压制
          </h3>
          <span>正向类别加成</span>
        </div>
        {targetId === 331 && (
          <p className="ud-counter-special ds-muted-sm" role="note">
            按已核同的展开攻击字段列出。
          </p>
        )}
        {positive.items.length > 0 ? (
          <ul className="ud-counter-positive-list ds-list-reset">
            {positive.items.map((item) => (
              <li key={item.category} className="ud-counter-positive-item" data-t="counter-positive-item">
                <PositiveBonusIcon spec={item.icon} core={core} />
                <span className="ud-counter-item-copy">
                  <strong>
                    {item.category}
                    {item.akaNote && <span className="ud-counter-aka ds-pill">{item.akaNote}</span>}
                  </strong>
                  <small>{item.reason}</small>
                </span>
                <span className="ud-counter-positive-value">
                  <strong className="num nw">+{fmtBonusNum(item.amount)}</strong>
                  <small>基础加成</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="ud-counter-empty ds-subcard" data-t="counter-positive-empty">
            <p>
              <strong>基础目录无额外类别攻击加成</strong>
            </p>
            <p>克制表现取决于基础攻防、射程或特殊机制，目录不编造压制对象。</p>
          </div>
        )}
        {positive.remainingCount > 0 && (
          <button type="button" className="ud-counter-inline-action ds-row-between" data-t="counter-positive-more" onClick={onJumpToBonusBasis}>
            <span>
              另有 <span className="num nw">{positive.remainingCount} 项</span>加成，见下方完整依据
            </span>
            <Icon name="chevron-down" />
          </button>
        )}
        {positive.items.length === 0 && positive.hasNegative && (
          <button type="button" className="ud-counter-inline-action ds-row-between" data-t="counter-negative-jump" onClick={onJumpToBonusBasis}>
            <span>{detailsOpen ? '含负向类别修正，见下方攻击加成表' : '含负向类别修正，展开完整依据查看'}</span>
            <Icon name={detailsOpen ? 'chevron-down' : 'chevron-right'} />
          </button>
        )}
      </section>

      <section className="ud-counter-card is-threat ds-surface" aria-labelledby="ud-counter-threat-title" data-t="counter-threat-card">
        <div className="ud-counter-card-heading ds-wrap">
          <h3 id="ud-counter-threat-title">
            <Icon name="circle-alert" /> 需要警惕
          </h3>
          <span>反向类别贡献</span>
        </div>
        {targetId === 331 && (
          <p className="ud-counter-special ds-muted-sm" role="note">
            仅针对目录打包护甲，不代表展开态。
          </p>
        )}
        {threats.items.length > 0 ? (
          <ul className="ud-counter-threat-list ds-list-reset">
            {threats.items.map((item) => {
              const uniqueCiv = item.uniqueCivEn ? (civByEn(item.uniqueCivEn)?.zh ?? item.uniqueCivEn) : null;
              return (
                <li key={`${item.rootId}:${item.unit.id}`} className="ud-counter-threat-item">
                  <Link className="ud-counter-threat-link" data-t="counter-threat-link" to={`/unit/${item.unit.id}`}>
                    <span className="ud-counter-icon ds-surface ds-center" aria-hidden="true">
                      <UnitIcon u={item.unit} />
                    </span>
                    <span className="ud-counter-item-copy">
                      <strong>
                        {item.label}
                        {uniqueCiv && <span className="ud-counter-unique ds-pill">{uniqueCiv}独有</span>}
                      </strong>
                      <small>
                        对{item.category}类的基础类别贡献 <span className="num nw">+{fmtBonusNum(item.damage)}</span>
                      </small>
                    </span>
                    <Icon name="chevron-right" className="ic ud-counter-chevron" />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="ud-counter-empty ds-subcard" data-t="counter-threat-empty">
            <p>
              <strong>基础目录未找到正贡献类别匹配</strong>
            </p>
            <p>目录不计普通近战与穿刺伤害；无匹配不代表没有实战克制。</p>
          </div>
        )}
        {targetId === 38 && !detailsOpen && (
          <div className="ud-counter-case-note ds-row-wrap-between ds-text2-sm" data-t="counter-knight-case-note">
            <span>另有「僧侣招降」非类别应对案例</span>
            <button type="button" className="ud-btn" data-t="counter-knight-case-jump" onClick={onJumpToKnightCase}>
              查看教学案例
            </button>
          </div>
        )}
        {threats.items.length > 0 && (
          <p className="ud-counter-threat-boundary ds-muted-sm">
            仅列基础目录类别加成；未评估高近/远甲、射程、范围伤害（如投石车）、机动压制与招降等实战因素，不代表胜负。
          </p>
        )}
      </section>
    </div>
  );
}
