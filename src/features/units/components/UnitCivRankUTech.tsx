import { AGE_ZH } from '../../../domain/ratings';
import { formatRankMetric, type RankMetricCol } from '../../../domain/unitCivRankMeta';
import { researchTriggerKey } from '../../../domain/unitCivRankSources';
import type { UnitCivRankUniqueTech } from '../../../domain/unitCivRankUniqueTech';
import { RankDifferenceTable, RankSourceCard } from '../../../shared/ui/CivRankSourceDetail';

export const UNIT_SOURCE_METRICS: Readonly<Record<RankMetricCol, string>> = {
  hp: '生命',
  atk: '攻击',
  rof: '攻击间隔',
  ma: '近甲',
  pa: '远甲',
  rng: '射程',
  spd: '移速',
  bt: '训练时间',
  totalCost: '有效总价',
  gold: '折后黄金',
  dps: '裸 DPS（推算）',
};

export function sourceMetricValue(col: RankMetricCol, value: number, estimated = false) {
  return (
    <span className="ucr-source-value ds-inline-sm">
      <span className="num nw">
        {formatRankMetric(col, value)}
        {col === 'rof' || col === 'bt' ? ' 秒' : ''}
      </span>
      {estimated && (col === 'totalCost' || col === 'gold') && <span className="ucr-est">估算</span>}
    </span>
  );
}

export function UnitCivRankUTechDetail({ tech }: { tech: UnitCivRankUniqueTech }) {
  return (
    <RankSourceCard
      title={tech.zh}
      condition={`${AGE_ZH[tech.researchAge]} · ${tech.buildingZh}`}
      note={tech.unchangedArmor === undefined ? '仅切换这项科技，其余条件相同。' : `仅切换这项科技。近甲、远甲均保持 ${tech.unchangedArmor}。`}
      label={`${tech.zh}研发明细`}
      testId="ucr-utech-detail"
      contentKey={researchTriggerKey(tech.techId)}
      details={tech.mechDetails}
    >
      <RankDifferenceTable
        metrics={tech.metrics}
        labels={UNIT_SOURCE_METRICS}
        columns={['未研发', '已研发']}
        value={(col, amount, after) => sourceMetricValue(col, amount, after ? tech.estimatedAfter : tech.estimatedBefore)}
      />
    </RankSourceCard>
  );
}
