import { fmtTrim } from '../../../domain/civRankShared';
import { TRAINING_RESOURCES } from '../../../domain/duelTrainingCost';
import { AGE_ZH } from '../../../domain/ratings';
import type { RankPriceResearch, RankPriceStage, RankTrainingQuote } from '../../../domain/unitCivRankSources';
import { RankSourceCard } from '../../../shared/ui/CivRankSourceDetail';
import { NumWrappedText } from '../../../shared/ui/widgets';

const RESOURCE_ZH: Record<string, string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };
const money = (value: number) => <span className="num nw">{fmtTrim(value, 1)}</span>;
const zhResources = (resources: readonly string[]) => resources.map((r) => RESOURCE_ZH[r]).join('、');

function discountNotes(quote: RankTrainingQuote): string[] {
  const catalog = quote.stages[0]?.cost ?? {};
  const baseResources = TRAINING_RESOURCES.filter((r) => (catalog[r] ?? 0) > 0);
  return [
    ...new Set(
      quote.appliedDiscounts.map(({ line, resources }) => {
        const pct = fmtTrim(line.pct, 2);
        const target = line.label.replace(/的?(?:黄金)?费用$/, '').replace('捕鱼船', '渔船');
        const touched = TRAINING_RESOURCES.filter((r) => resources.includes(r));
        if (baseResources.every((r) => touched.includes(r))) {
          return baseResources.length > 1 ? `${target || '本单位'}的全部资源减免 ${pct}%。` : `${target || '本单位'}费用自动减免 ${pct}%。`;
        }
        const unchanged = baseResources.filter((r) => !touched.includes(r));
        return `仅${zhResources(touched)}减免 ${pct}%，${zhResources(unchanged)}照原价。`;
      }),
    ),
  ];
}

function researchNote(research: RankPriceResearch, earlier: boolean, resources: readonly string[]): string {
  const { changes, ops, partial, zh } = research;
  const prefix = `需研究 · ${zh}：`;
  if (!changes.length) return `${prefix}已应用；此步骤无可见价差。`;
  const changed = changes.map(({ res }) => res);
  const hit = ops.filter((op) => changed.includes(op.resource));
  const ratio = hit[0]?.v;
  if (
    !partial &&
    ratio !== undefined &&
    ratio < 1 &&
    hit.length === changed.length &&
    changed.every((resource) => hit.filter((op) => op.resource === resource).length === 1) &&
    hit.every((op) => op.op === 'mul' && op.v === ratio)
  ) {
    const unchanged = resources.filter((r) => !changed.includes(r));
    const pct = fmtTrim((1 - ratio) * 100, 2);
    const scope = zhResources(changed);
    const discount = earlier ? `在该步骤前的费用基础上再减${scope}费 ${pct}%` : `${scope}${changed.length > 1 ? '均' : '费'}减免 ${pct}%`;
    return `${prefix}${discount}${unchanged.length ? `，${zhResources(unchanged)}不变` : ''}。`;
  }
  return `${prefix}${partial ? '已套用可解码部分，' : ''}本步${changes.map(({ res, delta }) => `${RESOURCE_ZH[res]} ${delta > 0 ? '+' : ''}${fmtTrim(delta, 1)}`).join('、')}。`;
}

function stageLabel(quote: RankTrainingQuote, stage: RankPriceStage): string {
  if (stage.roles.includes('catalog')) return '目录价';
  const hasFinal = stage.roles.includes('final');
  const names = quote.appliedResearch
    .filter(({ id }) => stage.techIds.includes(id))
    .map(({ zh }) => zh)
    .join('、');
  if (stage.roles.includes('standing')) {
    const label = quote.appliedDiscounts.length ? '常驻折后价' : '常驻结算价';
    return hasFinal ? `${label}（最终训练价${names ? `，已研究${names}` : ''}）` : label;
  }
  return names ? `最终训练价（已研究${names}）` : '最终训练价';
}

export function UnitCivRankQuote({ quote, narrow }: { quote: RankTrainingQuote; narrow: boolean }) {
  const { resources, stages } = quote;
  const details = [
    ...discountNotes(quote),
    ...quote.appliedResearch.map((research, index) => researchNote(research, index > 0, resources)),
    ...quote.notCounted.map((text) => `未计入：${text}`),
  ];
  return (
    <RankSourceCard
      title="每名训练价"
      condition={AGE_ZH[quote.age] ?? ''}
      label="每名训练价"
      testId="rank-training-quote"
      contentKey={quote.quoteKey}
      details={details}
      note="按原始数值依顺序结算，最后逐项取整再相加；不含一次性研发费用。"
    >
      {narrow && resources.length >= 3 ? (
        <div className="ucr-quote-stages">
          {stages.map((stage) => (
            <div key={stage.roles.join('-')} data-price-stage={stage.roles.join(' ')}>
              <strong>
                <NumWrappedText text={stageLabel(quote, stage)} />
              </strong>
              {stage.estimated && <span className="ucr-est">估算</span>}
              <dl className="ucr-dl ds-grid-2">
                {resources.map((r) => (
                  <div className="ucr-dl-item" key={r}>
                    <dt>{RESOURCE_ZH[r]}</dt>
                    <dd>{money(stage.cost[r] ?? 0)}</dd>
                  </div>
                ))}
                <div className="ucr-dl-item">
                  <dt>总价</dt>
                  <dd>{money(stage.total)}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      ) : (
        <table className="ucr-source-metrics ucr-quote-table">
          <thead>
            <tr>
              <th scope="col">每名</th>
              {resources.map((r) => (
                <th key={r} scope="col">
                  {RESOURCE_ZH[r]}
                </th>
              ))}
              <th scope="col">总价</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((stage) => (
              <tr key={stage.roles.join('-')} data-price-stage={stage.roles.join(' ')}>
                <th scope="row">
                  <NumWrappedText text={stageLabel(quote, stage)} />
                  {stage.estimated && <span className="ucr-est">估算</span>}
                </th>
                {resources.map((r) => (
                  <td key={r} data-resource={r}>
                    {money(stage.cost[r] ?? 0)}
                  </td>
                ))}
                <td data-resource="total">
                  <strong>{money(stage.total)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </RankSourceCard>
  );
}
