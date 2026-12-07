/** Issue 124 / Issue 1456：所选文明造不了该单位时的不可用侧卡（从 DuelSelection 抽离，零引用 SimPanel / RealCost）。 */
import type { ReactNode } from 'react';
import { civByEn } from '../../../data';
import type { SideSpec } from '../../../domain/duelState';
import type { collapse } from '../../../domain/family';
import type { ProductionContext } from '../../../domain/production';
import { AGE_ZH } from '../../../domain/ratings';
import type { Unit } from '../../../domain/types';
import { CivIcon, UnitIcon } from '../../../shared/ui/art';
import { CivArtLayer } from '../../../shared/ui/CivArtLayer';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import { switchSideCiv, switchSideUnit, type Unavail } from '../logic/duelSide';

export function UnavailSide({
  k,
  side,
  fams,
  formatUnitLabel,
  onChange,
  transferLink,
  context,
}: {
  k: 'a' | 'b';
  side: Unavail;
  fams: ReturnType<typeof collapse>;
  formatUnitLabel: (unit: Unit) => string;
  onChange: (s: SideSpec) => void;
  transferLink: ReactNode;
  context: ProductionContext;
}) {
  const { u, owner, spec, sub } = side;
  const civObj = civByEn(side.civ);
  const civZh = civObj?.zh ?? side.civ;
  const civId = `duel-${k}-civ`;
  return (
    <div className={`duel-side side-${k} is-unavail civ-art-host`} id={`duel-${k}`} data-unavailable="true">
      <CivArtLayer civ={side.civ} side={k} variant="head-band" mirror={k === 'b'} muted />
      <div className="duel-head">
        <UnitIcon u={u} big />
        <div className="duel-head-main">
          <h2 className="duel-side-title">
            <span className={`ds-pill civ-side-badge is-${k}`}>{k.toUpperCase()} 方</span>
            <span>{u.zh}</span>
          </h2>
          <small className="note duel-meta">
            <span className="duel-meta-civ">
              {civObj && <CivIcon c={civObj} alt="" />}
              <span>
                {civZh} · <span className="duel-age">{AGE_ZH[side.age]}</span>
              </span>
            </span>
          </small>
        </div>
      </div>
      <div className="pk-unavail" role="status">
        <p className="pk-unavail-t">
          <Icon name="info" className="ic" />
          <span data-t={`pk-unavail-${k}`}>{sub ? `${civZh}造不了${u.zh}。` : `${civZh}造不了${u.zh}，也没有可以替代的单位。`}</span>
        </p>
        <div className="pk-unavail-acts">
          {sub && (
            <button
              type="button"
              className="pk-act pri"
              onClick={() =>
                onChange({ ...switchSideUnit(context.core.techById, spec, sub.id, sub.chargeType ?? 0, sub.cls), age: Math.max(spec.age, sub.age) })
              }
            >
              换成{sub.zh}
            </button>
          )}
          <button type="button" className="pk-act" onClick={() => document.getElementById(civId)?.click()}>
            换个文明
          </button>
        </div>
      </div>
      <div className="duel-pickers">
        <div className="duel-unit-slot">
          <UnitPicker
            id={`duel-${k}-unit`}
            label={`${k.toUpperCase()} 方单位`}
            value={owner}
            civ={side.civ}
            list={fams}
            formatLabel={formatUnitLabel}
            onChange={(x) => onChange(switchSideUnit(context.core.techById, spec, x.id, x.chargeType ?? 0, x.cls))}
          />
        </div>
        <div className="duel-civ-slot">
          <CivPicker
            id={civId}
            label={`${k.toUpperCase()} 方文明`}
            value={side.civ}
            allowed={owner.civs}
            compactTrigger
            onChange={(c) => onChange(switchSideCiv({ byId: context.core.unitById, techById: context.core.techById, trees: context.trees }, spec, owner, c))}
          />
        </div>
      </div>
      <div className="duel-card-foot duel-card-foot-unavail">{transferLink}</div>
    </div>
  );
}
