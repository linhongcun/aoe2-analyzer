import { useRef } from 'react';
import { Link } from 'react-router-dom';
import type { HighCounterCatalog, HighCounterEntry } from '../../../domain/dashboardCombatCounters';
import { Icon } from '../../../shared/ui/Icon';
import { UnitIcon } from '../../../shared/ui/art';
import { DashboardCivName } from '../components/DashboardPrimitives';
import { DashboardRankBar } from '../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus } from '../components/useDashboardFocus';

function ratioText(value: number): string {
  return `${value.toFixed(2).replace(/(\.\d)0$/, '$1')}×`;
}

function CounterLinks({ entry }: { entry: HighCounterEntry }) {
  return (
    <span className="combat-table-actions">
      <Link className="combat-action compact primary" to={entry.duelHref}>
        PK
      </Link>
      <Link className="combat-action compact" to={entry.unitHref}>
        单位详情
      </Link>
    </span>
  );
}

function CounterTableRows({ entries }: { entries: readonly HighCounterEntry[] }) {
  return (
    <>
      {entries.map((entry) => (
        <tr key={entry.key} data-dash-row data-dash-return-scope={`counter:${entry.key}`}>
          <td>
            <span className="combat-unit-cell ds-row">
              <UnitIcon u={entry.unit} />
              {entry.unit.zh}
            </span>
            {entry.lineMemberCount > 1 && (
              <span className="combat-muted block">
                同线 <span className="num nw">{entry.lineMemberCount} 形态</span>
              </span>
            )}
          </td>
          <td>{entry.category}</td>
          <td className="num nw">
            +{entry.bonus} / {entry.baseAtk}
          </td>
          <td className="num nw">{ratioText(entry.ratio)}</td>
          <td>
            <span className="combat-unit-cell ds-row">
              <UnitIcon u={entry.targetUnit} />
              {entry.targetUnit.zh}
            </span>
            <span className="combat-muted block">
              <DashboardCivName en={entry.targetCiv} icon={false} />
            </span>
          </td>
          <td>
            <CounterLinks entry={entry} />
          </td>
        </tr>
      ))}
    </>
  );
}

export function HighCounterExplorer({ catalog }: { catalog: HighCounterCatalog }) {
  const [expanded, setExpanded] = useDashboardEntryState('combat.counters.expanded', false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const peakRows = catalog.groups.map((group) => group.peak);
  const rows = expanded ? catalog.groups.flatMap((group) => group.members) : peakRows;
  const mobileRows = expanded ? rows : peakRows.slice(0, 8);
  return (
    <div ref={wrapRef} className="combat-subsection" id="dash-combat-counters" data-dash-rank-scope data-rank-expanded={expanded ? 'true' : undefined}>
      <div className="combat-subhead">
        <div>
          <h3>2A 高倍克制排行</h3>
          <p>
            非建筑、树木、船只与掠食动物类别中，类别加伤达到基础攻击 <span className="num nw">2.0×</span> 及以上的规范化条目；默认合并升级线，展开后逐形态核对。
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary dash-expand-btn"
          aria-expanded={expanded}
          onClick={(event) => {
            expandFocus({ resolveContainer: () => wrapRef.current, expanded, viaKeyboard: event.detail === 0 });
            setExpanded((value) => !value);
          }}
        >
          {expanded ? (
            <>
              收起至默认视图
              <Icon name="chevron-up" />
            </>
          ) : (
            <>
              展开全部 <span className="num nw">{catalog.entryCount} 条</span>
              <Icon name="chevron-down" />
            </>
          )}
        </button>
      </div>
      {expanded && (
        <DashboardRankBar
          title="2A 高倍克制排行"
          count={catalog.entryCount}
          unit="条"
          conditions={['逐形态', '加伤至少为基础攻的 2 倍']}
          onCollapse={() => setExpanded(false)}
        />
      )}
      <div className="combat-table-wrap ds-surface" data-dash-sticky-table>
        <table className="combat-table">
          <caption className="sr-only">高倍类别克制清单</caption>
          <thead>
            <tr>
              <th>攻击单位</th>
              <th>克制对象</th>
              <th>额外伤 / 基础攻</th>
              <th>额外倍数</th>
              <th>对照目标</th>
              <th>核对</th>
            </tr>
          </thead>
          <tbody>
            <CounterTableRows entries={rows} />
          </tbody>
        </table>
      </div>
      <div className="combat-mobile-list">
        {mobileRows.map((entry) => (
          <article key={entry.key} className="combat-mini-card" data-dash-row data-dash-return-scope={`counter:${entry.key}`}>
            <div className="combat-mini-title">
              <UnitIcon u={entry.unit} />
              <strong>{entry.unit.zh}</strong>
              <span className="num nw">{ratioText(entry.ratio)}</span>
            </div>
            <p>
              克制 {entry.category}：
              <span className="num nw">
                +{entry.bonus} / {entry.baseAtk}
              </span>
              {entry.lineMemberCount > 1 && (
                <span className="combat-muted">
                  {' '}
                  · 同线 <span className="num nw">{entry.lineMemberCount} 形态</span>
                </span>
              )}
            </p>
            <p>
              对照目标：{entry.targetUnit.zh} · <DashboardCivName en={entry.targetCiv} icon={false} />
            </p>
            <CounterLinks entry={entry} />
          </article>
        ))}
      </div>
      <p className="combat-footnote ds-text2-sm">对照目标优先选择对应类别护甲不超过 0 的中性单位；战象对照目标自动避开带额外伤害减免的文明。</p>
    </div>
  );
}
