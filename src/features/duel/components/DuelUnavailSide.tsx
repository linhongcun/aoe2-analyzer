/** Issue 124 / Issue 1456：所选文明造不了该单位时的不可用侧卡及共享头部/选择器（零引用 SimPanel / RealCost）。 */
import type { ReactNode } from 'react';
import { civByEn } from '../../../data';
import type { SideSpec } from '../../../domain/duelState';
import type { collapse } from '../../../domain/family';
import type { ProductionContext } from '../../../domain/production';
import { AGE_ZH } from '../../../domain/ratings';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { CivIcon, UnitIcon } from '../../../shared/ui/art';
import { CivArtLayer } from '../../../shared/ui/CivArtLayer';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import { switchSideCivWithFallback, switchSideUnit, type DuelNoticeAction, type Unavail } from '../logic/duelSide';

export function DuelSideHead({
  k,
  u,
  civ,
  age,
  muted,
  titleExtra,
  metaExtra,
}: {
  k: 'a' | 'b';
  u: Unit;
  civ: string;
  age: number;
  muted?: boolean;
  titleExtra?: ReactNode;
  metaExtra?: ReactNode;
}) {
  const civObj = civByEn(civ);
  return (
    <>
      <CivArtLayer civ={civ} side={k} variant="head-band" mirror={k === 'b'} muted={muted} />
      <div className="duel-head">
        <UnitIcon u={u} big />
        <div className="duel-head-main">
          <h2 className="duel-side-title">
            <span className={`ds-pill civ-side-badge is-${k}`}>{k.toUpperCase()} 方</span>
            <span>{u.zh}</span>
            {titleExtra}
          </h2>
          <small className="note duel-meta">
            <span className="duel-meta-civ">
              {civObj && <CivIcon c={civObj} alt="" />}
              <span>
                {civObj?.zh ?? civ} · <span className="duel-age">{AGE_ZH[age]}</span>
              </span>
            </span>
            {metaExtra}
          </small>
        </div>
      </div>
    </>
  );
}

export function DuelSidePickers({
  k,
  owner,
  civ,
  fams,
  formatUnitLabel,
  onUnitChange,
  onCivChange,
  unitExtra,
}: {
  k: 'a' | 'b';
  owner: Unit;
  civ: string;
  fams: ReturnType<typeof collapse>;
  formatUnitLabel: (unit: Unit) => string;
  onUnitChange: (unit: Unit) => void;
  onCivChange: (civ: string) => void;
  unitExtra?: ReactNode;
}) {
  return (
    <div className="duel-pickers">
      <div className="duel-unit-slot">
        <UnitPicker id={`duel-${k}-unit`} label={`${k.toUpperCase()} 方单位`} value={owner} civ={civ} list={fams} formatLabel={formatUnitLabel} onChange={onUnitChange} />
        {unitExtra}
      </div>
      <div className="duel-civ-slot">
        <CivPicker
          id={`duel-${k}-civ`}
          label={`${k.toUpperCase()} 方文明`}
          value={civ}
          allowed={owner.civs}
          allowUnavailable
          scope={{ kind: 'unit', name: owner.zh }}
          compactTrigger
          onChange={onCivChange}
        />
      </div>
    </div>
  );
}

export function UnavailSide({
  k,
  side,
  ctx,
  fams,
  formatUnitLabel,
  onChange,
  transferLink,
  context,
  hideHead = false,
}: {
  k: 'a' | 'b';
  side: Unavail;
  ctx: SimContext;
  fams: ReturnType<typeof collapse>;
  formatUnitLabel: (unit: Unit) => string;
  onChange: (s: SideSpec, noticeAction?: DuelNoticeAction) => void;
  transferLink: ReactNode;
  context: ProductionContext;
  hideHead?: boolean;
}) {
  const { u, owner, spec, sub } = side;
  const civZh = civByEn(side.civ)?.zh ?? side.civ;
  return (
    <div className={`duel-side side-${k} is-unavail civ-art-host`} id={`duel-${k}`} data-unavailable="true">
      {!hideHead && <DuelSideHead k={k} u={u} civ={side.civ} age={side.age} muted />}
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
              onClick={() => onChange({ ...switchSideUnit(context.core.techById, spec, sub.id, sub.chargeType ?? 0, sub.cls), age: Math.max(spec.age, sub.age) }, 'clear')}
            >
              换成{sub.zh}
            </button>
          )}
          <button type="button" className="pk-act" onClick={() => document.getElementById(`duel-${k}-civ`)?.click()}>换个文明</button>
        </div>
      </div>
      <DuelSidePickers
        k={k}
        owner={owner}
        civ={side.civ}
        fams={fams}
        formatUnitLabel={formatUnitLabel}
        onUnitChange={(x) => onChange(switchSideUnit(context.core.techById, spec, x.id, x.chargeType ?? 0, x.cls), 'clear')}
        onCivChange={(c) => {
          const res = switchSideCivWithFallback(
            ctx,
            { units: context.core.units, byId: context.core.unitById, techById: context.core.techById, trees: context.trees, fam: context.core.fam },
            spec,
            owner,
            side.isSubform,
            c,
          );
          onChange(res.spec, res.switched ?? 'clear');
        }}
      />
      <div className="duel-card-foot duel-card-foot-unavail">{transferLink}</div>
    </div>
  );
}
