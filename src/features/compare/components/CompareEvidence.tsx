/**
 * Issue 1563 / Issue 1564: Expandable side-by-side / stacked evidence details row for a single land axis.
 */
import { EVAL_AGE_ZH, formatEvalDelta } from '../../../domain/civEvaluationMeta';
import type {
  AxisStatus,
  CivEvalEntry,
  DefenseAxisEvidence,
  EconomyAxisEvidence,
  EvalAxisMeta,
  FreeGoldTechPrereq,
  GoldState,
  MilitaryAxisEvidence,
  MonkAxisEvidence,
  NonTradeGoldProfile,
} from '../../../domain/civEvaluationTypes';
import type { Civ } from '../../../domain/types';
import { EvidenceBlock, EvidenceEmptyBox, EvidenceUnmodeledBox, RegexNumText } from '../../../shared/ui/EvidenceDisclosure';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { CompareEvidenceCard, CompareEvidenceRow } from './CompareBoardShared';

const DEFENSE_MECH_PHRASE_RE = /(额外伤\s*−\d+(?:\.\d+)?%|自愈\s*\d+(?:\.\d+)?\s*HP\/分)/g;
const NON_TRADE_ROWS: readonly [keyof NonTradeGoldProfile, string][] = [
  ['marketFee', '市场税率：'],
  ['relicIncome', '圣物产金：'],
  ['combatGold', '战斗产金：'],
  ['passiveGold', '被动与采集副产金流：'],
];

function FreeGoldPrereqBox({ items }: { items?: readonly FreeGoldTechPrereq[] }) {
  if (!items?.length) return null;
  return (
    <div className="ev-prereq" data-testid="compare-ev-free-gold-prereq">
      <span className="ev-prereq-pill">
        <Icon name="triangle-alert" className="ic" />
        免金转换前置（一次性研发）
      </span>
      {items.map((item) => (
        <div key={item.techId}>
          <p className="ev-prereq-text">
            <strong>{item.techZh}</strong>（{EVAL_AGE_ZH[item.unlockAge]}独特科技）· 一次性研发费用 <NumWrappedText text={item.researchCost} /> ·{' '}
            <NumWrappedText text={item.effectSummary} />（{item.disclaimer}）
          </p>
          {item.orderNote && (
            <p className="ev-prereq-order">
              <NumWrappedText text={item.orderNote} />
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function NonTradeGoldBox({ profile }: { profile?: NonTradeGoldProfile }) {
  if (!profile) return null;
  return (
    <div className="ev-nontrade" data-testid="compare-ev-non-trade-gold">
      <div className="ev-nontrade-head">
        <h4 className="ev-nontrade-title">非贸易持续金流与市场韧性</h4>
        <span className="ev-nontrade-pill">
          <Icon name="check" className="ic" />
          已按定性档位计入缺金经济分
        </span>
      </div>
      <p className="ev-nontrade-note">
        <NumWrappedText text="以下 4 项已按当前时代可用性折算为缺金经济定性档位，不推算精确每分钟产金量。" />
      </p>
      <ul className="ev-list">
        {NON_TRADE_ROWS.map(([key, label]) => (
          <li key={key}>
            <strong>{label}</strong>
            <NumWrappedText text={profile[key]} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function MilitaryOrDefenseBody({ axis, goldState, data }: { axis: EvalAxisMeta; goldState: GoldState; data: MilitaryAxisEvidence | DefenseAxisEvidence }) {
  if (data.status === 'locked' || data.status === 'no-free-unit') {
    const fallback = data.status === 'locked' ? '当前时代尚未解锁本维可用支线。' : '当前无持续训练零黄金的本维单位，缺金态本轴不计分。';
    return <EvidenceEmptyBox reason={data.emptyReason ?? fallback} />;
  }
  if (data.status === 'none') {
    return <p className="ev-empty">{data.gaps[0] ?? (axis.key === 'cavalry' ? '本文明无可用骑兵支线' : '本文明无可用本维支线')}</p>;
  }
  const lineHeading = goldState === 'none' && axis.key !== 'defense' ? '当前切片零黄金可用支线与满科技摘要' : '代表支线与满科技摘要';
  return (
    <>
      <FreeGoldPrereqBox items={'freeGoldTechs' in data ? data.freeGoldTechs : undefined} />
      <EvidenceBlock title={lineHeading}>
        <ul className="ev-list">
          {data.lines.map((line) => (
            <li key={`${line.id}-${line.zh}`}>
              <strong>{line.zh}</strong>
              {line.regional && <span className="ev-regional-tag">区域兵种</span>}
              {'：'}
              <RegexNumText text={line.summary} pattern={DEFENSE_MECH_PHRASE_RE} />
            </li>
          ))}
        </ul>
      </EvidenceBlock>
      {data.bonuses.length > 0 && <EvidenceBlock title="生效加成与关键科技" items={data.bonuses} />}
      <EvidenceBlock title="关键缺口" isGap={data.gaps.length > 0} items={data.gaps} emptyText="核心支线与升级无主要缺口" />
      <EvidenceUnmodeledBox items={data.unmodeled} title="已生效未折算机制" />
    </>
  );
}

function MonkBody({ data }: { data: MonkAxisEvidence }) {
  if (data.status === 'locked' || data.status === 'no-free-unit') {
    const fallback =
      data.status === 'locked'
        ? '封建时代未解锁修道院与僧侣单位；进入城堡时代后方可建造修道院。'
        : '当前无持续训练零黄金的宗教单位；僧侣训练仍需 100 金，缺金态本轴不计分。';
    return <EvidenceEmptyBox reason={data.emptyReason ?? fallback} />;
  }
  const techTotal = data.ownedTechs.length + data.missingTechs.length;
  const pillGroup = (title: string, list: readonly string[], tone: 'is-owned' | 'is-missing', empty?: JSX.Element) => (
    <EvidenceBlock
      title={
        <>
          {title}（
          <span className="num nw">
            {list.length}/{techTotal}
          </span>
          ）
        </>
      }
    >
      {list.length ? (
        <div className="ev-pills">
          {list.map((t) => (
            <span className={`ev-pill ${tone}`} key={t}>
              {t}
            </span>
          ))}
        </div>
      ) : (
        empty
      )}
    </EvidenceBlock>
  );
  return (
    <>
      <FreeGoldPrereqBox items={data.freeGoldTechs} />
      <EvidenceBlock title="代表单位与科技完整度">
        <ul className="ev-list">
          {data.lines.map((line) => (
            <li key={`${line.id}-${line.zh}`}>
              <strong>{line.zh}</strong>
              {'：'}
              <RegexNumText text={line.summary} pattern={DEFENSE_MECH_PHRASE_RE} />
            </li>
          ))}
        </ul>
      </EvidenceBlock>
      {pillGroup('持有修道院科技', data.ownedTechs, 'is-owned')}
      {pillGroup(
        '未拥有修道院科技',
        data.missingTechs,
        'is-missing',
        <p className="ev-neutral-note">
          <span className="num nw">{techTotal}</span> 项差异化修道院科技完整
        </p>,
      )}
      {data.bonuses.length > 0 && <EvidenceBlock title="生效宗教加成与独特科技" items={data.bonuses} />}
      <EvidenceUnmodeledBox items={data.unmodeled} title="已生效未折算机制" />
    </>
  );
}

function EconomyBody({ data }: { data: EconomyAxisEvidence }) {
  const gatherTotal = data.gatherTotal ?? 11;
  return (
    <>
      <EvidenceBlock title="已计入客观因子" items={data.factors} />
      <EvidenceBlock
        title="关键经济科技缺口"
        isGap={data.gaps.length > 0}
        items={data.gaps}
        emptyText={
          <>
            <span className="num nw">{gatherTotal}</span> 项通用采集科技完整
          </>
        }
      />
      <EvidenceUnmodeledBox items={data.unmodeled} title="已生效未折算特殊机制" />
      <NonTradeGoldBox profile={data.nonTradeGold} />
    </>
  );
}

function CardScoreBadge({
  status,
  score,
  side,
  goldState,
  delta,
}: {
  status: AxisStatus;
  score: number;
  side: 'a' | 'b';
  goldState: GoldState;
  delta?: number | null;
}) {
  if (status === 'locked') return <span className="ev-card-score is-empty">未解锁</span>;
  if (status === 'no-free-unit') return <span className="ev-card-score is-empty">无免金单位</span>;
  if (status === 'none') return <span className="ev-card-score is-empty num nw">0.0 / 10</span>;
  const fd = goldState === 'none' && delta !== null && delta !== undefined ? formatEvalDelta(delta) : null;
  const main = <span className={`ev-card-score ev-card-score-${side} num nw`}>{score.toFixed(1)} / 10</span>;
  if (!fd) return main;
  return (
    <span className="ev-card-score-group">
      {main}
      <span className={`ev-card-delta num nw is-${fd.kind}`} aria-label={fd.ariaLabel}>
        {fd.text}
      </span>
    </span>
  );
}

export function CompareEvidence({
  panelId,
  axis,
  axisIndex = 0,
  goldState = 'full',
  a,
  b,
  entryA,
  entryB,
}: {
  panelId: string;
  axis: EvalAxisMeta;
  axisIndex?: number;
  goldState?: GoldState;
  a: Civ;
  b: Civ;
  entryA: CivEvalEntry;
  entryB: CivEvalEntry;
}) {
  const renderCard = (civ: Civ, side: 'a' | 'b', entry: CivEvalEntry) => {
    const axisData = entry.axes[axis.key];
    return (
      <CompareEvidenceCard
        civ={civ}
        side={side}
        axisKey={axis.key}
        badge={<CardScoreBadge status={axisData.status} score={axisData.score} side={side} goldState={goldState} delta={entry.deltas?.[axisIndex]} />}
      >
        {axis.key === 'monk' ? (
          <MonkBody data={entry.axes.monk} />
        ) : axis.key === 'economy' ? (
          <EconomyBody data={entry.axes.economy} />
        ) : (
          <MilitaryOrDefenseBody axis={axis} goldState={goldState} data={entry.axes[axis.key]} />
        )}
      </CompareEvidenceCard>
    );
  };
  return (
    <CompareEvidenceRow panelId={panelId} axisKey={axis.key}>
      {renderCard(a, 'a', entryA)}
      {renderCard(b, 'b', entryB)}
    </CompareEvidenceRow>
  );
}
