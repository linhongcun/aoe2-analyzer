import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { RelicIncomeData } from '../../../../domain/relicIncome';
import { computeRelicLeverage } from '../../../../domain/dashboardEconomyProduction';
import { Icon } from '../../../../shared/ui/Icon';
import { EconomyCard, EconomySection, Num, fmtCompact,
  joinWarnings,
} from './economyShared';

export default function EconomyRelicSection({ data }: { data: RelicIncomeData }) {
  const result = useMemo(() => computeRelicLeverage(data), [data]);
  const aztecs = result.rows.find((row) => row.civ === 'Aztecs');
  const burgundians = result.rows.find((row) => row.civ === 'Burgundians');
  const armenians = result.rows.find((row) => row.civ === 'Armenians');
  return (
    <EconomySection
      id="dash-econ-relic"
      kicker="C3 · RELIC INCOME"
      title="1v1 圣物收益与立陶宛加攻"
      desc={<>统一按存放 <Num>2 件</Num>圣物、观察 <Num>10 分钟</Num>、假设敌方未研究无神论测算；资源产出与立陶宛骑兵加攻分开展示。</>}
    >
      <div className="econ-relic-grid">
        <EconomyCard title="常规产金与特殊文明" note={<>{result.baselineCount} 个文明为 <Num>60 金/分</Num>、<Num>10 分钟 600 金</Num> 常规基线。</>}>
          <div className="econ-relic-rows">
            {aztecs && <Link className="econ-relic-row" to={aztecs.href}><strong>阿兹特克</strong><span><Num>{fmtCompact(aztecs.goldPerMinute)} 金/分</Num> · <Num>{fmtCompact(aztecs.goldTotal)} 金</Num></span><em>团队加成 +33%</em></Link>}
            {burgundians && <Link className="econ-relic-row" to={burgundians.href}><strong>勃艮第</strong><span><Num>{fmtCompact(burgundians.goldPerMinute)} 金/分</Num> + <Num>{fmtCompact(burgundians.foodPerMinute)} 食/分</Num></span><em>同时产金和食物</em></Link>}
            <Link className="econ-relic-row" to={result.hindustanisGtrHref}><strong>印度斯坦</strong><span><Num>{fmtCompact(result.hindustanisGtrGoldPerMinute)} 金/分</Num> · <Num>{fmtCompact(result.hindustanisGtrGoldTotal)} 金</Num></span><em>研发大干道后</em></Link>
          </div>
          {armenians?.warnings.length ? <p className="econ-inline-note">{joinWarnings(armenians.warnings)}</p> : null}
        </EconomyCard>
        <EconomyCard title={<><Icon name="church" /> 立陶宛圣物加攻档位</>} note="每多存 1 件圣物为骑士系加 1 攻（上限 +4），产金仍按左侧常规速度计算。">
          <div className="econ-lithuania-grid">
            {result.lithuanianTiers.map((tier) => (
              <Link key={tier.count} className="econ-lithuania-tier" to={tier.href}>
                <strong><Num>{tier.count} 件</Num></strong>
                <span className="econ-accent"><Num>+{tier.bonus} 攻</Num></span>
                <em><Num>{fmtCompact(tier.goldPerMinute)} 金/分</Num></em>
              </Link>
            ))}
          </div>
          <p className="econ-inline-note">上限 <Num>+4 攻</Num>；适用于骑士、重装骑士、游侠、烈堤司与精锐烈堤司。</p>
        </EconomyCard>
      </div>
    </EconomySection>
  );
}
