/** 单位 PK 顶部上下文导航与深链状态提示（Issue 1456 从 Duel 抽离，为 Duel.tsx 预留充裕行数余量）。 */
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { DUEL_UNIT_REPLACED_NOTE } from '../../../domain/duelBudget';
import type { DuelNumericAdjustment } from '../../../domain/duelParams';
import { buildsPath } from '../../../domain/matchupRoute';
import { Icon } from '../../../shared/ui/Icon';
import type { DuelMatchupContext } from '../logic/duelContext';
import { DuelParamAdjustedNotice } from './DuelNumericFeedback';

export function DuelContextBar({ matchupContext }: { matchupContext: DuelMatchupContext | null }) {
  if (!matchupContext) return null;
  return (
    <nav className="ctx-bar" aria-label="对阵相关入口">
      <Link className={matchupContext.practiceReturnLabel ? 'community-tool-entry duel-practice-return' : 'community-tool-entry'} to={matchupContext.returnTo}>
        <Icon name="arrow-left" />
        <span>
          回对局助手
          {matchupContext.practiceReturnLabel && <span className="duel-practice-return-detail">{matchupContext.practiceReturnLabel}</span>}
        </span>
      </Link>
      {matchupContext.civs.map((civ) => (
        <Link key={`civ-${civ}`} className="community-tool-entry" to={`/civ/${civ}`}>
          {civByEn(civ)?.zh}
        </Link>
      ))}
      {matchupContext.civs.map((civ) => (
        <Link key={`builds-${civ}`} className="community-tool-entry" to={buildsPath(civ, 'duel')}>
          <Icon name="list-ordered" />
          {civByEn(civ)?.zh} 开局
        </Link>
      ))}
    </nav>
  );
}

export function DuelLinkNotices({
  invalidLink,
  unitReplaced,
  adjusted,
}: {
  invalidLink: boolean;
  unitReplaced: boolean;
  adjusted: readonly DuelNumericAdjustment[];
}) {
  return (
    <>
      {invalidLink && (
        <p className="note" role="status">
          链接中的单位或科技无效，已回退为默认对决；地址栏已写成实际使用的参数。
        </p>
      )}
      {unitReplaced && (
        <p className="note" role="status" data-t="duel-unit-replaced">
          {DUEL_UNIT_REPLACED_NOTE}
        </p>
      )}
      <DuelParamAdjustedNotice items={adjusted} />
    </>
  );
}
