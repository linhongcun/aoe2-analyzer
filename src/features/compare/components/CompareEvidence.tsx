/**
 * Issue 1563: Expandable side-by-side / stacked evidence details row for a single land axis.
 * Renders 3 distinct structures: Military/Defense (4 sections), Monk (neutral 3 sections),
 * and Economy (3 sections: counted factors, tech gaps, unmodeled special mechanisms).
 */
import type {
  CivEvalEntry,
  DefenseAxisEvidence,
  EconomyAxisEvidence,
  EvalAxisMeta,
  MilitaryAxisEvidence,
  MonkAxisEvidence,
} from '../../../domain/civEvaluationTypes';
import type { Civ } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';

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

function MilitaryOrDefenseBody({ axis, data }: { axis: EvalAxisMeta; data: MilitaryAxisEvidence | DefenseAxisEvidence }) {
  if (data.status === 'none' || data.status === 'no-free-unit') {
    const emptyText = data.gaps[0] ?? (axis.key === 'cavalry' ? '本文明无可用骑兵支线' : '本文明无可用本维支线');
    return <p className="ev-empty">{emptyText}</p>;
  }
  return (
    <>
      <div className="ev-block">
        <h4 className="ev-block-title">代表支线与满科技摘要</h4>
        <ul className="ev-list">
          {data.lines.map((line) => (
            <li key={`${line.id}-${line.zh}`}>
              <strong>{line.zh}</strong>
              {line.regional && <span className="ev-regional-tag">区域兵种</span>}
              {'：'}
              <NumWrappedText text={line.summary} />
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
  return (
    <>
      <div className="ev-block">
        <h4 className="ev-block-title">代表单位与科技完整度</h4>
        <ul className="ev-list">
          {data.lines.map((line) => (
            <li key={`${line.id}-${line.zh}`}>
              <strong>{line.zh}</strong>
              {'：'}
              <NumWrappedText text={line.summary} />
            </li>
          ))}
        </ul>
      </div>
      <div className="ev-block">
        <h4 className="ev-block-title">
          持有修道院科技（<span className="num nw">{data.ownedTechs.length}/10</span>）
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
          未拥有修道院科技（<span className="num nw">{data.missingTechs.length}/10</span>）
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
          <p className="ev-neutral-note">10 项差异化修道院科技完整</p>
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
            <span className="num nw">11</span> 项通用采集科技完整
          </p>
        )}
      </div>
      <UnmodeledBox items={data.unmodeled} title="已生效未折算特殊机制" />
    </>
  );
}

function CivEvidenceCard({ civ, side, axis, entry }: { civ: Civ; side: 'a' | 'b'; axis: EvalAxisMeta; entry: CivEvalEntry }) {
  const axisData = entry.axes[axis.key];
  return (
    <article className={`ev-card ev-card-${side}`} data-testid={`compare-ev-card-${axis.key}-${side}`}>
      <header className="ev-card-head">
        <span className="ev-card-civ">
          <CivIcon c={civ} />
          <strong>{civ.zh}</strong>
        </span>
        <span className={`ev-card-score ev-card-score-${side} num nw`}>{axisData.score.toFixed(1)} / 10</span>
      </header>
      <div className="ev-card-body">
        {axis.key === 'monk' ? (
          <MonkBody data={entry.axes.monk} />
        ) : axis.key === 'economy' ? (
          <EconomyBody data={entry.axes.economy} />
        ) : (
          <MilitaryOrDefenseBody axis={axis} data={entry.axes[axis.key]} />
        )}
      </div>
    </article>
  );
}

export function CompareEvidence({
  panelId,
  axis,
  a,
  b,
  entryA,
  entryB,
}: {
  panelId: string;
  axis: EvalAxisMeta;
  a: Civ;
  b: Civ;
  entryA: CivEvalEntry;
  entryB: CivEvalEntry;
}) {
  return (
    <tr className="ev-row" id={panelId} data-testid={`compare-ev-${axis.key}`}>
      <td colSpan={3}>
        <div className="ev-grid">
          <CivEvidenceCard civ={a} side="a" axis={axis} entry={entryA} />
          <CivEvidenceCard civ={b} side="b" axis={axis} entry={entryB} />
        </div>
      </td>
    </tr>
  );
}
