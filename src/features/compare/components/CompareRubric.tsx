/**
 * Issue 1563: Collapsible 4-card rubric panel for #/compare objective evaluation.
 */
import type { CivEvaluationRubric } from '../../../domain/civEvaluationTypes';
import { RegexNumText } from '../../../shared/ui/EvidenceDisclosure';

const RUBRIC_PROJECTILES_RE = /(每轮\s*×\d+)/g;

export function CompareRubric({ rubric, civCount = 56 }: { rubric: CivEvaluationRubric; civCount?: number }) {
  return (
    <div id="compare-basis-full" className="compare-rubric" data-testid="compare-rating-full">
      <div className="compare-rubric-head ds-row-wrap-between">
        <h3>完整计算口径</h3>
        <span className="compare-rubric-meta ds-muted-xs">
          数据基线：DE <span className="num nw">{rubric.version}</span>（
          <time dateTime={rubric.date} className="num nw">
            {rubric.date}
          </time>
          ）· 全站 <span className="num nw">{civCount}</span> 国同源标定
        </span>
      </div>
      <div className="compare-rubric-grid ds-grid-2">
        {rubric.cards.map((card) => (
          <article className="compare-rubric-card ds-subcard" key={card.title}>
            <h4>{card.title}</h4>
            <p>
              <RegexNumText text={card.body} pattern={RUBRIC_PROJECTILES_RE} />
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
