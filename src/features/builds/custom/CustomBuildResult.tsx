import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { civByEn, type Core } from '../../../data';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import type { CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { TimelineChart } from '../TimelineChart';
import { TimelineSteps } from '../TimelineSteps';
import { buildView, mmss, rangeText, summaryText } from '../timelineModel';
import '../timeline.css';
import { customBuildShareUrl, type CustomBuildDraft } from './customBuildCodec';
import { targetAgeTiming, type BaselineRecommendations, type PlannerContext } from './plannerAdapter';
import { CustomBuildOverrides } from './CustomBuildOverrides';
import type { CustomBuildOverrides as Overrides } from '../../../domain/customBuildPlanner';

const RES4 = ['food', 'wood', 'gold', 'stone'] as const;
const fmt = (t: number | null) => (t === null ? '不适用' : `约 ${mmss(t)}`);

/** 实算结果、异常诊断、四格摘要、条件石料轨与步骤明细。 */
export function CustomBuildResult({
  draft,
  result,
  recommendations,
  shareQuery,
  core,
  ctx,
  hasInvalidSplitInput,
  updateOverrides,
  resetOverrides,
  markSplitInvalid,
  setStep,
  onEdit,
}: {
  draft: CustomBuildDraft;
  result: CustomBuildPlanResult;
  recommendations: BaselineRecommendations;
  shareQuery: string;
  core: Core;
  ctx: PlannerContext;
  hasInvalidSplitInput: boolean;
  updateOverrides: (patch: Partial<Overrides>) => void;
  resetOverrides: () => void;
  markSplitInvalid: (phase: string, message: string | null) => void;
  setStep: (step: number | null) => void;
  onEdit: () => void;
}) {
  const timeline = result.timeline ?? null;
  const order = result.order ?? result.bestAttempt?.order ?? null;
  const unitNames = useMemo(() => Object.fromEntries(core.units.map((u) => [String(u.id), u.zh])), [core]);
  const v = useMemo(() => (timeline ? buildView(timeline, (id) => unitNames[id] ?? id) : null), [timeline, unitNames]);
  const [showAssume, setShowAssume] = useState(false);
  const blocked = result.status !== 'feasible' || hasInvalidSplitInput;
  const share = useShareLink({ stateKey: shareQuery, maxLength: 1000, successMessage: '链接已复制' });
  useEffect(() => {
    if (!share.copied) return;
    const timer = setTimeout(share.reset, 2000);
    return () => clearTimeout(timer);
  }, [share.copied, share.reset]);
  const copy = () => {
    if (!blocked) void share.copy(customBuildShareUrl(shareQuery, document.baseURI));
  };
  const goal = result.goal as { targetAge: 2 | 3; civ: string };
  const targetZh = AGE_SHORT_ZH[goal.targetAge]!;
  const timing = targetAgeTiming(result);
  const ageView = v?.ages.find((x) => x.age === (goal.targetAge === 2 ? 'feudal' : 'castle'));
  const milestone = result.milestones;
  const heavyEvents = (result.trace?.buildingEvents ?? []).filter((x) => [82, 109, 1251].includes(x.building));
  const builders = heavyEvents[0]?.builders ?? 0;
  const buildSeconds = heavyEvents[0] ? Math.round(heavyEvents[0].doneAt - heavyEvents[0].startedAt) : 0;
  const firstMilitary = draft.militaryProduction[0];
  const firstUnitZh = firstMilitary ? (core.unitById[firstMilitary.unitId]?.zh ?? '兵种') : '兵种';
  const sumT = v ? summaryText(v.top, targetZh) : { main: '没有卡点', sub: '' };
  const civ = civByEn(goal.civ);
  const degraded = result.civSupport && !result.civSupport.supported;
  const bonusCount = timeline?.bonusVillagerEvents?.reduce((s, x) => s + x.count, 0) ?? 0;

  const jump = (index: number) => {
    setStep(index);
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-step="${index}"] .tl-step`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  };
  const roam = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number, chart = false) => {
    if (!order) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setStep(null);
      return;
    }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(order.steps.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
    document.querySelector<HTMLButtonElement>(chart ? `[data-node="${next}"]` : `[data-step="${next}"] .tl-step`)?.focus();
  };
  const nodeLabel = (i: number) => (timeline ? `第 ${i + 1} 步，约 ${mmss(timeline.steps[i]?.startAt ?? 0)}` : `第 ${i + 1} 步`);
  const shareDescribed = blocked ? 'cbo-share-disabled-note' : undefined;

  return (
    <section className="cbo-result" aria-labelledby="cbo-result-heading">
      <header className="cbo-result-head">
        <div>
          <h3 id="cbo-result-heading" tabIndex={-1}>
            {civ?.zh ?? '通用'} · {targetZh}自定义开局
          </h3>
          <p className="note num nw">数据 DE {__DATA_SOURCES__.patch.build} · 走距 {draft.dist} 格 · {draft.deer} 鹿 · 自动造房 {draft.house ? '开' : '关'}</p>
        </div>
        <span className={`cbo-status ${result.status === 'feasible' ? 'is-good' : 'is-bad'}`}>{result.status === 'feasible' ? '实算可行' : '未通过可行性门槛'}</span>
        <div className="cbo-actions">
          <button type="button" onClick={onEdit}>修改目标</button>
          <button type="button" className="cbo-copy" disabled={blocked} aria-describedby={shareDescribed} onClick={copy}>
            <Icon name="copy" /> 复制链接
          </button>
        </div>
      </header>
      {blocked && <p id="cbo-share-disabled-note" className="note">当前方案阻断不可行，修正约束后可复制分享链接。</p>}
      {share.status && <p {...share.statusProps} className="cbo-share-status">{share.status}</p>}
      {share.manualLink && <textarea aria-label="手动复制开局链接" readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />}

      {degraded && (
        <div className="cbo-banner is-warn" role="status">
          <Icon name="triangle-alert" />
          <span>
            {(civ?.zh ?? goal.civ) + '部分经济机制未计入模拟（按通用经济估算）。未计入：' + result.civSupport!.reasons.join('；') + '。仍成立：' + result.civSupport!.stillValidNotes.join('；')}
          </span>
        </div>
      )}
      {result.status !== 'feasible' && (
        <div className="cbo-banner is-alert" role="alert">
          <Icon name="circle-alert" />
          <div>
            <strong>{result.status === 'invalid_goal' ? '当前目标配置存在冲突，无法求解' : `当前约束下无法生成可行开局（已尝试 ${result.iterations} 轮收敛）`}</strong>
            <p>用户微调锁定的参数不会被静默覆盖；请放宽约束或恢复引擎推荐值。</p>
            <ul>
              {(result.errors.length ? result.errors.map((x) => x.messageZh) : result.blockers.map((x) => `${x.reasonZh} ${x.suggestionZh}`)).slice(0, 5).map((x) => <li key={x}>{x}</li>)}
            </ul>
            <button type="button" onClick={onEdit}>返回修改目标</button>
            <button type="button" onClick={resetOverrides}>恢复引擎推荐值</button>
          </div>
        </div>
      )}

      {v && timeline && order && (
        <>
          {result.status !== 'feasible' && <p className="cbo-best-attempt">未通过可行性门槛（仅供排查卡点）</p>}
          <div className="cbo-summary-grid">
            <section>
              <h4>到达{targetZh}</h4>
              <strong className="num nw">{fmt(timing.at)}</strong>
              {ageView && rangeText(ageView.reachAt, ageView.errSec) && <span className="num nw">误差带 {rangeText(ageView.reachAt, ageView.errSec)}</span>}
              <span className="num nw">点{targetZh} {timing.pop?.villagers ?? '?'} 村民</span>
              <span className="num nw">总人口 {timing.pop?.totalPop ?? '?'}（含 1 斥候）</span>
            </section>
            <section>
              <h4>落地里程碑</h4>
              <span className="num nw">备齐开工 {fmt(milestone?.milestonesStartedAt ?? null)}</span>
              <span className="num nw">{builders ? `${builders} 民施工竣工（${buildSeconds} 秒）${fmt(milestone?.milestonesCompletedAt ?? null)}` : '不适用'}</span>
              <span className="num nw">{firstMilitary ? `首${firstUnitZh}与连续 3 批 ${fmt(milestone?.firstUnitDoneAt ?? null)}` : '不适用'}</span>
            </section>
            <section>
              <h4>主要卡点与闲置</h4>
              {v.top ? <button type="button" className="tl-jump" onClick={() => jump(v.top!.step)}>{sumT.main}<small>{sumT.sub}</small></button> : <strong>没有卡点</strong>}
              <span className="num nw">城镇中心总闲置 约 {mmss(v.tcIdleTotal)}</span>
              {bonusCount > 0 && <span className="num nw">时代赠村 +{bonusCount} 村民</span>}
            </section>
            <section>
              <h4>落地稳态分民核对</h4>
              <span className="num nw">目标稳态 {RES4.map((r) => result.steadyState?.requiredVillagersCeil[r] ?? 0).join('/')}</span>
              <span className="num nw">末步实算 {RES4.map((r) => result.steadyState?.landingVillagers[r] ?? 0).join('/')}</span>
              <span className={`cbo-status ${result.steadyState?.coversSteadySpend ? 'is-good' : 'is-bad'}`}>{result.steadyState?.coversSteadySpend ? '已接轨' : '存在缺口'}</span>
            </section>
          </div>
          {result.feasibilityNotes.length > 0 && (
            <ol className="cbo-turning">
              {result.feasibilityNotes.slice(0, 3).map((x) => <li key={x}>{x}</li>)}
            </ol>
          )}
          <CustomBuildOverrides draft={draft} result={result} recommendations={recommendations} ctx={ctx} core={core} updateOverrides={updateOverrides} resetOverrides={resetOverrides} markSplitInvalid={markSplitInvalid} />
          <TimelineChart v={v} tl={timeline} selectedStep={draft.step} showAssume={showAssume} setShowAssume={setShowAssume} chartMode="custom" />
          <TimelineSteps
            bo={order}
            tl={timeline}
            v={v}
            q={{ bo: null, civ: draft.civ, dist: draft.dist, house: draft.house, step: draft.step, variant: null }}
            noHouses={timeline.noHouses}
            noNeedZh="匈奴不需要"
            hint={null}
            hideHint={() => undefined}
            nodeLabel={nodeLabel}
            roam={roam}
            jump={jump}
            set={(key, value) => key === 'step' && setStep(value === null ? null : Number(value) - 1)}
          />
          <p className="cbo-provenance">目标导向求解引擎实时推算 · 数据版本 DE {__DATA_SOURCES__.patch.build} · 含自然食物腐损与多人施工模型假设。同一构建与同一数据版本下，分享链接可完整重现当前配置与实算时间线；跨补丁不承诺秒数一致。</p>
          <div className="cbo-mobile-actions">
            <button type="button" onClick={onEdit}>改目标</button>
            <button type="button" disabled={blocked} aria-describedby={shareDescribed} onClick={copy}><Icon name="copy" /> 复制链接</button>
          </div>
        </>
      )}
    </section>
  );
}
