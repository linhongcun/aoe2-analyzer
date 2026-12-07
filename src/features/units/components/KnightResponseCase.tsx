import { Link } from 'react-router-dom';
import type { ReverseCounterUnit } from '../../../domain/reverseCounters';
import type { Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';

export function formatKnightCaseValue(value: unknown, signed = false): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '暂无数据';
  return signed && value > 0 ? `+${value}` : String(value);
}

export function KnightResponseCase({ target, spearmanRow, monk }: { target: Unit; spearmanRow?: ReverseCounterUnit; monk?: Unit }) {
  const resistance = target.conversionResistance;
  const categoryValues = [
    { key: 'attack', label: '骑兵类攻击', value: spearmanRow?.attack, signed: false },
    { key: 'armor', label: '骑兵类护甲', value: spearmanRow?.armor, signed: false },
    { key: 'contribution', label: '类别贡献', value: spearmanRow?.damage, signed: true },
  ] as const;

  return (
    <section id="ud-reverse-case" className="ud-reverse-case ds-subcard" aria-labelledby="ud-reverse-case-title" data-t="knight-response-case">
      <div className="ud-reverse-case-heading">
        <div>
          <h3 id="ud-reverse-case-title" tabIndex={-1}>
            <span className="ud-reverse-case-unit-icon" data-case-unit="knight" aria-hidden="true">
              <UnitIcon u={target} />
            </span>
            <span className="ud-reverse-case-title">普通骑士的两种应对</span>
          </h3>
          <p>固定教学案例，不计入下方结果数；下方文明、时代筛选只改变结果列表，不改变此案例。</p>
        </div>
        <span className="ud-reverse-case-tag ds-text2-sm">固定目录案例</span>
      </div>
      <div className="ud-reverse-case-cards ds-grid-2">
        <article className="ud-reverse-case-card ds-subcard ds-grid-sm" data-case-kind="category-bonus">
          <h4>
            {spearmanRow ? (
              <span className="ud-reverse-case-unit-icon" data-case-unit="spearman" aria-hidden="true">
                <UnitIcon u={spearmanRow.unit} />
              </span>
            ) : null}
            <span className="ud-reverse-case-title">类别加伤｜长矛兵</span>
          </h4>
          <div className="ud-reverse-case-values ds-grid-2-sm" data-t="knight-case-values">
            {categoryValues.map(({ key, label, value, signed }) => (
              <div className="ud-reverse-case-value ds-subcard" data-case-value={key} key={key}>
                <span className="ud-reverse-case-value-label ds-muted-sm">{label}</span>
                <span className="num nw">{formatKnightCaseValue(value, signed)}</span>
              </div>
            ))}
          </div>
          <p>长矛兵的骑兵类攻击，减去普通骑士对应的骑兵类护甲，得到目录类别贡献。</p>
          <p className="ud-reverse-case-note ds-muted-sm">不是单次总伤害，也不代表胜负。</p>
          <p className="ud-reverse-case-availability ds-muted-sm">按己方文明与时代核对是否能训练长矛兵。</p>
          <Link id="ud-reverse-case-spear-link" className="ud-reverse-case-link" to="/unit/93#unit-reverse-counters">
            查看长矛兵详情中的攻击加成
          </Link>
        </article>
        <article className="ud-reverse-case-card ds-subcard ds-grid-sm" data-case-kind="conversion">
          <h4>
            {monk ? (
              <span className="ud-reverse-case-unit-icon" data-case-unit="monk" aria-hidden="true">
                <UnitIcon u={monk} />
              </span>
            ) : null}
            <span className="ud-reverse-case-title">招降机制｜僧侣</span>
          </h4>
          <p>僧侣可尝试招降敌方骑士，不按类别伤害计算，也不计入下方类别加伤结果。</p>
          <p className="ud-reverse-case-modifiers ds-wrap">
            <span>普通骑士基础招降修正（机会 / 最短 / 最长）</span>
            <span className="ud-reverse-case-modifier-values" data-t="knight-case-conversion">
              <span className="num nw" data-t="knight-case-conversion-chance">
                {formatKnightCaseValue(resistance?.chanceMod)}
              </span>
              <span aria-hidden="true">/</span>
              <span className="num nw" data-t="knight-case-conversion-min-time">
                {formatKnightCaseValue(resistance?.minTimeMod)}
              </span>
              <span aria-hidden="true">/</span>
              <span className="num nw" data-t="knight-case-conversion-max-time">
                {formatKnightCaseValue(resistance?.maxTimeMod)}
              </span>
            </span>
          </p>
          <p className="ud-reverse-case-note ds-muted-sm">零修正只表示不自带额外抗性；不等于免疫、零概率或必成。</p>
          <p className="ud-reverse-case-availability ds-muted-sm">按己方文明与时代核对僧侣；目标方抗性及已研究的虔诚、信念另查。</p>
          <Link id="ud-reverse-case-monk-link" className="ud-reverse-case-link" to="/unit/125#conversion">
            查看僧侣招降机制
          </Link>
        </article>
      </div>
    </section>
  );
}
