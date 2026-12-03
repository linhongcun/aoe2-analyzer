import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { RelicIncomeData } from '../../../../domain/relicIncome';
import { computeRelicLeverage } from '../../../../domain/dashboardEconomyProduction';
import { Icon } from '../../../../shared/ui/Icon';
import { EconomyCard, EconomySection, Num, fmtCompact } from './economyShared';

export default function EconomyRelicSection({ data }: { data: RelicIncomeData }) {
  const result = useMemo(() => computeRelicLeverage(data), [data]);
  const aztecs = result.rows.find((row) => row.civ === 'Aztecs');
  const burgundians = result.rows.find((row) => row.civ === 'Burgundians');
  const armenians = result.rows.find((row) => row.civ === 'Armenians');
  return (
    <EconomySection
      id="dash-econ-relic"
      kicker="C3 · RELIC INCOME"
      title="1v1 圣物金流与立陶宛攻击档"
      desc={<>统一 <Num>2 件</Num>、<Num>10 分钟</Num>、目标 <Num>100 金</Num>、无神论未生效（atheism=none）；资源红利与立陶宛攻击档位严格分列。</>}
    >
      <div className="econ-relic-grid">
        <EconomyCard title="常规基线与资源红利" note={<>{result.baselineCount} 个文明为 <Num>60 金/分</Num>、<Num>10 分钟 600 金</Num> 常规基线。</>}>
          <div className="econ-relic-rows">
            {aztecs && <Link className="econ-relic-row" to={aztecs.href}><strong>阿兹特克</strong><span><Num>{fmtCompact(aztecs.goldPerMinute)} 金/分</Num> · <Num>{fmtCompact(aztecs.goldTotal)} 金</Num></span><em>团队加成 +33%</em></Link>}
            {burgundians && <Link className="econ-relic-row" to={burgundians.href}><strong>勃艮第</strong><span><Num>{fmtCompact(burgundians.goldPerMinute)} 金/分</Num> + <Num>{fmtCompact(burgundians.foodPerMinute)} 食/分</Num></span><em>双资源入账</em></Link>}
            <Link className="econ-relic-row" to={result.hindustanisGtrHref}><strong>印度斯坦</strong><span><Num>{fmtCompact(result.hindustanisGtrGoldPerMinute)} 金/分</Num> · <Num>{fmtCompact(result.hindustanisGtrGoldTotal)} 金</Num></span><em>已研发大干道对照</em></Link>
          </div>
          {armenians?.warnings.length ? <p className="econ-inline-note">{armenians.warnings.join('；')}</p> : null}
        </EconomyCard>
        <EconomyCard title={<><Icon name="church" /> 立陶宛圣物攻击档</>} note="只展示骑士系攻击档位；常规圣物金流仍按左侧资源口径分列。">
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
