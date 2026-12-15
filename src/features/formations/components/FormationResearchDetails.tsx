import { Link } from 'react-router-dom';
import type { FormationBatchEvaluation, FormationEntityLink, FormationRouteView } from '../../../domain/civFormations';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import { Icon } from '../../../shared/ui/Icon';
import type { RememberEntityFn } from './FormationTakeawayCard';

const COST_ZH: Record<string, string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };

function formationCostText(cost: Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>>): string {
  const entries = Object.entries(cost).filter(([, value]) => (value ?? 0) > 0);
  if (!entries.length) return '无需另付';
  return entries.map(([key, value]) => `${(value ?? 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} ${COST_ZH[key] ?? key}`).join(' ');
}

function entityForPrereq(prereq: { readonly id: number; readonly techId: number; readonly label: string; readonly href: string }): FormationEntityLink {
  const unitMatch = prereq.href.match(/^\/unit\/(\d+)/);
  const techMatch = prereq.href.match(/^\/tech\/(\d+)/);
  if (unitMatch) return { id: Number(unitMatch[1]), kind: 'unit', zh: prereq.label, href: prereq.href };
  if (techMatch) return { id: Number(techMatch[1]), kind: 'tech', zh: prereq.label, href: prereq.href };
  return { id: prereq.techId, kind: 'tech', zh: prereq.label, href: prereq.href };
}

function CostTextParts({ text }: { readonly text: string }) {
  const parts = text.match(/[\d,]+(?:\.\d+)?\s*(?:食物|木材|黄金|石料)/g);
  if (!parts || parts.length === 0) return <span className="num nw">{text}</span>;
  return (
    <>
      {parts.map((part, index) => (
        <span key={part}>
          <span className="num nw">{part}</span>
          {index < parts.length - 1 ? ' ' : ''}
        </span>
      ))}
    </>
  );
}

interface FormationResearchDetailsProps {
  readonly view: FormationRouteView;
  readonly evaluation: FormationBatchEvaluation;
  readonly civ: string;
  readonly costNotesOpen: boolean;
  readonly onCostNotesOpenChange: (open: boolean) => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationResearchDetails({ view, evaluation, civ, costNotesOpen, onCostNotesOpenChange, onEntityClick }: FormationResearchDetailsProps) {
  const { route, readiness, guidance } = view;
  const toggleId = `formation-${route.id}-cost-notes-toggle`;
  const bodyId = `formation-${route.id}-cost-notes`;
  const missingUnlockByUnit = new Map<number, string[]>();
  if (evaluation.pricingStatus === 'unlock-required') {
    for (const unlock of evaluation.missingUnlocks) {
      for (const unitId of unlock.affectedUnitIds) {
        const list = missingUnlockByUnit.get(unitId) ?? [];
        list.push(unlock.zh);
        missingUnlockByUnit.set(unitId, list);
      }
    }
  }

  return (
    <section className="fm-batch-card fm-research-details" data-testid="formation-readiness" aria-label="研究、升级与依据">
      <button
        type="button"
        id={toggleId}
        className="fm-research-toggle"
        data-testid="fm-cost-notes-toggle"
        aria-expanded={costNotesOpen}
        aria-controls={bodyId}
        onClick={() => onCostNotesOpenChange(!costNotesOpen)}
      >
        <span>
          <b>研究、升级与依据</b>
        </span>
        <Icon name="chevron-down" />
      </button>

      <div id={bodyId} className="fm-cost-notes-body" hidden={!costNotesOpen} data-testid="fm-cost-notes-body">
        {readiness.unavailableReason ? (
          <p className="formation-unavailable-note" role="alert">
            {readiness.unavailableReason}
          </p>
        ) : (
          <>
            <div className="fm-research-block" data-testid="formation-training-queues">
              <h5>训练点</h5>
              <ul className="formation-queue-list">
                {readiness.queues.map((queue) => {
                  const unitDomId = formationEntityDomId(route.id, queue.unit, 'queue');
                  const buildingDomId = formationEntityDomId(route.id, queue.building, 'queue');
                  const missingUnlocks = missingUnlockByUnit.get(queue.unitId) ?? [];
                  return (
                    <li className="formation-queue-item" key={`${queue.unitId}-${queue.buildingId}`}>
                      <Link
                        id={unitDomId}
                        className="fm-unit-link"
                        to={queue.unit.href}
                        onClick={(event) => onEntityClick(event, civ, route.id, queue.unit, queue.unit.href, unitDomId)}
                      >
                        {queue.unitZh}
                        {queue.trainCount > 1 && <span className="num nw">（每批 {queue.trainCount} 名）</span>}
                      </Link>
                      <span className="formation-queue-arrow">
                        <Icon name="arrow-right" />
                      </span>
                      <Link
                        id={buildingDomId}
                        className="fm-unit-link"
                        to={queue.building.href}
                        onClick={(event) => onEntityClick(event, civ, route.id, queue.building, queue.building.href, buildingDomId)}
                      >
                        {queue.buildingZh}
                      </Link>
                      {missingUnlocks.map((zh) => (
                        <span key={zh} className="fm-queue-unlock-tag" data-testid={`fm-queue-unlock-${queue.unitId}`}>
                          需先研究{zh}
                        </span>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="fm-research-block">
              <h5>升级与研究</h5>
              <p className="formation-prereq-line" data-testid="formation-prerequisites">
                {readiness.prerequisites.length ? '需先完成：' : '无需额外升级前置。'}
                {readiness.prerequisites.map((prereq, index) => {
                  const entity = entityForPrereq(prereq);
                  const domId = formationEntityDomId(route.id, entity, 'prereq');
                  return (
                    <span key={prereq.key}>
                      <Link
                        id={domId}
                        className="fm-unit-link"
                        to={prereq.href}
                        onClick={(event) => onEntityClick(event, civ, route.id, entity, prereq.href, domId)}
                      >
                        {prereq.label}
                      </Link>
                      {prereq.free && <em>（免费）</em>}
                      {index < readiness.prerequisites.length - 1 ? '、' : '。'}
                    </span>
                  );
                })}
              </p>
              {view.presetUniqueTechs.length > 0 && (
                <p className="formation-unique-tech-note" data-testid="formation-unique-techs">
                  阵容默认计入特色科技：
                  {view.presetUniqueTechs.map((tech) => (
                    <Link
                      key={tech.techId}
                      className="fm-unit-link"
                      to={tech.href}
                      onClick={(event) =>
                        onEntityClick(
                          event,
                          civ,
                          route.id,
                          { id: tech.techId, kind: 'tech', zh: tech.label, href: tech.href },
                          tech.href,
                          `fm-unique-tech-${tech.techId}`,
                        )
                      }
                    >
                      {tech.label}
                    </Link>
                  ))}
                  。
                </p>
              )}
            </div>

            {(readiness.trainBatchCost || readiness.upgradeFromZeroCost || readiness.sustainPerMinute) && (
              <div className="fm-cost-notes-grid" data-testid="formation-cost-notes">
                {readiness.trainBatchCost && (
                  <div className="fm-cost-note-row">
                    <b>各训一批</b>
                    <span data-testid="formation-train-cost">
                      <CostTextParts text={formationCostText(readiness.trainBatchCost)} />
                    </span>
                  </div>
                )}
                {readiness.upgradeFromZeroCost && (
                  <div className="fm-cost-note-row">
                    <b>另付研究</b>
                    <span data-testid="formation-upgrade-cost">
                      <CostTextParts text={formationCostText(readiness.upgradeFromZeroCost)} />
                    </span>
                  </div>
                )}
                <div className="fm-cost-note-row">
                  <b>满产每分钟</b>
                  <span data-testid="formation-sustain-cost">
                    <CostTextParts text={formationCostText(readiness.sustainPerMinute)} />
                  </span>
                </div>
              </div>
            )}

            {readiness.continuation && (
              <p className="formation-continuation-note" data-testid="formation-upgrade-continuation">
                沿用 {readiness.continuation.priorLabels.join('、')} 后，这条路线还需约{' '}
                <span>
                  <CostTextParts text={formationCostText(readiness.continuation.remainingCost)} />
                </span>
                。
              </p>
            )}

            <div className="fm-research-links">
              <Link
                id={`formation-${route.id}-techtree`}
                className="fm-btn fm-btn-sm"
                to={`/civ/${encodeURIComponent(civ)}#techtree`}
                onClick={(event) =>
                  onEntityClick(
                    event,
                    civ,
                    route.id,
                    { id: 0, kind: 'tech', zh: '科技树', href: `/civ/${encodeURIComponent(civ)}#techtree` },
                    `/civ/${encodeURIComponent(civ)}#techtree`,
                    `formation-${route.id}-techtree`,
                  )
                }
              >
                科技树核对
              </Link>
              <Link className="fm-btn fm-btn-sm" to={guidance.strategyHref}>
                看完整{guidance.playbookLabel ?? '打法'}
              </Link>
              <a className="fm-btn fm-btn-sm" href={guidance.reviewHref} target="_blank" rel="noreferrer">
                数据或建议有误
              </a>
            </div>

            <p className="formation-basis-note" data-testid="formation-basis-note">
              以上按{route.age === 2 ? '封建时代' : route.age === 3 ? '城堡时代' : '帝王时代'}
              实战常用配比估算；只计入本路线直接研究，不含经济与住房。文明加成可能改变价格或训练时间。
            </p>
            <p className="formation-model-note" data-testid="formation-model-note">
              克制关系与实算按当前内置战斗模型估算；地形、操作和资源约束不在模型内。
            </p>
          </>
        )}
      </div>
    </section>
  );
}
