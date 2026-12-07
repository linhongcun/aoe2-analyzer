/** 封建军事过渡配置小卡（仅目标时代为城堡时显示，issue 1846）。 */
import { unitTierOf, type Families } from '../../../domain/family';
import { cleanBuildingName } from '../../../domain/unitOrder';
import { Icon } from '../../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import type { FeudalTransitionGoal } from '../../../domain/customBuildPlanner';
import type { FeudalTransitionOption } from './customBuildCatalog';

export function FeudalTransitionCard({
  civ,
  fam,
  value,
  options,
  onChange,
}: {
  civ: string;
  fam?: Families;
  value: FeudalTransitionGoal | null;
  options: readonly FeudalTransitionOption[];
  onChange: (next: FeudalTransitionGoal | null) => void;
}) {
  const enabled = value !== null;
  const activeOption = value ? (options.find((o) => o.unitId === value.unitId && o.buildingId === value.buildingId) ?? options[0]) : options[0];
  const ftOptions: UnitOptionItem[] = options.map((opt) => ({
    value: `${opt.unitId}:${opt.buildingId}`,
    unitId: opt.unitId,
    zh: opt.zh,
    en: opt.unit.en,
    pic: opt.unit.pic,
    tier: fam ? unitTierOf(opt.unitId, fam) : undefined,
    siteBadge: cleanBuildingName(opt.buildingZh),
    optionMeta: opt.unit.en,
  }));

  const toggle = () => {
    if (enabled) {
      onChange(null);
      return;
    }
    const pick = options[0];
    if (!pick) return;
    onChange({ unitId: pick.unitId, buildingId: pick.buildingId, buildingCount: 1, count: pick.defaultCount });
  };

  const selectUnit = (raw: string) => {
    const [uStr, bStr] = raw.split(':');
    const unitId = Number(uStr);
    const buildingId = Number(bStr);
    const opt = options.find((o) => o.unitId === unitId && o.buildingId === buildingId);
    if (!opt) return;
    onChange({
      unitId: opt.unitId,
      buildingId: opt.buildingId,
      buildingCount: value?.buildingCount ?? 1,
      count: opt.defaultCount,
    });
  };

  return (
    <section className="cbo-card cbo-ft-card" aria-labelledby="cbo-ft-title">
      <div className="cbo-card-head ds-row-wrap">
        <Icon name="swords" />
        <h3 id="cbo-ft-title">封建军事过渡</h3>
        <span className="cbo-pill">仅城堡目标开放 · 队列重叠点城</span>
      </div>
      <button type="button" role="switch" aria-checked={enabled} className="cbo-switch ds-surface ds-row" disabled={options.length === 0} onClick={toggle}>
        <span className="tl-knob" aria-hidden /> 先出封建兵压制，再转城堡
      </button>
      <p className="note">
        开局自带 <span className="num nw">1 斥候</span>单列计入总人口，不冲抵新训数量；默认末兵入队即点城（队列重叠）。
      </p>
      {enabled && value && activeOption && (
        <div className="cbo-ft-grid ds-grid-2">
          <div className="cbo-ft-field">
            <label htmlFor="cbo-ft-unit" className="cbo-label ds-muted-xs">
              过渡兵种
            </label>
            <div className="cbo-ft-unit-row ds-row">
              <UnitOptionPicker
                id="cbo-ft-unit"
                className="cbo-ft-picker"
                label="过渡兵种"
                value={`${value.unitId}:${value.buildingId}`}
                options={ftOptions}
                searchable={false}
                onChange={selectUnit}
              />
            </div>
          </div>
          <div className="cbo-ft-field">
            <span className="cbo-label ds-muted-xs">产兵建筑</span>
            <span className="cbo-stepper ds-surface" data-label="产兵建筑">
              <button
                type="button"
                aria-label="封建过渡产兵建筑减少"
                disabled={value.buildingCount <= 1}
                onClick={() => onChange({ ...value, buildingCount: 1 })}
              >
                <Icon name="minus" />
              </button>
              <span className="num nw">{value.buildingCount} 座</span>
              <button
                type="button"
                aria-label="封建过渡产兵建筑增加"
                disabled={value.buildingCount >= 2}
                onClick={() => onChange({ ...value, buildingCount: 2 })}
              >
                <Icon name="plus" />
              </button>
            </span>
          </div>
          <div className="cbo-ft-field">
            <span className="cbo-label ds-muted-xs">新训数量</span>
            <span className="cbo-stepper ds-surface" data-label="新训数量">
              <button
                type="button"
                aria-label="封建过渡新训数量减少"
                disabled={value.count <= 2}
                onClick={() => onChange({ ...value, count: Math.max(2, value.count - 1) })}
              >
                <Icon name="minus" />
              </button>
              <span className="num nw">{value.count} 个</span>
              <button
                type="button"
                aria-label="封建过渡新训数量增加"
                disabled={value.count >= 10}
                onClick={() => onChange({ ...value, count: Math.min(10, value.count + 1) })}
              >
                <Icon name="plus" />
              </button>
            </span>
          </div>
          <p className="note cbo-ft-hint">
            {civ === 'Khmer'
              ? '高棉免前置兵营，直接起产兵建筑并计入封建资源预算。'
              : '自动补前置兵营并计入升城双前置；若选武装步兵或蔷琵步兵将自动计入升级费与耗时。'}
          </p>
        </div>
      )}
    </section>
  );
}
