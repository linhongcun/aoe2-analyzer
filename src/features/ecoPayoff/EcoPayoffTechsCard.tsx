import { isPayoffCivTechId, type EcoPayoffConfig, type EcoPayoffResult } from '../../domain/ecoPayoff';
import type { Building, Tech } from '../../domain/types';
import { TechIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';

/** 保留 issue 2618 首屏图标契约：跨建筑分组按全局平面顺序最多前 10 项设 eager。 */
const MAX_EAGER_KNOWN_TECH_ICONS = 10;
const BUILDING_GROUP_ORDER = ['伐木场', '采矿场', '城镇中心', '磨坊', '城堡'] as const;

export interface EcoPayoffTechsCardProps {
  config: EcoPayoffConfig;
  result: EcoPayoffResult;
  available: Tech[];
  buildingById: Readonly<Record<number, Building>>;
  missingPrereqIds: Set<number>;
  hasInvalidKnown: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onClearManual: () => void;
  onClearInvalid: () => void;
  onToggleTech: (techId: number) => void;
}

function techGroupName(t: Tech, buildingById: Readonly<Record<number, Building>>): string {
  return buildingById[t.b]?.zh ?? t.bz.replace(/\n/g, '');
}

export function EcoPayoffTechsCard({
  config,
  result,
  available,
  buildingById,
  missingPrereqIds,
  hasInvalidKnown,
  open,
  onToggleOpen,
  onClearManual,
  onClearInvalid,
  onToggleTech,
}: EcoPayoffTechsCardProps) {
  const presentGroups = [...new Set(available.map((t) => techGroupName(t, buildingById)))];
  const groups = [
    ...BUILDING_GROUP_ORDER.filter((name) => presentGroups.includes(name)),
    ...presentGroups.filter((name) => !(BUILDING_GROUP_ORDER as readonly string[]).includes(name)),
  ];

  // 预计算跨建筑分组全局前 10 项 eagerTechIds，帝王 11–12 项保持默认 lazy。
  const eagerTechIds = new Set<number>();
  let eagerCount = 0;
  for (const group of groups) {
    for (const t of available) {
      if (techGroupName(t, buildingById) !== group) continue;
      if (eagerCount < MAX_EAGER_KNOWN_TECH_ICONS) {
        eagerTechIds.add(t.id);
        eagerCount++;
      }
    }
  }

  return (
    <section className="eco-card ds-card-lg eco-techs-card">
      <details className="eco-techs-details" open={open}>
        <summary
          id="eco-techs-summary"
          onClick={(e) => {
            e.preventDefault();
            onToggleOpen();
          }}
        >
          <span className="eco-step-head">
            <span className="ds-step-badge" aria-hidden="true">3</span>
            <span className="eco-summary-title">已研究科技（基准已有）</span>
          </span>
          <span className="eco-summary-right ds-inline ds-muted-sm">
            <span className="num nw">已选 {result.known.size} 项</span>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} />
          </span>
        </summary>
        <div className="eco-techs-body">
          <p className="note">只勾已经拥有的科技，不重复扣费。切换目标会保留人数和距离。</p>
          <div className="eco-techs-toolbar ds-wrap">
            <button type="button" className="btn btn-secondary ds-touch-y" disabled={config.known.length === 0} onClick={onClearManual}>
              清空手动选择
            </button>
            {hasInvalidKnown && (
              <button type="button" id="eco-clear-invalid-known" className="btn btn-secondary ds-touch-y" onClick={onClearInvalid}>
                清除不可用的已有科技
              </button>
            )}
          </div>
          {groups.length === 0 ? (
            <p className="note">当前文明与时代没有可勾选的已有经济科技。</p>
          ) : (
            groups.map((group) => (
              <fieldset className="eco-tech-group" key={group}>
                <legend>{group}</legend>
                {available
                  .filter((t) => techGroupName(t, buildingById) === group)
                  .map((t) => {
                    const isMissingPre = missingPrereqIds.has(t.id);
                    const hintId = isMissingPre ? `eco-prereq-${t.id}` : undefined;
                    const isFree = result.free.has(t.id);
                    return (
                      <div className="eco-check-item" key={t.id}>
                        <div className="ds-row-wrap">
                          <label className="eco-check ds-row ds-touch-y">
                            <input
                              id={`eco-known-${t.id}`}
                              type="checkbox"
                              aria-label={`已有${t.zh}`}
                              aria-invalid={isMissingPre ? true : undefined}
                              aria-describedby={hintId}
                              checked={result.known.has(t.id)}
                              disabled={isFree}
                              onChange={() => onToggleTech(t.id)}
                            />
                            <TechIcon t={t} eager={eagerTechIds.has(t.id)} />
                            <span className="eco-check-name">{t.zh}</span>
                          </label>
                          {isPayoffCivTechId(t.id) && <span className="ds-muted-xs">{t.bz.replace(/\n/g, '')}独特科技</span>}
                          {isFree && <span className="ds-pill ds-tone-good eco-free-tag">自动免费</span>}
                        </div>
                        {isMissingPre && (
                          <span id={hintId} className="eco-field-error ds-row-sm">
                            <Icon name="triangle-alert" />
                            <span>请勾选前置科技「{t.zh}」。</span>
                          </span>
                        )}
                      </div>
                    );
                  })}
              </fieldset>
            ))
          )}
        </div>
      </details>
    </section>
  );
}
