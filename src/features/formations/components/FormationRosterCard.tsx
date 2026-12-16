import { Link } from 'react-router-dom';
import type {
  DirectedFormationProjection,
  FormationBatchEvaluation,
  FormationCatalog,
  FormationEntityLink,
  FormationRouteView,
} from '../../../domain/civFormations';
import { formatShareTenths } from '../../../domain/formationBatchAlloc';
import type { Cost } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { formationEntityDomId } from '../logic/useFormationsReturn';
import type { RememberEntityFn } from './FormationTakeawayCard';

const RESOURCES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const RES_SHORT: Record<(typeof RESOURCES)[number], string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };

function fmtNum(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}

function UnitPriceText({ cost, trainCount }: { readonly cost: Cost | null; readonly trainCount: number }) {
  if (!cost) return <span className="fm-roster-unit-price">单价待核</span>;
  const parts = RESOURCES.filter((key) => (cost[key] ?? 0) > 0).map((key) => `${fmtNum(cost[key]!)} ${RES_SHORT[key]}`);
  const shown = parts.length ? parts : ['0 金'];
  return (
    <span className="fm-roster-unit-price">
      {trainCount > 1 ? (
        <>
          每批 <span className="num nw">{trainCount} 名</span> ·{' '}
        </>
      ) : (
        '每名 '
      )}
      {shown.map((part, index) => (
        <span key={part}>
          <span className="num nw">{part}</span>
          {index < shown.length - 1 ? ' ' : ''}
        </span>
      ))}
    </span>
  );
}

interface FormationRosterCardProps {
  readonly view: FormationRouteView;
  readonly directed: DirectedFormationProjection;
  readonly evaluation: FormationBatchEvaluation;
  readonly civ: string;
  readonly catalog: FormationCatalog;
  readonly projectionPending: boolean;
  readonly showRouteTitle: boolean;
  readonly pickAnnouncement: string;
  readonly onSelectGroup: (groupIndex: number, unitIds: readonly number[], unitNames: string) => void;
  readonly onUnlockSquad: (unitId: number, unitZh: string) => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationRosterCard({
  view,
  directed,
  evaluation,
  civ,
  catalog,
  showRouteTitle,
  pickAnnouncement,
  onSelectGroup,
  onUnlockSquad,
  onEntityClick,
}: FormationRosterCardProps) {
  const { route } = view;
  const rows = evaluation.rows;
  const pureChoice = !route.units.core.length && Boolean(route.units.choices?.length);
  const choiceKindLabel = pureChoice ? '主力方案' : '搭档方案';
  const matchedChoiceIndex = (route.units.choices ?? []).findIndex((group) => {
    const full = [...new Set([...route.units.core, ...group])];
    return full.length === directed.effectiveOurUnits.length && full.every((id, idx) => id === directed.effectiveOurUnits[idx]);
  });
  const activeChoiceIdx = matchedChoiceIndex >= 0 ? matchedChoiceIndex : view.selectedGroupIndex;

  return (
    <section className="fm-roster-card" data-testid="fm-roster-card" aria-labelledby="fm-roster-heading">
      <div className="fm-roster-heading-row">
        <div className="fm-roster-title-copy">
          {showRouteTitle && <p className="fm-roster-route-name">{route.title}</p>}
          <h4 id="fm-roster-heading" className="fm-roster-title">
            本批配兵
            <span className="fm-roster-total num nw" data-testid="fm-roster-total">
              {evaluation.total} 名
            </span>
          </h4>
        </div>
        <div className="fm-roster-heading-side">
          {view.candidate && <span className="fm-pill fm-pill-candidate">候选路线</span>}
          {view.choiceGroups.length > 0 && (
            <div className="fm-choice-inline" role="group" aria-label={choiceKindLabel}>
              <span className="fm-choice-inline-label">{choiceKindLabel}</span>
              {view.choiceGroups.map((group, index) => {
                const selected = index === activeChoiceIdx;
                const unitNames = group.map((unit) => unit.zh).join('＋');
                const unitIds = group.map((unit) => unit.id);
                return (
                  <button
                    key={unitIds.join('.')}
                    type="button"
                    className={`ux-choice${selected ? ' is-selected' : ''}`}
                    data-testid={`fm-choice-${index}`}
                    aria-pressed={selected}
                    onClick={() => onSelectGroup(index, unitIds, unitNames)}
                  >
                    {selected && <Icon name="check" />}
                    <span>{unitNames}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {rows ? (
        <ul className="fm-roster-list" data-testid="fm-roster-list">
          {rows.map((row) => {
            const unit = catalog.core.unitById[row.unitId];
            const building = unit?.b !== undefined ? catalog.core.buildingById[unit.b] : undefined;
            const entity: FormationEntityLink = {
              id: row.unitId,
              kind: 'unit',
              zh: row.unitZh,
              href: `/unit/${row.unitId}?civ=${encodeURIComponent(civ)}`,
            };
            const domId = formationEntityDomId(route.id, entity, 'roster');
            const pctText = formatShareTenths(row.shareTenths);
            const barWidth = `${(row.shareTenths / 10).toFixed(1)}%`;

            return (
              <li className="fm-roster-row" key={row.unitId} data-testid={`fm-roster-row-${row.unitId}`}>
                <div className="fm-roster-row-head">
                  <Link
                    id={domId}
                    className="fm-roster-unit-link"
                    to={entity.href}
                    onClick={(event) => onEntityClick(event, civ, route.id, entity, entity.href, domId)}
                  >
                    {unit && <UnitIcon u={unit} />}
                    <span className="fm-roster-unit-copy">
                      <b>{row.unitZh}</b>
                      <span className="fm-roster-unit-meta">
                        {building && <span className="fm-roster-building">{building.zh}</span>}
                        <UnitPriceText cost={row.unitBatchCost} trainCount={row.trainCount} />
                      </span>
                    </span>
                  </Link>
                  <div className="fm-roster-row-right">
                    {row.locked && (
                      <span className="fm-locked-badge" data-testid={`fm-locked-badge-${row.unitId}`}>
                        已锁定
                      </span>
                    )}
                    <span className="fm-roster-qty num nw" data-testid={`fm-roster-qty-${row.unitId}`}>
                      {row.qty} 名
                    </span>
                    <span className="fm-roster-pct num nw">{pctText}</span>
                  </div>
                </div>
                <div className="fm-roster-bar-track" aria-hidden="true">
                  <span className={`fm-roster-bar-fill${row.locked ? ' is-locked' : ''}`} style={{ width: barWidth }} />
                </div>
                {row.locked && (
                  <div className="fm-roster-row-foot">
                    <button
                      type="button"
                      className="fm-link-btn"
                      data-testid={`fm-unlock-squad-${row.unitId}`}
                      onClick={() => onUnlockSquad(row.unitId, row.unitZh)}
                    >
                      取消锁定{row.unitZh}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="fm-roster-empty-note">请先修正总兵量或小队锁定，系统将重新分配每行人数。</p>
      )}

      <p className="fm-roster-role-note" data-testid="fm-roster-role-note">
        按兵种职责生成的整编基准（含少量拆防攻城支点），用于核费与 PK 参照，实战随战损微调
      </p>

      <span className="sr-only" role="status" aria-live="polite" data-testid="fm-pick-live">
        {pickAnnouncement}
      </span>
    </section>
  );
}
