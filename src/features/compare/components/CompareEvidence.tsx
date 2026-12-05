/**
 * Issue 1563 / Issue 1564: Expandable side-by-side / stacked evidence details row for a single land axis.
 * Renders Military/Defense (with free-gold UT prerequisites), Monk (dynamic age denominator + 785 prereq),
 * Economy (dynamic gatherTotal + non-trade sustainable gold profile), and explicit empty-axis info boxes.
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
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';

function EmptyAxisBox({ reason }: { reason: string }) {
  return (
    <div className="ev-empty-box">
      <Icon name="info" className="ic" />
      <p>
        <NumWrappedText text={reason} />
      </p>
    </div>
  );
}

function FreeGoldPrereqBox({ items }: { items?: readonly FreeGoldTechPrereq[] }) {
  if (!items || !items.length) return null;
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
        <li>
          <strong>市场税率：</strong>
          <NumWrappedText text={profile.marketFee} />
        </li>
        <li>
          <strong>圣物产金：</strong>
          <NumWrappedText text={profile.relicIncome} />
        </li>
        <li>
          <strong>战斗产金：</strong>
          <NumWrappedText text={profile.combatGold} />
        </li>
        <li>
          <strong>被动与采集副产金流：</strong>
          <NumWrappedText text={profile.passiveGold} />
        </li>
      </ul>
    </div>
  );
}

function UnmodeledBox({ items, title }: { items: readonly string[]; title: string }) {
  if (!items.length) return null;
  return (
    <div className="ev-unmodeled">
      <div className="ev-unmodeled-head">
        <span className="ev-unmodeled-pill">
          <Icon name="info" className="ic" />
          已生效 · 未折算入分值
        </span>
        <span className="ev-section-label">{title}</span>
      </div>
      <ul className="ev-list">
        {items.map((item) => (
          <li key={item}>
            <NumWrappedText text={item} />
          </li>
        ))}
      </ul>
    </div>
  );
}

const DEFENSE_MECH_PHRASE_RE = /(额外伤\s*−\d+(?:\.\d+)?%|自愈\s*\d+(?:\.\d+)?\s*HP\/分)/g;

function EvidenceSummaryText({ text }: { text: string }) {
  return (
    <>
      {text.split(DEFENSE_MECH_PHRASE_RE).map((part, index) =>
        index % 2 === 1 ? (
          <span className="num nw" key={index}>
            {part}
          </span>
        ) : (
          <NumWrappedText key={index} text={part} />
        ),
      )}
    </>
  );
}

function MilitaryOrDefenseBody({ axis, goldState, data }: { axis: EvalAxisMeta; goldState: GoldState; data: MilitaryAxisEvidence | DefenseAxisEvidence }) {
  if (data.status === 'locked' || data.status === 'no-free-unit') {
    const fallback = data.status === 'locked' ? '当前时代尚未解锁本维可用支线。' : '当前无持续训练零黄金的本维单位，缺金态本轴不计分。';
    return <EmptyAxisBox reason={data.emptyReason ?? fallback} />;
  }
  if (data.status === 'none') {
    const emptyText = data.gaps[0] ?? (axis.key === 'cavalry' ? '本文明无可用骑兵支线' : '本文明无可用本维支线');
    return <p className="ev-empty">{emptyText}</p>;
  }
  const freeGoldTechs = 'freeGoldTechs' in data ? data.freeGoldTechs : undefined;
  const lineHeading = goldState === 'none' && axis.key !== 'defense' ? '当前切片零黄金可用支线与满科技摘要' : '代表支线与满科技摘要';
  return (
    <>
      <FreeGoldPrereqBox items={freeGoldTechs} />
      <div className="ev-block">
        <h4 className="ev-block-title">{lineHeading}</h4>
        <ul className="ev-list">
          {data.lines.map((line) => (
            <li key={`${line.id}-${line.zh}`}>
              <strong>{line.zh}</strong>
              {line.regional && <span className="ev-regional-tag">区域兵种</span>}
              {'：'}
              <EvidenceSummaryText text={line.summary} />
            </li>
          ))}
        </ul>
      </div>
      {data.bonuses.length > 0 && (
        <div className="ev-block">
          <h4 className="ev-block-title">生效加成与关键科技</h4>
          <ul className="ev-list">
            {data.bonuses.map((b) => (
              <li key={b}>
                <NumWrappedText text={b} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="ev-block">
        <h4 className={data.gaps.length ? 'ev-block-title is-gap' : 'ev-block-title'}>关键缺口</h4>
        {data.gaps.length ? (
          <ul className="ev-list">
            {data.gaps.map((g) => (
              <li key={g}>
                <NumWrappedText text={g} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="ev-neutral-note">核心支线与升级无主要缺口</p>
        )}
      </div>
      <UnmodeledBox items={data.unmodeled} title="已生效未折算机制" />
    </>
  );
}

function MonkBody({ data }: { data: MonkAxisEvidence }) {
  if (data.status === 'locked' || data.status === 'no-free-unit') {
    const fallback =
      data.status === 'locked'
        ? '封建时代未解锁修道院与僧侣单位；进入城堡时代后方可建造修道院。'
        : '当前无持续训练零黄金的宗教单位；僧侣训练仍需 100 金，缺金态本轴不计分。';
    return <EmptyAxisBox reason={data.emptyReason ?? fallback} />;
  }
  const techTotal = data.ownedTechs.length + data.missingTechs.length;
  return (
    <>
      <FreeGoldPrereqBox items={data.freeGoldTechs} />
      <div className="ev-block">
        <h4 className="ev-block-title">代表单位与科技完整度</h4>
        <ul className="ev-list">
          {data.lines.map((line) => (
            <li key={`${line.id}-${line.zh}`}>
              <strong>{line.zh}</strong>
              {'：'}
              <EvidenceSummaryText text={line.summary} />
            </li>
          ))}
        </ul>
      </div>
      <div className="ev-block">
        <h4 className="ev-block-title">
          持有修道院科技（
          <span className="num nw">
            {data.ownedTechs.length}/{techTotal}
          </span>
          ）
        </h4>
        <div className="ev-pills">
          {data.ownedTechs.map((t) => (
            <span className="ev-pill is-owned" key={t}>
              {t}
            </span>
          ))}
        </div>
      </div>
      <div className="ev-block">
        <h4 className="ev-block-title">
          未拥有修道院科技（
          <span className="num nw">
            {data.missingTechs.length}/{techTotal}
          </span>
          ）
        </h4>
        {data.missingTechs.length ? (
          <div className="ev-pills">
            {data.missingTechs.map((t) => (
              <span className="ev-pill is-missing" key={t}>
                {t}
              </span>
            ))}
          </div>
        ) : (
          <p className="ev-neutral-note">
            <span className="num nw">{techTotal}</span> 项差异化修道院科技完整
          </p>
        )}
      </div>
      {data.bonuses.length > 0 && (
        <div className="ev-block">
          <h4 className="ev-block-title">生效宗教加成与独特科技</h4>
          <ul className="ev-list">
            {data.bonuses.map((b) => (
              <li key={b}>
                <NumWrappedText text={b} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <UnmodeledBox items={data.unmodeled} title="已生效未折算机制" />
    </>
  );
}

function EconomyBody({ data }: { data: EconomyAxisEvidence }) {
  const gatherTotal = data.gatherTotal ?? 11;
  return (
    <>
      <div className="ev-block">
        <h4 className="ev-block-title">已计入客观因子</h4>
        <ul className="ev-list">
          {data.factors.map((f) => (
            <li key={f}>
              <NumWrappedText text={f} />
            </li>
          ))}
        </ul>
      </div>
      <div className="ev-block">
        <h4 className={data.gaps.length ? 'ev-block-title is-gap' : 'ev-block-title'}>关键经济科技缺口</h4>
        {data.gaps.length ? (
          <ul className="ev-list">
            {data.gaps.map((g) => (
              <li key={g}>
                <NumWrappedText text={g} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="ev-neutral-note">
            <span className="num nw">{gatherTotal}</span> 项通用采集科技完整
          </p>
        )}
      </div>
      <UnmodeledBox items={data.unmodeled} title="已生效未折算特殊机制" />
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
  if (!fd) {
    return <span className={`ev-card-score ev-card-score-${side} num nw`}>{score.toFixed(1)} / 10</span>;
  }
  return (
    <span className="ev-card-score-group">
      <span className={`ev-card-score ev-card-score-${side} num nw`}>{score.toFixed(1)} / 10</span>
      <span className={`ev-card-delta num nw is-${fd.kind}`} aria-label={fd.ariaLabel}>
        {fd.text}
      </span>
    </span>
  );
}

function CivEvidenceCard({
  civ,
  side,
  axis,
  axisIndex,
  goldState,
  entry,
}: {
  civ: Civ;
  side: 'a' | 'b';
  axis: EvalAxisMeta;
  axisIndex: number;
  goldState: GoldState;
  entry: CivEvalEntry;
}) {
  const axisData = entry.axes[axis.key];
  return (
    <article className={`ev-card ev-card-${side}`} data-testid={`compare-ev-card-${axis.key}-${side}`}>
      <header className="ev-card-head">
        <span className="ev-card-civ">
          <CivIcon c={civ} />
          <strong>{civ.zh}</strong>
        </span>
        <CardScoreBadge status={axisData.status} score={axisData.score} side={side} goldState={goldState} delta={entry.deltas?.[axisIndex]} />
      </header>
      <div className="ev-card-body">
        {axis.key === 'monk' ? (
          <MonkBody data={entry.axes.monk} />
        ) : axis.key === 'economy' ? (
          <EconomyBody data={entry.axes.economy} />
        ) : (
          <MilitaryOrDefenseBody axis={axis} goldState={goldState} data={entry.axes[axis.key]} />
        )}
      </div>
    </article>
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
  return (
    <tr className="ev-row" id={panelId} data-testid={`compare-ev-${axis.key}`}>
      <td colSpan={3}>
        <div className="ev-grid">
          <CivEvidenceCard civ={a} side="a" axis={axis} axisIndex={axisIndex} goldState={goldState} entry={entryA} />
          <CivEvidenceCard civ={b} side="b" axis={axis} axisIndex={axisIndex} goldState={goldState} entry={entryB} />
        </div>
      </td>
    </tr>
  );
}
