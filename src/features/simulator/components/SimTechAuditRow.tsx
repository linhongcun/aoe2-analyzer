import { Link } from 'react-router-dom';
import type { AuditCostInfo, AuditHitDirection, AuditPrereqChainRow, AuditTechRow } from '../../../domain/simTechAudit';
import { RES_ZH } from '../../../domain/ratings';
import { ARMY_RES } from '../../../domain/researchCostMath';
import { TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

const fmtNum = (v: number): string => (Number.isFinite(v) ? String(Math.round((v + Number.EPSILON) * 10) / 10) : '无法击杀');
const fmtPct = (v: number): string => `${v >= 0 ? '+' : ''}${Math.round((v + Number.EPSILON) * 1000) / 10}%`;

function formatCostParts(cost: Record<string, number> | null): string {
  if (!cost) return '';
  return ARMY_RES.filter((r) => (cost[r] ?? 0) > 0)
    .map((r) => `${Math.round((cost[r] ?? 0) * 10) / 10} ${RES_ZH[r]?.slice(0, 1) ?? r}`)
    .join(' + ');
}

function CostSummary({ cost }: { cost: AuditCostInfo }) {
  if (cost.state === 'unverified' || cost.total === null) {
    return (
      <div className="sta-col">
        <span className="sta-badge is-trap">研费未核实</span>
        <span className="sta-note">{cost.reason || '暂不计算每百资源收益、等值兵数和同预算 2D。可继续查看次数变化。'}</span>
      </div>
    );
  }
  if (cost.state === 'free' || cost.total === 0) {
    return (
      <div className="sta-col">
        <span className="sta-cost-val">免费</span>
        {cost.baseTotal > 0 && <span className="sta-note">原价 <span className="num nw">{cost.baseTotal}</span></span>}
      </div>
    );
  }
  return (
    <div className="sta-col">
      <span className="sta-cost-val">实付 <span className="num nw">{cost.total}</span></span>
      <span className="sta-note"><span className="num nw">{formatCostParts(cost.cost)}</span></span>
      {cost.state === 'discounted' && cost.baseTotal > cost.total && (
        <span className="sta-note">原价 <span className="num nw">{cost.baseTotal}</span></span>
      )}
    </div>
  );
}

function DirectionLine({ label, dir, isDefense, ranged }: { label: string; dir: AuditHitDirection; isDefense: boolean; ranged: boolean }) {
  if (!dir.applicable) {
    return (
      <div className="sta-metric-line">
        <span className="sta-metric-k">{label}</span>
        <span>不适用</span>
      </div>
    );
  }
  const fullDiff = isDefense ? dir.fullDelta : -dir.fullDelta;
  const expDiff = isDefense ? dir.expDelta : -dir.expDelta;
  const showExp = ranged && (dir.expBefore !== dir.fullBefore || dir.expAfter !== dir.fullAfter);
  const word = ranged ? '箭' : '击';
  return (
    <div className="sta-metric-line">
      <span className="sta-metric-k">{label}</span>
      <span>
        每击{' '}
        <span className="num nw">
          {fmtNum(dir.dmgBefore)}
          <Icon name="arrow-right" className="ic sta-arrow" />
          <strong>{fmtNum(dir.dmgAfter)}</strong>
        </span>
      </span>
      <span>
        全中{' '}
        <span className="num nw">
          {fmtNum(dir.fullBefore)}
          <Icon name="arrow-right" className="ic sta-arrow" />
          <strong>{fmtNum(dir.fullAfter)} {word}</strong>
        </span>
      </span>
      {showExp && (
        <span>
          期望{' '}
          <span className="num nw">
            {fmtNum(dir.expBefore)}
            <Icon name="arrow-right" className="ic sta-arrow" />
            <strong>{fmtNum(dir.expAfter)} 次</strong>
          </span>
        </span>
      )}
      {fullDiff > 0 && (
        <span className="sta-gain-good num nw">{isDefense ? `多扛 ${fullDiff} ${word}` : `少打 ${fullDiff} ${word}`}</span>
      )}
      {fullDiff === 0 && expDiff > 0 && (
        <span className="sta-gain-good num nw">{isDefense ? `期望多扛 ${expDiff} 次` : `期望少打 ${expDiff} 次`}</span>
      )}
    </div>
  );
}

export function SimTechAuditRow({
  row, myRanged, oppRanged, nInvalid = false,
}: {
  row: AuditTechRow; myRanged: boolean; oppRanged: boolean; nInvalid?: boolean;
}) {
  const { tech, classification: cls, cost, attack, defense, exchangeGain, roiPer100, budget, links } = row;
  const tone = `is-${cls.bucket}`;
  const isPair = budget.myTrainCount > 1;
  const inScope = cls.isTargetRelevant;
  const hasRofStats = inScope && cls.hasRofOrAcc && attack.applicable && attack.timeBefore !== null && attack.timeAfter !== null && attack.dpsBefore !== null && attack.dpsAfter !== null;

  return (
    <article className={`sta-row ${tone}`} data-tech-id={tech.id} data-bucket={cls.bucket}>
      <div className="sta-col">
        <div className="sta-row-head">
          <TechIcon t={tech} />
          <h5 className="sta-row-title">{tech.zh}</h5>
        </div>
        <span className={`sta-badge ${tone}`}>{cls.subLabel}</span>
        {cls.extraMechanismBadge && <span className="sta-note">{cls.extraMechanismBadge}</span>}
        {cls.note && <p className="sta-note">{cls.note}</p>}
        {inScope && cls.bucket === 'upgrade' && (
          <p className="sta-note">
            交换比变化 <span className="num nw">{cls.onlyExpectedGain ? '0%' : fmtPct(exchangeGain)}</span>
            {roiPer100 !== null && !cls.onlyExpectedGain && (
              <>
                {' · '}每百资源 <span className="num nw">{fmtPct(roiPer100 / 100)}</span>
              </>
            )}
          </p>
        )}
      </div>

      <div className="sta-col">
        {!inScope ? (
          <span className="sta-note">不适用于当前单位。</span>
        ) : (
          <>
            <DirectionLine label="击杀" dir={attack} isDefense={false} ranged={myRanged} />
            <DirectionLine label="承伤" dir={defense} isDefense ranged={oppRanged} />
            {hasRofStats && (
              <div className="sta-metric-line">
                <span>
                  击杀用时 <span className="num nw">{fmtNum(attack.timeBefore!)}s<Icon name="arrow-right" className="ic sta-arrow" /><strong>{fmtNum(attack.timeAfter!)}s</strong></span>
                </span>
                <span>
                  DPS <span className="num nw">{fmtNum(attack.dpsBefore!)}<Icon name="arrow-right" className="ic sta-arrow" /><strong>{fmtNum(attack.dpsAfter!)}</strong></span>
                </span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="sta-col">
        <CostSummary cost={cost} />
        {!inScope ? null : nInvalid ? (
          <span className="sta-note">请输入有效兵力后再折算预算。</span>
        ) : budget.zeroCostBlocked === 'self' ? (
          <span className="sta-note">当前单位训练费为 0，无法按研费折算兵数。</span>
        ) : budget.zeroCostBlocked === 'opp' ? (
          <span className="sta-note">对手训练费为 0，无法计算同预算对手人数。</span>
        ) : cost.total === 0 ? (
          <span className="sta-note">免费科技没有可用于补兵的研费。</span>
        ) : cost.total !== null && budget.theoreticalK !== null && budget.totalBudget !== null && budget.oppM !== null ? (
          <>
            <span className="sta-note">
              {isPair ? (
                <>等值 <span className="num nw">{budget.theoreticalK} 名</span>（<span className="num nw">{budget.theoreticalPairs} 对</span>），余 <span className="num nw">{budget.theoreticalRem}</span></>
              ) : (
                <>等值 <span className="num nw">{budget.theoreticalK} 名</span>，余 <span className="num nw">{budget.theoreticalRem}</span></>
              )}
            </span>
            {budget.cappedAtMax && (
              <span className="sta-note">
                实际上场多 <span className="num nw">{budget.actualL} 名</span>，余 <span className="num nw">{budget.actualRem}</span>
              </span>
            )}
            <span className="sta-note">
              预算 <span className="num nw">{budget.totalBudget}</span> · 我方 <span className="num nw">{budget.effectiveN} / {budget.effectiveN + (budget.actualL ?? 0)} 名</span> · 对手 <span className="num nw">{budget.oppM} 名</span>
            </span>
            {budget.oppClampedMax && <span className="sta-note">对手已按上限派出 120 名。</span>}
            {budget.oppClampedMin && <span className="sta-note">对手至少派出 1 名。</span>}
          </>
        ) : null}
      </div>

      <div className="sta-col sta-actions">
        {!inScope ? (
          <span className="sta-note">不计入当前单位，不生成 PK 链接。</span>
        ) : !links.pkApplicable ? (
          <span className="sta-note">当前项不生成战斗 PK 链接。</span>
        ) : (
          <>
            {nInvalid ? (
              <span className="sta-note">请输入有效兵力后再生成同预算 2D。</span>
            ) : links.twoDTechHref ? (
              <div className="sta-actions-2d">
                <Link className="sta-btn is-primary" to={links.twoDTechHref}>
                  点此科技打 2D
                </Link>
                {links.twoDExtraHref && budget.actualL !== null && budget.actualL >= 1 ? (
                  <Link className="sta-btn is-link" to={links.twoDExtraHref}>
                    省钱多出 <span className="num nw">+{budget.actualL} 只</span>打 2D
                  </Link>
                ) : (
                  <span className="sta-note">
                    {budget.actualL === 0 && budget.cappedAtMax ? '我方已达上限，无法再补兵。' : cost.total === 0 ? '免费科技无需补兵对照。' : '研费不足以多造一名。'}
                  </span>
                )}
              </div>
            ) : links.twoDFallbackMessage ? (
              <span className="sta-note">{links.twoDFallbackMessage}</span>
            ) : null}

            {links.oneVOneHref ? (
              <Link className="sta-btn" to={links.oneVOneHref}>
                1v1 升级对比
              </Link>
            ) : links.oneVOneDisabledReason ? (
              <span className="sta-note">1v1 升级对比不可用：{links.oneVOneDisabledReason}</span>
            ) : null}
          </>
        )}
      </div>
    </article>
  );
}

export function SimTechAuditPrereqRow({ row, myRanged, oppRanged }: { row: AuditPrereqChainRow; myRanged: boolean; oppRanged: boolean }) {
  const preNames = row.missingPrereqs.map((p) => p.zh).join('、');
  return (
    <article className="sta-prereq-card" data-prereq-tech-id={row.tech.id}>
      <div className="sta-row-head">
        <TechIcon t={row.tech} />
        <h5 className="sta-row-title">{row.tech.zh}</h5>
        <span className="sta-badge is-special">先点 {preNames}</span>
      </div>
      {row.isMusketeerArmorNote && (
        <p className="sta-note">多扛的这一击来自射手软甲，后两项各自都没有再跨档。</p>
      )}
      <div className="sta-prereq-cols">
        <div className="sta-prereq-box">
          <h5>含前置链参考</h5>
          <span className="sta-note">含前置实付 <span className="num nw">{row.chainCost.total ?? '未核实'}</span></span>
          <DirectionLine label="击杀" dir={row.chainAttack} isDefense={false} ranged={myRanged} />
          <DirectionLine label="承伤" dir={row.chainDefense} isDefense ranged={oppRanged} />
        </div>
        <div className="sta-prereq-box">
          <h5>仅补齐前置到本项（纯边际）</h5>
          <span className="sta-note">仅本项实付 <span className="num nw">{row.marginalCost.total ?? '未核实'}</span></span>
          <DirectionLine label="击杀" dir={row.marginalAttack} isDefense={false} ranged={myRanged} />
          <DirectionLine label="承伤" dir={row.marginalDefense} isDefense ranged={oppRanged} />
        </div>
      </div>
    </article>
  );
}
