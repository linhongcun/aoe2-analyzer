/**
 * 阿拉伯高地控坡结论先行结果区与三档等宽站位对照卡（issue 2682）。
 * 首屏并排「居高 / 平地 / 坡下」，严格按 simStatus 分支渲染，零 Infinity / NaN / null / 假余血。
 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import {
  computeArabiaHill,
  HILL_NEUTRAL_TARGET_CIV,
  hillPosToElevation,
  type ArabiaHillState,
} from '../../../domain/strategyArabiaHill';
import { buildStrategyDuelLink } from '../../../domain/strategyDeepLinks';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { buildHillSummaryView } from './arabiaHillSummary';

export interface StrategyArabiaHillResultsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: ArabiaHillState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly missingMapSample?: boolean;
  readonly onResetTopic: () => void;
}

const TECH_LABEL: Readonly<Record<ArabiaHillState['techTier'], string>> = {
  full: '满时代科技',
  none: '零科技',
};

export function StrategyArabiaHillResults({
  core,
  trees,
  civ,
  age,
  state,
  invalidFields,
  missingMapSample = false,
  onResetTopic,
}: StrategyArabiaHillResultsProps) {
  const blocked = invalidFields.length > 0;
  const selfZh = civByEn(civ)?.zh ?? civ;
  const res = useMemo(
    () => (blocked ? null : computeArabiaHill(state, civ, age, core, trees)),
    [blocked, state, civ, age, core, trees],
  );

  if (blocked || !res) {
    return (
      <section className="st-card" aria-label="控坡结果">
        <h2>控坡结果</h2>
        <p className="st-note-warn">条件无效，已暂停结果计算。请修正上方提示或恢复默认。</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }
  if (!res.ok || !res.scenarios || !res.activeScenario) {
    return (
      <section className="st-card" aria-label="控坡结果">
        <h2>控坡结果</h2>
        <p className="st-note-warn">{res.unavailableReason ?? '当前单位不可用。'}</p>
        <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
      </section>
    );
  }

  const summary = buildHillSummaryView(res, state.hillPos, civ, age, core, trees);
  const active = res.activeScenario;
  const duelRes = res.canRun2dDuel && res.selfUnit
    ? buildStrategyDuelLink(core, trees, {
        a: { uid: res.selfUnit.id, civ, age, techs: state.techTier === 'full' ? 'c' : [] },
        b: { uid: res.selfUnit.id, civ: HILL_NEUTRAL_TARGET_CIV, age, techs: state.techTier === 'full' ? 'c' : [] },
        elevation: hillPosToElevation(state.hillPos),
      })
    : { href: null };

  return (
    <div className="st-af-results">
      <section className="st-answer-hero st-hill-hero" aria-label="高地控坡三档对比">
        <p className="st-answer-kicker">
          {selfZh} {res.selfUnit?.zh ?? ''} · {TECH_LABEL[state.techTier]} · 对通用标靶
        </p>
        <h2 className="st-answer-headline">{summary.headline}</h2>
        <p className="st-answer-sub">{summary.subline}</p>

        <div className="st-hill-tier-grid" role="list" aria-label="居高、平地基准与坡下三档对照">
          {summary.cards.map((card) => (
            <article
              key={card.pos}
              role="listitem"
              className={`st-hill-tier-card${card.selected ? ' is-selected' : ''}`}
              aria-current={card.selected ? 'true' : undefined}
            >
              <div className="st-hill-tier-head">
                <strong className="st-hill-tier-title">{card.title}</strong>
                {card.badgeText && (
                  <span className="st-source-badge st-hill-tier-badge">
                    {card.badgeText === '当前带入 PK' ? (
                      <>
                        <span className="st-sr-only">当前带入 </span>PK
                      </>
                    ) : (
                      '当前'
                    )}
                  </span>
                )}
              </div>
              <dl className="st-hill-tier-dl">
                <div data-hill-field="dmg">
                  <dt>单伤</dt>
                  <dd className="num nw">{card.dmgText}</dd>
                </div>
                <div data-hill-field="htk">
                  <dt>击杀</dt>
                  <dd className="num nw">{card.htkText}</dd>
                </div>
                <div data-hill-field="outcome">
                  <dt>胜负</dt>
                  <dd className={`st-hill-outcome is-${card.tone}`}>{card.outcomeLabel}</dd>
                </div>
                <div data-hill-field="hp">
                  <dt>余血</dt>
                  <dd className={card.hpText.includes('HP') ? 'num nw' : undefined}>{card.hpText}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>

        {duelRes.href && (
          <div className="st-hill-hero-actions">
            <a href={`#${duelRes.href}`} className="st-fi-duel-link">在单位 PK 复验</a>
          </div>
        )}
      </section>

      <section className="st-card" aria-label="高地控坡过程明细">
        <h2>倍率与实跑明细</h2>
        {res.isGeorgians && (
          <p className="st-note-info">只有居高时承受坡下攻击才减伤。坡下承伤仍为 <span className="num nw">1.25×</span>。</p>
        )}
        <p className="st-note-info st-fi-mt">{summary.activeDiffNote}</p>
        {summary.randomNotice && (
          <p className="st-note-info st-fi-mt">{summary.randomNotice}</p>
        )}
        {missingMapSample && (
          <p className="st-note-info st-fi-mt">缺少高地与主金样本，仍可按所选站位推演。</p>
        )}
        {res.targetCheck.neutral ? (
          res.canRun2dDuel ? (
            <p className="st-muted-xs st-fi-mt">
              通用标靶（以中国代入，该兵种与时代科技下 100% 无文明战斗与造价加成）。默认单局种子 <span className="num nw">188329</span>，随机命中情形可点入单位 PK 运行 <span className="num nw">10 局</span>蒙特卡洛复验。
            </p>
          ) : (
            <p className="st-note-warn st-fi-mt">
              {active.simStatus === 'both-no-attack'
                ? '双方均无法普攻，无法进行 2D 战斗复核。'
                : '当前单位仅支持静态伤害，无法进行 2D 战斗复核。'}
            </p>
          )
        ) : (
          <p className="st-note-warn st-fi-mt">此组合尚未核实通用标靶，暂不复验。</p>
        )}

        <div className="st-table-wrap" tabIndex={0}>
          <table className="st-table">
            <caption>三档倍率、标靶反伤与实跑用时</caption>
            <thead>
              <tr>
                <th>站位</th>
                <th>倍率（己/靶）</th>
                <th>标靶反伤</th>
                <th>实跑用时</th>
              </tr>
            </thead>
            <tbody>
              {summary.cards.map((card) => (
                <tr key={card.pos} className={card.selected ? 'is-selected' : undefined}>
                  <td><strong>{card.title}</strong></td>
                  <td><span className="num nw">{card.mulText}</span></td>
                  <td>{card.reverseText}</td>
                  <td><span className={card.durationText === '—' ? undefined : 'num nw'}>{card.durationText}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="st-muted-xs st-fi-mt">地图洼地主金统计与上方所选交战站位相互独立。</p>
      </section>
    </div>
  );
}
