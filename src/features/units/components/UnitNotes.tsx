import { catalogAccuracyFeedsExpectedHit } from '../../../domain/accuracyBoundary';
import { unitHasNormalAttack } from '../../../domain/duel';
import type { Unit, Tech } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { Linked } from '../../../shared/ui/widgets';
import { ArmorClasses, BonusTable } from '../../../shared/ui/sim/SimPanel';
import { DetailSource } from '../../../shared/ui/DetailBlocks';
import { AccuracyBoundaryNote } from './AccuracyBoundaryNote';
import { hasUnitBlastTrait, UnitBlast } from './UnitBlast';
import { splashDescription } from './SplashMechanics';
import { FormDescriptionSource, type FormRelation } from './UnitForms';
import { ConversionTarget, hasConversionTargetTrait } from './ConversionTarget';
import './unit-notes-traits.css';

function MeleeAccuracyFallback({ u }: { u: Unit }) {
  const known = Number.isFinite(u.acc) && u.acc >= 0 && u.acc <= 100;
  return (
    <div className="ud-trait-row" data-trait="accuracy" data-accuracy="melee-fallback">
      <span className="ud-trait-label">
        <Icon name="crosshair" />
        准确度
      </span>
      <div className="ud-trait-main">
        <strong className="ud-trait-val">
          {known ? (
            <span className="num nw" data-accuracy="percent">
              {u.acc}%
            </span>
          ) : (
            <span data-accuracy="percent">待确认</span>
          )}
        </strong>
      </div>
      {!known && (
        <p className="ud-trait-note" data-accuracy="invalid-note">
          目录准确度待确认。
        </p>
      )}
    </div>
  );
}

export function UnitNotes({ u, civ, relation, techs, invalid }: { u: Unit; civ?: string; relation: FormRelation | null; techs: Tech[]; invalid: boolean }) {
  const alternate = relation?.alternate ? relation.form : undefined;
  const bonuses = Object.fromEntries(u.atks.filter(([name, amount]) => name !== '近战' && name !== '穿刺' && amount !== 0));
  const armorClasses = u.armc.filter(([name]) => !/^类别\d+$/.test(name));
  const isRangedNormal = catalogAccuracyFeedsExpectedHit(u);
  const hasMeleeFallbackAcc = !isRangedNormal && unitHasNormalAttack(u) && u.acc !== 100;
  const hasBlast = hasUnitBlastTrait(u);
  const hasConversion = !alternate && hasConversionTargetTrait(u, civ);
  const hasTraits = isRangedNormal || hasMeleeFallbackAcc || hasBlast || hasConversion;

  return (
    <section className="ud-section" id="unit-notes" aria-label="克制、特性与说明">
      <h2>克制、特性与说明</h2>
      {u.id === 331 && <p className="ud-kicker">下列攻击加成按已核同的展开攻击字段列出。</p>}
      <div className="ud-combat">
        {Object.keys(bonuses).length > 0 && <BonusTable B={bonuses} signedBase={alternate?.kind === 'dismount'} headingLevel={3} compact />}
        {armorClasses.length > 0 && (
          <div className="ud-armor">
            {u.id === 331 && (
              <p className="ud-kicker" data-t="trebuchet-armor">
                下列为目录打包记录的护甲类别，不代表展开态。
              </p>
            )}
            <ArmorClasses list={u.armc} headingLevel={3} compact />
            {alternate?.kind === 'dismount' && <p className="ud-kicker">下马后不再属于骑兵，改按步兵受克制；数值为该类别护甲。</p>}
            <button
              type="button"
              className="ud-reverse-jump-inline"
              onClick={() => document.getElementById('unit-reverse-counters')?.scrollIntoView({ block: 'start' })}
            >
              <span>查看克制它的单位</span>
              <Icon name="arrow-down" />
            </button>
          </div>
        )}
      </div>
      {invalid && (
        <p className="ud-kicker" role="status" data-t="unit-category-warning">
          本单位类别资料部分无法解析；已跳过异常值，不会补成 0。
        </p>
      )}
      {hasTraits && (
        <div className="ud-traits-section" data-t="unit-traits-section">
          <h3 className="ud-traits-heading">实战特性</h3>
          <div className="ud-traits" data-t="unit-traits">
            {isRangedNormal ? <AccuracyBoundaryNote unit={u} techs={techs} /> : hasMeleeFallbackAcc ? <MeleeAccuracyFallback u={u} /> : null}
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
