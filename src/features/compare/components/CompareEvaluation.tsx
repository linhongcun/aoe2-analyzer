/**
 * Issue 1563: Objective 7-axis land capability evaluation section for #/compare.
 * Supports lazy loading skeleton, retryable error fallback, and pure SSR rendering via initialData.
 */
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCivEvaluation } from '../../../data/civEvaluation';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { LAND_AXES, type CivEvaluationData, type CivEvaluationRubric, type LandAxisKey } from '../../../domain/civEvaluationTypes';
import type { Civ } from '../../../domain/types';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { RatingHelp } from '../../../shared/ui/RatingHelp';
import { Radar } from '../../../shared/ui/widgets';
import { CompareEvidence } from './CompareEvidence';
import { CompareRubric } from './CompareRubric';
import './compare-evidence.css';

function fallbackRubric(patch: string): CivEvaluationRubric {
  return {
    version: patch,
    date: '2026-10-28',
    summary: `基于 DE ${patch} 游戏数据自动派生，0–10 模型指数不是胜率或精确战力；本区评估陆战 7 维，海战另见独立海战视图。`,
    cards: [
      {
        title: '1. 数据来源与非胜率声明',
        body: `基于本站当前 DE ${patch} 游戏数据确定性派生，输出 0–10 一位小数模型指数，仅反映满科技面板与体系完整度，不代表对局胜率或精确战力。`,
      },
      {
        title: '2. 陆海解耦边界',
        body: '本区仅评估陆战 7 维（骑兵、远程、步兵、攻城、僧侣、防御、经济）；船坞与战船能力在独立海战评估视图另行提供，不混入陆战雷达。',
      },
      {
        title: '3. 军事 4 轴聚合规则',
        body: '候选池排除零造价限量召唤兵种（如库曼雇佣兵）；以最强可用支线满科技分位主导上限（80%），辅以可用支线覆盖度与关键升级完整度修正（20%）。',
      },
      {
        title: '4. 僧侣 / 防御 / 经济口径',
        body: '僧侣轴中性呈现 10 项差异化修道院科技清单与属性（不把缺异教/信念标为大后期弱点）；防御轴涵盖满科技通用与特色防御建筑；经济轴采用多因子结构化评估，明确区分「已计入客观因子」与「已生效未折算特殊机制」。',
      },
    ],
  };
}

function scoreClass(own: number, other: number, side: 'a' | 'b') {
  const ownR = Math.round(own * 10);
  const otherR = Math.round(other * 10);
  return `compare-score num nw${ownR > otherR ? ` compare-higher compare-higher-${side}` : ''}`;
}

function EvalCivHead({ civ, side }: { civ: Civ; side: 'a' | 'b' }) {
  return (
    <th className={side === 'a' ? 'compare-side-a' : 'compare-side-b'}>
      <Link className="ctx-civ-link compare-civ-link" to={`/civ/${civ.en}`}>
        <CivIcon c={civ} />
        <span>{civ.zh}</span>
      </Link>
    </th>
  );
}

/** Pure presentational board (compatible with SSR renderToStaticMarkup when data is preloaded). */
export function CompareEvaluationBoard({ a, b, data }: { a: Civ; b: Civ; data: CivEvaluationData }) {
  const [expanded, setExpanded] = useState<Partial<Record<LandAxisKey, boolean>>>({});
  const entryA = data.civs[a.en];
  const entryB = data.civs[b.en];
  if (!entryA || !entryB) return null;

  const toggleAxis = (key: LandAxisKey) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="compare-board">
      <section className="compare-scores" aria-labelledby="compare-scores-title">
        <div className="compare-scores-head">
          <h3 id="compare-scores-title">
            陆战 <span className="num nw">7</span> 维能力对照
          </h3>
          <span className="compare-scores-hint">点击任一维度展开双文明客观证据</span>
        </div>
        <table id="ctab">
          <tbody>
            <tr>
              <th>维度</th>
              <EvalCivHead civ={a} side="a" />
              <EvalCivHead civ={b} side="b" />
            </tr>
            {data.axes.map((axis, index) => {
              const sa = entryA.scores[index] ?? 0;
              const sb = entryB.scores[index] ?? 0;
              const isOpen = !!expanded[axis.key];
              const panelId = `compare-ev-panel-${axis.key}`;
              return (
                <Fragment key={axis.key}>
                  <tr data-axis={axis.key} className={isOpen ? 'is-expanded' : undefined}>
                    <td>
                      <button type="button" className="compare-axis-btn" aria-expanded={isOpen} aria-controls={panelId} onClick={() => toggleAxis(axis.key)}>
                        <span className="compare-axis-name">{axis.zh}</span>
                        <span className="compare-axis-toggle">
                          <span className="compare-axis-toggle-text">{isOpen ? '收起' : '证据'}</span>
                          <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
                        </span>
                      </button>
                    </td>
                    <td className="compare-score-cell">
                      <span className={scoreClass(sa, sb, 'a')}>{sa.toFixed(1)}</span>
                    </td>
                    <td className="compare-score-cell">
                      <span className={scoreClass(sb, sa, 'b')}>{sb.toFixed(1)}</span>
                    </td>
                  </tr>
                  {isOpen && <CompareEvidence panelId={panelId} axis={axis} a={a} b={b} entryA={entryA} entryB={entryB} />}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>
      <div className="compare-radar">
        <h3 className="compare-radar-title">
          陆战 <span className="num nw">7</span> 轴雷达
        </h3>
        <Radar
          id="crd"
          axes={data.axes.map((axis) => axis.zh)}
          series={[
            { label: a.zh, values: entryA.scores },
            { label: b.zh, values: entryB.scores },
          ]}
          label="陆战 7 轴客观能力模型指数雷达，不是胜率或精确战力"
        />
        <p className="compare-legend" data-testid="compare-legend">
          <span>
            <span className="compare-swatch compare-swatch-a" aria-hidden="true" />
            琥珀 = 文明 A「{a.zh}」
          </span>
          <span>
            <span className="compare-swatch compare-swatch-b" aria-hidden="true" />
            蓝色 = 文明 B「{b.zh}」
          </span>
        </p>
        <p className="compare-radar-note">
          陆战 <span className="num nw">7</span> 维模型指数（<span className="num nw">0–10</span>）· 海战另见独立海战视图
        </p>
      </div>
    </div>
  );
}

function EvaluationSkeleton({ patch }: { patch: string }) {
  return (
    <div className="compare-eval-loading" role="status" aria-live="polite" data-testid="compare-eval-loading">
      <div className="compare-eval-status-bar">
        <Icon name="database" className="ic" />
        <span>
          正在加载 DE <span className="num nw">{patch}</span> 客观能力评估数据…
        </span>
      </div>
      <div className="compare-board compare-board-skeleton" aria-hidden="true">
        <div className="compare-scores compare-skeleton-box">
          <div className="compare-skeleton-line is-head" />
          {LAND_AXES.map((axis) => (
            <div className="compare-skeleton-row" key={axis.key}>
              <span className="compare-skeleton-bar is-label" />
              <span className="compare-skeleton-bar is-val" />
              <span className="compare-skeleton-bar is-val" />
            </div>
          ))}
        </div>
        <div className="compare-radar compare-skeleton-box">
          <div className="compare-skeleton-line is-head" />
          <div className="compare-skeleton-radar" />
        </div>
      </div>
      <p className="compare-skeleton-hint">独立数据分包按需加载中，不阻塞上方资料对照与下方位置参考</p>
    </div>
  );
}

function EvaluationError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="compare-eval-error" role="alert" data-testid="compare-eval-error">
      <div className="compare-eval-error-main">
        <Icon name="circle-alert" className="ic compare-eval-error-icon" />
        <div>
          <h3>客观能力评估数据加载失败</h3>
          <p>客观能力评估数据加载失败，请检查网络后重试。上方文明资料对照、参考开局与下方团战位置参考不受影响。</p>
        </div>
      </div>
      <button type="button" className="compare-retry-btn" onClick={onRetry}>
        <Icon name="rotate-ccw" className="ic" />
        重新加载评估数据
      </button>
    </div>
  );
}

export function CompareEvaluation({ a, b, initialData }: { a: Civ; b: Civ; initialData?: CivEvaluationData }) {
  const { data, error, retry } = useCivEvaluation(initialData);
  const [basisOpen, setBasisOpen] = useState(false);
  const patch = data?.meta.patch ?? String(DATA_SOURCES.patch?.build ?? '');
  const rubric = data?.rubric ?? fallbackRubric(patch);

  return (
    <section className="compare-eval" id="compare-eval" aria-labelledby="compare-eval-title">
      <div className="compare-eval-head ratehead">
        <h2 id="compare-eval-title" className="compare-section-title">
          客观能力评估（陆战 <span className="num nw">7</span> 维）
        </h2>
        <span className="compare-data-badge">
          <Icon name="database" className="ic" />
          DE <span className="num nw">{patch}</span> 数据派生
        </span>
        <RatingHelp patch={patch} />
      </div>
      <div className="compare-basis" data-testid="compare-rating-basis">
        <div className="compare-basis-bar">
          <p className="compare-summary" data-testid="compare-rating-summary">
            基于 DE <span className="num nw">{patch}</span> 游戏数据自动派生，<span className="num nw">0–10</span> 模型指数不是胜率或精确战力；本区评估陆战{' '}
            <span className="num nw">7</span> 维，海战另见独立海战视图。
          </p>
          <button
            type="button"
            className="compare-basis-toggle"
            aria-expanded={basisOpen}
            aria-controls="compare-basis-full"
            onClick={() => setBasisOpen((open) => !open)}
          >
            <span>{basisOpen ? '收起完整计算口径' : '查看完整计算口径'}</span>
            <Icon name={basisOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
          </button>
        </div>
        {basisOpen && <CompareRubric rubric={rubric} civCount={data?.meta.civCount ?? 56} />}
      </div>
      {error && !data ? <EvaluationError onRetry={retry} /> : data ? <CompareEvaluationBoard a={a} b={b} data={data} /> : <EvaluationSkeleton patch={patch} />}
    </section>
  );
}
