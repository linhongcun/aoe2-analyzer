/**
 * Issue 1565: Expandable double-civ evidence cards for a single naval axis.
 * Highlights unique/regional warships with zero cross-axis double counting, displays
 * homonymous Lou Chuan (1948 vs 1750) qualifiers, renders the shield-badged Dock 45 / Harbor 1189
 * defense verification box, unmodeled naval mechanics box, and explicit empty-axis info boxes.
 */
import { Fragment } from 'react';
import type {
  NavalAxisMeta,
  NavalAxisStatus,
  NavalCivEvalEntry,
  NavalCombatAxisEvidence,
  NavalDefenseCheck,
  NavalWaterEcoAxisEvidence,
} from '../../../domain/civEvaluationTypes';
import type { Civ } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';

const NAVAL_PROJECTILES_FIELD_RE = /^每轮 ×\d+$/;
const CHAMPION_RANK_RE = /(全站\s*#\d+(?:\.\d+)?\/\d+(?:\.\d+)?)/g;

function NavalRankAwareText({ text }: { text: string }) {
  return (
    <>
      {text.split(CHAMPION_RANK_RE).map((part, index) =>
        index % 2 ? (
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

/** 证据摘要按「 / 」字段级分隔渲染，避免通用数字正则跨字段合并排名、发数与射程。 */
function NavalLineSummaryText({ text }: { text: string }) {
  return (
    <>
      {text.split(' / ').map((field, index) => (
        <Fragment key={`${index}:${field}`}>
          {index > 0 && ' / '}
          {NAVAL_PROJECTILES_FIELD_RE.test(field) ? <span className="num nw">{field}</span> : <NavalRankAwareText text={field} />}
        </Fragment>
      ))}
    </>
  );
}

function NavalEmptyAxisBox({ reason }: { reason: string }) {
  return (
    <div className="ev-empty-box">
      <Icon name="info" className="ic" />
      <p>
        <NumWrappedText text={reason} />
      </p>
    </div>
  );
}

function NavalUnmodeledBox({ items, title }: { items: readonly string[]; title: string }) {
  if (!items.length) return null;
  return (
    <div className="ev-unmodeled" data-testid="compare-ev-naval-unmodeled">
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

function DefenseCheckBox({ check }: { check: NavalDefenseCheck }) {
  return (
    <div className={`ev-defense-check${check.canShoot ? ' is-harbor' : ''}`} data-testid="compare-ev-defense-check">
      <div className="ev-defense-check-head">
        <span className={`ev-defense-pill${check.canShoot ? ' is-harbor' : ''}`}>
          <Icon name="shield" className="ic" />
          船坞 / 巨港防御核验
        </span>
        <span className="ev-section-label">{check.buildingZh}</span>
      </div>
      <p className="ev-defense-check-text">
        <NumWrappedText text={check.summary} />
      </p>
    </div>
  );
}

function NavalCombatBody({ data }: { data: NavalCombatAxisEvidence }) {
  if (data.status === 'age-locked' || data.status === 'missing-line') {
    const fallback =
      data.status === 'age-locked' ? '当前时代尚未解锁攻城舰船，进入帝王时代后方可建造。' : '本文明科技树不含爆破船线（爆破筏至重型爆破船）；本轴不计分。';
    return <NavalEmptyAxisBox reason={data.emptyReason ?? fallback} />;
  }
  const hasSpecialShip = data.lines.some((line) => line.unique || line.regional);
  return (
    <>
      <div className="ev-block">
        <h4 className="ev-block-title">代表舰种与满科技摘要</h4>
        <ul className="ev-list">
          {data.lines.map((line) => (
            <li key={`${line.id}-${line.zh}`}>
              <strong>{line.zh}</strong>
              {line.unique && <span className="ev-unique-tag">独特战船</span>}
              {line.regional && <span className="ev-regional-tag">区域战船</span>}
              {'：'}
              <NavalLineSummaryText text={line.summary} />
            </li>
          ))}
        </ul>
        {hasSpecialShip && <p className="ev-unique-note">独特与区域战船唯一归入本轴参与评估，不跨轴重复计分。</p>}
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
          <p className="ev-neutral-note">核心舰种与升级无主要缺口</p>
        )}
      </div>
      <NavalUnmodeledBox items={data.unmodeled} title="已生效未折算海战机制" />
    </>
  );
}

function WaterEcoBody({ data }: { data: NavalWaterEcoAxisEvidence }) {
  return (
    <>
      <DefenseCheckBox check={data.defenseCheck} />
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
        <h4 className={data.gaps.length ? 'ev-block-title is-gap' : 'ev-block-title'}>关键水域科技缺口</h4>
        {data.gaps.length ? (
          <ul className="ev-list">
            {data.gaps.map((g) => (
              <li key={g}>
                <NumWrappedText text={g} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="ev-neutral-note">当前时代核心船坞与海战科技完整</p>
        )}
      </div>
      <NavalUnmodeledBox items={data.unmodeled} title="已生效未折算水域机制" />
    </>
  );
}

function NavalCardScoreBadge({ status, score, side }: { status: NavalAxisStatus; score: number; side: 'a' | 'b' }) {
  if (status === 'age-locked') return <span className="ev-card-score is-empty">未解锁</span>;
  if (status === 'missing-line') return <span className="ev-card-score is-empty">无此舰种</span>;
  return <span className={`ev-card-score ev-card-score-${side} num nw`}>{score.toFixed(1)} / 10</span>;
}

function NavalCivEvidenceCard({ civ, side, axis, entry }: { civ: Civ; side: 'a' | 'b'; axis: NavalAxisMeta; entry: NavalCivEvalEntry }) {
  const axisData = entry.axes[axis.key];
  return (
    <article className={`ev-card ev-card-${side}`} data-testid={`compare-ev-card-${axis.key}-${side}`}>
      <header className="ev-card-head">
        <span className="ev-card-civ">
          <CivIcon c={civ} />
          <strong>{civ.zh}</strong>
        </span>
        <NavalCardScoreBadge status={axisData.status} score={axisData.score} side={side} />
      </header>
      <div className="ev-card-body">
        {axis.key === 'water_eco' ? <WaterEcoBody data={entry.axes.water_eco} /> : <NavalCombatBody data={entry.axes[axis.key]} />}
      </div>
    </article>
  );
}

export function CompareNavalEvidence({
  panelId,
  axis,
  a,
  b,
  entryA,
  entryB,
}: {
  panelId: string;
  axis: NavalAxisMeta;
  a: Civ;
  b: Civ;
  entryA: NavalCivEvalEntry;
  entryB: NavalCivEvalEntry;
}) {
  return (
    <tr className="ev-row" id={panelId} data-testid={`compare-ev-${axis.key}`}>
      <td colSpan={3}>
        <div className="ev-grid">
          <NavalCivEvidenceCard civ={a} side="a" axis={axis} entry={entryA} />
          <NavalCivEvidenceCard civ={b} side="b" axis={axis} entry={entryB} />
        </div>
      </td>
    </tr>
  );
}
