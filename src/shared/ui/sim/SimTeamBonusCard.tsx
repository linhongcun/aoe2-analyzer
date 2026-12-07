/** 通用科技模拟器左侧「本方常驻团队加成」单层只读卡（issue 1481 / issue 1773） */
import { Icon } from '../Icon';
import { NumWrappedText } from '../widgets';
import './sim-team.css';

export interface SimTeamBonusItem {
  civ?: string;
  label: string;
  ok: boolean;
}

export function ownSimTeamBonuses(civ: string, teamBonuses: readonly SimTeamBonusItem[]): { item: SimTeamBonusItem; index: number }[] {
  const own: { item: SimTeamBonusItem; index: number }[] = [];
  teamBonuses.forEach((item, index) => {
    if (item.ok && item.civ !== undefined && item.civ === civ) own.push({ item, index });
  });
  return own;
}

export function SimTeamBonusCard({ civ, teamBonuses, headingLevel }: { civ: string; teamBonuses: readonly SimTeamBonusItem[]; headingLevel?: 2 | 3 }) {
  const Subheading = headingLevel === 2 ? 'h3' : 'h4';
  const own = ownSimTeamBonuses(civ, teamBonuses);
  if (own.length === 0) return null;
  const headingClass = headingLevel === undefined ? 'sim-team-heading' : 'sim-group-title sim-team-heading';
  return (
    <div className="simg sim-team-group" data-t="sim-team-group">
      <div className="sim-team-sub" data-t="sim-team-own">
        <div className="sim-team-subhead">
          <Subheading className={headingClass}>本方常驻团队加成</Subheading>
          <span className="sim-team-auto-badge nw">已自动计入</span>
        </div>
        {own.map(({ item, index }) => (
          <div className="sim-team-own-item ds-stack-md" key={index}>
            <div className="sim-team-own-main ds-row-sm">
              <Icon name="check" className="ic sim-team-own-ic" />
              <span>
                <NumWrappedText text={item.label} />
              </span>
            </div>
            <p className="sim-team-own-meta ds-muted-xs">1v1 本方常驻生效，已自动计入。</p>
          </div>
        ))}
      </div>
    </div>
  );
}
