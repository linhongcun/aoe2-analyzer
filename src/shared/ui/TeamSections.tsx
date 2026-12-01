import { Link, useLocation } from 'react-router-dom';
import { civByEn } from '../../data';
import type { TeamSectionDestinations } from '../../domain/teamTransfer';
import { Icon } from './Icon';
import './productionTransfer.css';

const SECTIONS = [
  ['fit', '/team-fit', '文明搭配'],
  ['bonuses', '/team-fit?view=bonuses', '团队加成'],
  ['plan', '/team-fit?view=plan', '团战分工'],
] as const;
const STEPS = [
  ['fit', '选队友'],
  ['bonuses', '查加成'],
  ['plan', '定分工'],
] as const;

/** 团队三套能力的分区。顶部链接与结果入口共用同一批目的地，当前历史项状态逐字透传。 */
export function TeamSections({
  destinations,
  roster = [],
  rosterNote = roster.length ? 'normal' : 'empty',
  step,
}: {
  destinations?: TeamSectionDestinations;
  roster?: string[];
  rosterNote?: 'empty' | 'default-placeholder' | 'normal';
  step?: 'fit' | 'bonuses' | 'plan';
}) {
  const { pathname, search, state } = useLocation();
  const active = step ?? (new URLSearchParams(search).get('view') === 'plan' ? 'plan' : new URLSearchParams(search).get('view') === 'bonuses' ? 'bonuses' : 'fit');
  return (
    <div className="team-sections-shell">
      <p className="team-workflow" aria-label="团队工作流">
        {STEPS.map(([key, label], index) => (
          <span key={key} className={key === active ? 'team-workflow-step is-current' : 'team-workflow-step'}>
            {index > 0 && <Icon name="chevron-right" aria-hidden />}
            {label}
          </span>
        ))}
      </p>
      <nav className="bar team-sections" aria-label="团队能力" data-testid="team-sections">
        {SECTIONS.map(([key, path, label]) => {
          const current = key === active;
          const destination = destinations?.[key];
          return (
            <Link
              key={path}
              className="community-tool-entry"
              to={current ? { pathname, search } : (destination?.to ?? path)}
              state={current ? state : destination?.state}
              replace={current}
              aria-current={current ? 'page' : undefined}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      <p className="team-current-roster" data-testid="team-current-roster">
        {rosterNote === 'empty' ? (
          '尚未选择文明。'
        ) : rosterNote === 'default-placeholder' ? (
          '当前显示默认法兰克，尚未选定阵容。'
        ) : (
          <>
            当前阵容：
            {roster.map((civ, index) => (
              <span key={`${civ}-${index}`}>
                {index > 0 && ' · '}
                <span className="nw">
                  P{index + 1} {civByEn(civ)?.zh ?? civ}
                </span>
              </span>
            ))}
          </>
        )}
      </p>
    </div>
  );
}
