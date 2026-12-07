/**
 * Issue 1565: Expandable double-civ evidence cards for a single naval axis.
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
import { EvidenceBlock, EvidenceEmptyBox, EvidenceUnmodeledBox, RegexNumText } from '../../../shared/ui/EvidenceDisclosure';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { CompareEvidenceCard, CompareEvidenceRow } from './CompareBoardShared';

const NAVAL_PROJECTILES_FIELD_RE = /^每轮 ×\d+$/;
const CHAMPION_RANK_RE = /(全站\s*#\d+(?:\.\d+)?\/\d+(?:\.\d+)?)/g;

/** 证据摘要按「 / 」字段级分隔渲染，避免通用数字正则跨字段合并排名、发数与射程。 */
function NavalLineSummaryText({ text }: { text: string }) {
  return (
    <>
      {text.split(' / ').map((field, index) => (
        <Fragment key={`${index}:${field}`}>
          {index > 0 && ' / '}
          {NAVAL_PROJECTILES_FIELD_RE.test(field) ? <span className="num nw">{field}</span> : <RegexNumText text={field} pattern={CHAMPION_RANK_RE} />}
        </Fragment>
      ))}
    </>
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
    return <EvidenceEmptyBox reason={data.emptyReason ?? fallback} />;
  }
  const hasSpecialShip = data.lines.some((line) => line.unique || line.regional);
  return (
    <>
      <EvidenceBlock title="代表舰种与满科技摘要">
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
      </EvidenceBlock>
      {data.bonuses.length > 0 && <EvidenceBlock title="生效加成与关键科技" items={data.bonuses} />}
      <EvidenceBlock title="关键缺口" isGap={data.gaps.length > 0} items={data.gaps} emptyText="核心舰种与升级无主要缺口" />
      <EvidenceUnmodeledBox items={data.unmodeled} title="已生效未折算海战机制" testId="compare-ev-naval-unmodeled" />
    </>
  );
}

function WaterEcoBody({ data }: { data: NavalWaterEcoAxisEvidence }) {
  return (
    <>
      <DefenseCheckBox check={data.defenseCheck} />
      <EvidenceBlock title="已计入客观因子" items={data.factors} />
      <EvidenceBlock title="关键水域科技缺口" isGap={data.gaps.length > 0} items={data.gaps} emptyText="当前时代核心船坞与海战科技完整" />
      <EvidenceUnmodeledBox items={data.unmodeled} title="已生效未折算水域机制" testId="compare-ev-naval-unmodeled" />
    </>
  );
}

function NavalCardScoreBadge({ status, score, side }: { status: NavalAxisStatus; score: number; side: 'a' | 'b' }) {
  if (status === 'age-locked') return <span className="ev-card-score is-empty">未解锁</span>;
  if (status === 'missing-line') return <span className="ev-card-score is-empty">无此舰种</span>;
  return <span className={`ev-card-score ev-card-score-${side} num nw`}>{score.toFixed(1)} / 10</span>;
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
  const renderCard = (civ: Civ, side: 'a' | 'b', entry: NavalCivEvalEntry) => {
    const axisData = entry.axes[axis.key];
    return (
      <CompareEvidenceCard civ={civ} side={side} axisKey={axis.key} badge={<NavalCardScoreBadge status={axisData.status} score={axisData.score} side={side} />}>
        {axis.key === 'water_eco' ? <WaterEcoBody data={entry.axes.water_eco} /> : <NavalCombatBody data={entry.axes[axis.key]} />}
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
