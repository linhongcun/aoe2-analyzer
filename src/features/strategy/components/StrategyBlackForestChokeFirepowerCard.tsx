/** 黑森林窄口当代推进与远射只读卡及单源混编预览组件（issue 2781）。 */
import { Fragment } from 'react';
import { civByEn } from '../../../data';
import type { BfChokeFirepowerResult } from '../../../domain/strategyBlackForestChokeFirepower';
import { buildBfChokeCardRows, getBfChokeFirepowerTitle } from '../../../domain/strategyBlackForestChokeFirepowerText';
import type { BfChokeMixResult } from '../../../domain/strategyBlackForestChokeMix';
import type { StrategyAge } from '../../../domain/strategyRoute';
import { CivIcon } from '../../../shared/ui/art';

const AGE_SHORT_ZH: Readonly<Record<StrategyAge, string>> = { 1: '黑暗', 2: '封建', 3: '城堡', 4: '帝王' };

/** 卡底只读提示与「相关工具 → 混编对战（窄口）」逐字同源渲染。 */
export function BfChokeMixPreview({ plan }: { readonly plan: BfChokeMixResult }) {
  if (!plan.ok) {
    return <span className="st-bf-mix-preview is-error">{plan.reason}</span>;
  }
  return (
    <span className="st-bf-mix-preview">
      <span>己方</span>
      {plan.rows.map((r) => (
        <Fragment key={r.unitId}>
          {' '}
          <span className="num nw">{r.unitZh} ×{r.qty}</span>
        </Fragment>
      ))}
      {' '}
      <span className="st-bf-mix-tech">
        含{AGE_SHORT_ZH[plan.age]}战斗科技 <span className="num nw">{plan.techIds.length} 项</span>
      </span>
      {' '}
      <span className="st-bf-mix-terrain">
        固定 <span className="num nw">4 格</span>窄口，另选 B 方
      </span>
    </span>
  );
}

export interface StrategyBlackForestChokeFirepowerCardProps {
  readonly firepower: BfChokeFirepowerResult;
  readonly mixPlan: BfChokeMixResult;
}

export function StrategyBlackForestChokeFirepowerCard({
  firepower,
  mixPlan,
}: StrategyBlackForestChokeFirepowerCardProps) {
  const title = getBfChokeFirepowerTitle(firepower.age);
  const civZh = civByEn(firepower.civ)?.zh ?? firepower.civ;
  const rows = buildBfChokeCardRows(firepower);
  const { access } = firepower;

  return (
    <section className="st-card st-bf-fp-card" aria-label={title} data-bf-choke="1">
      <div className="st-bf-fp-head">
        <h2>{title}</h2>
        <span className="st-bf-fp-civ">
          <CivIcon c={{ en: firepower.civ }} alt="" />
          <span>{civZh}</span>
        </span>
      </div>

      {firepower.age < 3 ? (
        <p className="st-bf-fp-empty">
          封建时代暂无窄口炮火，城堡时代起可用{access.castleStarterZh}。
        </p>
      ) : (
        <>
          <div className="st-bf-fp-rows">
            {rows.map((row) => (
              <div key={row.id} className="st-bf-fp-row">
                <span className="st-bf-fp-unit">{row.label}</span>
                <span className="st-bf-fp-metrics">
                  {row.groups.map((g, idx) => (
                    <span
                      key={idx}
                      className={`st-bf-fp-group${g.tone === 'warn' ? ' is-warn' : ''}`}
                    >
                      {g.prefix && <span>{g.prefix}</span>}
                      {g.valueText && (
                        <strong className={`st-bf-fp-val num nw${g.tone === 'warn' ? ' is-warn' : ''}`}>
                          {g.valueText}
                        </strong>
                      )}
                      {g.suffix && <span>{g.suffix}</span>}
                    </span>
                  ))}
                </span>
                {row.prereqText && <span className="st-bf-fp-prereq">{row.prereqText}</span>}
              </div>
            ))}
          </div>

          <div className="st-bf-access-list">
            {access.pushText && (
              <span className="st-bf-tag is-accent">推进　{access.pushText}</span>
            )}
            {access.rangedText && (
              <span className="st-bf-tag">远射　{access.rangedText}</span>
            )}
            <span className={`st-bf-tag${access.hasFortifiedWall ? '' : ' is-warn'}`}>
              垛墙　{access.hasFortifiedWall ? '可研' : '无'}
            </span>
          </div>
        </>
      )}

      <div className="st-bf-fp-foot">
        <BfChokeMixPreview plan={mixPlan} />
      </div>
    </section>
  );
}
