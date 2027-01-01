/** 通用「数据来源与估算方法」+「相关工具」闭环卡片（issue 2644）。 */
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import type { StrategyToolKind, StrategyToolLinkItem } from '../strategyWorkbenchContract';

const TOOL_ICON: Readonly<Record<StrategyToolKind, IconName>> = {
  maps: 'map',
  sandbox: 'compass',
  duel: 'swords',
  formations: 'users',
  construction: 'castle',
  siege: 'hammer',
  production: 'factory',
  strategy: 'flag',
};

export interface StrategyEvidenceFooterProps {
  readonly sourceSummaryLine?: string;
  readonly methodologyNotes: readonly string[];
  readonly boundaries: readonly string[];
  readonly toolLinks: readonly StrategyToolLinkItem[];
}

export function StrategyEvidenceFooter({ sourceSummaryLine, methodologyNotes, boundaries, toolLinks }: StrategyEvidenceFooterProps) {
  return (
    <div className="st-footer-grid">
      <section className="st-card st-method-card" aria-labelledby="st-method-heading">
        <h2 id="st-method-heading">数据来源与估算方法</h2>
        <p className="st-muted-xs">{sourceSummaryLine ?? '数值源自固定游戏数据 DE Update 188329 与对应地图物理切片。'}</p>
        <ul className="st-bullet-list">
          {methodologyNotes.map((note, i) => (
            <li key={`m-${i}`}>{note}</li>
          ))}
          {boundaries.map((b, i) => (
            <li key={`b-${i}`}>{b}</li>
          ))}
        </ul>
      </section>

      <section className="st-card st-tools-card" aria-labelledby="st-tools-heading">
        <h2 id="st-tools-heading">相关工具</h2>
        <div className="st-tool-links">
          {toolLinks.map((item) =>
            item.href ? (
              <Link key={item.key} data-tool-key={item.key} className="st-tool-link" to={item.href}>
                <span className="st-tool-link-head">
                  <Icon name={TOOL_ICON[item.tool]} className="ic" />
                  <strong>{item.label}</strong>
                  <Icon name="arrow-right" className="ic st-tool-arrow" />
                </span>
                {(item.noteContent || item.note) && <span className="st-tool-note">{item.noteContent ?? item.note}</span>}
              </Link>
            ) : (
              <div key={item.key} data-tool-key={item.key} className="st-tool-link is-disabled" aria-disabled="true">
                <span className="st-tool-link-head">
                  <Icon name={TOOL_ICON[item.tool]} className="ic" />
                  <strong>{item.label}</strong>
                </span>
                <span className="st-tool-note">{item.disabledReason ?? item.note ?? '当前组合无法完整带入该工具。'}</span>
              </div>
            ),
          )}
        </div>
      </section>
    </div>
  );
}
