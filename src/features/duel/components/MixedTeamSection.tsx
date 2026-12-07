/** 混编 PK 本方常驻团队加成只读卡与折叠外摘要条（issue 1481 / issue 1773） */
import { TEAM_BONUSES } from '../../../domain/effects';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import '../../../shared/ui/sim/sim-team.css';
import type { MixedRowView } from '../logic/mixedDuel';

export interface MixedOwnTeamEntry {
  index: number;
  label: string;
  rows: number[];
}

export function computeMixedOwnTeam(civ: string, rows: readonly MixedRowView[]): MixedOwnTeamEntry[] {
  const validRows = (applies: (u: Unit) => boolean) => rows.map((r, i) => (r.unit && applies(r.unit) ? i + 1 : null)).filter((n): n is number => n !== null);
  const own: MixedOwnTeamEntry[] = [];
  TEAM_BONUSES.forEach(([teamCiv, label, applies], index) => {
    if (teamCiv !== civ) return;
    const matched = validRows(applies);
    if (matched.length > 0) own.push({ index, label, rows: matched });
  });
  return own;
}

export function formatMixedRowTeamEffects(civ: string, u: Unit): string {
  return (
    TEAM_BONUSES.filter(([teamCiv, , applies]) => teamCiv === civ && applies(u))
      .map(([, label]) => `${label}（本方常驻，已自动计入）`)
      .join('；') || '无'
  );
}

export function MixedOwnTeamSummary({ side, own }: { side: 'a' | 'b'; own: readonly MixedOwnTeamEntry[] }) {
  if (!own.length) return null;
  return (
    <div className="mix-own-team-summary" data-t={`mix-${side}-own-team`}>
      <Icon name="check" className="ic sim-team-own-ic" />
      <div className="mix-own-team-summary-body">
        {own.map((item) => (
          <p key={item.index}>
            本方常驻团队加成（已自动计入）：
            <NumWrappedText text={item.label} /> · 适用<span className="num nw">第 {item.rows.join('、')} 行</span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function MixedTeamChecklist({ prefix, label, own }: { prefix: string; label: string; own: readonly MixedOwnTeamEntry[] }) {
  if (own.length === 0) return null;
  return (
    <div id={`${prefix}-team`} className="mix-checklist" aria-label={`${label}本方常驻团队加成`}>
      <div className="sim-team-sub" data-t={`${prefix}-team-own`}>
        <div className="sim-team-subhead">
          <h3 className="sim-team-heading">本方常驻团队加成</h3>
          <span className="sim-team-auto-badge nw">已自动计入</span>
        </div>
        {own.map((item) => (
          <div className="sim-team-own-item ds-stack-md" key={item.index}>
            <div className="sim-team-own-main ds-row-sm">
              <Icon name="check" className="ic sim-team-own-ic" />
              <span>
                <NumWrappedText text={item.label} />
              </span>
            </div>
            <p className="sim-team-own-meta ds-muted-xs">
              适用<span className="num nw">第 {item.rows.join('、')} 行</span> · 1v1 本方常驻生效，已自动计入。
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
