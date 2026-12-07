import { catalogAccuracyFeedsExpectedHit } from '../../../domain/accuracyBoundary';
import { unitHasNormalAttack } from '../../../domain/duel';
import type { Unit, Tech } from '../../../domain/types';
import { Linked } from '../../../shared/ui/widgets';
import { DetailSource } from '../../../shared/ui/DetailBlocks';
import { AccuracyBoundaryNote } from './AccuracyBoundaryNote';
import { hasUnitBlastTrait, UnitBlast } from './UnitBlast';
import { splashDescription } from './SplashMechanics';
import { FormDescriptionSource, type FormRelation } from './UnitForms';
import { ConversionTarget, hasConversionTargetTrait } from './ConversionTarget';
import './unit-notes-traits.css';

export function UnitNotes({ u, civ, relation, techs }: { u: Unit; civ?: string; relation: FormRelation | null; techs: Tech[] }) {
  const alternate = relation?.alternate ? relation.form : undefined;
  const isRangedNormal = catalogAccuracyFeedsExpectedHit(u);
  const hasMeleeFallbackAcc = !isRangedNormal && unitHasNormalAttack(u) && u.acc !== 100;
  const hasTraits = isRangedNormal || hasMeleeFallbackAcc || hasUnitBlastTrait(u) || (!alternate && hasConversionTargetTrait(u, civ));

  return (
    <section className="ud-section" id="unit-notes" aria-label="特性与说明">
      <h2>特性与说明</h2>
      {hasTraits && (
        <div className="ud-traits-section" data-t="unit-traits-section">
          <h3 className="ud-traits-heading">实战特性</h3>
          <div className="ud-traits ds-surface" data-t="unit-traits">
            {isRangedNormal ? <AccuracyBoundaryNote unit={u} techs={techs} /> : hasMeleeFallbackAcc ? <AccuracyBoundaryNote unit={u} mode="melee-fallback" /> : null}
            <UnitBlast unit={u} />
            {!alternate && <ConversionTarget unit={u} civ={civ} techs={techs} />}
          </div>
        </div>
      )}
      <h3>说明</h3>
      <p className="ud-desc">
        <Linked text={u.id === 331 ? u.desc.replace('组装后才能移动，拆装后即可攻击', '打包后可移动，展开后可攻击') : splashDescription(u)} nl />
      </p>
      {relation && <FormDescriptionSource {...relation} />}
      <DetailSource note={null} />
    </section>
  );
}
