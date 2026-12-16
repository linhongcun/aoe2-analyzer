import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  MARKET_DATA,
  calculateMarket,
  decodeMarket,
  defaultMarketConfig,
  encodeMarket,
  marketErrors,
  type MarketConfig,
  type MarketPlan,
} from '../../domain/market';
import { CalcDock } from '../../shared/ui/CalcDock';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ManualShareLink, ToolFooter, ToolGrid, hashShareUrl, useMediaQuery } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { MarketComparison } from './MarketComparison';
import { MarketEditor } from './MarketEditor';
import { MarketPlanResult } from './MarketPlanResult';
import {
  areMarketPlansEqual,
  copyHint,
  createMarketUndoSnapshot,
  feedbackCopy,
  isDefaultMarketConfig,
  marketFirstErrorId,
  marketUndoTransition,
  withinFocusViewport,
  planKey,
  planLetter,
  type MarketUndoFeedback,
} from './marketView';
import { useMarketResultJump } from './useMarketResultJump';
import './market.css';
import './market-undo.css';

function focusElement(id: string, block: ScrollLogicalPosition = 'center', fallbackId?: string, scrollId?: string) {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const direct = document.getElementById(id);
      const fallback = fallbackId ? document.getElementById(fallbackId) : null;
      const element = direct ?? fallback ?? document.querySelector<HTMLElement>(`[aria-label="${id}"]`);
      if (!element) return;
      const scrollElement = (scrollId ? document.getElementById(scrollId) : null) ?? element;
      if (!withinFocusViewport(scrollElement)) scrollElement.scrollIntoView({ block });
      element.focus({ preventScroll: true });
      requestAnimationFrame(() => {
        if (document.activeElement !== element) return;
        if (withinFocusViewport(scrollElement)) return;
        scrollElement.scrollIntoView({ block: 'center' });
        element.focus({ preventScroll: true });
      });
    });
  });
}

function useStickyWhenFits<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [fits, setFits] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setFits(window.innerWidth > 900 && element.getBoundingClientRect().height + 104 <= window.innerHeight);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return [ref, fits] as const;
}

function clonePlan(plan: MarketPlan): MarketPlan {
  return structuredClone(plan);
}

function MarketCopyTools({
  active,
  plans,
  invalid,
  feedback,
  onOverwrite,
  onUndo,
  onDismiss,
}: {
  active: 0 | 1;
  plans: MarketConfig['plans'];
  invalid: readonly [boolean, boolean];
  feedback: MarketUndoFeedback | null;
  onOverwrite: (source: 0 | 1) => void;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const same = areMarketPlansEqual(plans[0], plans[1]);
  const hint = copyHint(same, invalid);
  const copy = feedback ? feedbackCopy(feedback, active) : null;
  return (
    <div className="market-copy-tools">
      <div className={`market-copy-row${same ? ' is-same' : ''}`} role="group" aria-label="覆盖方案">
        {([0, 1] as const).map((source) => {
          const target = source === 0 ? 1 : 0;
          const keep = active === source;
          const noteId = `market-copy-${planKey(source)}-note`;
          const disabledByState = same || invalid[source];
          const describedBy = [!same ? noteId : '', hint && disabledByState ? 'market-copy-hint' : ''].filter(Boolean).join(' ') || undefined;
          return (
            <div className="market-copy-option" key={source}>
              <button
                type="button"
                className={`btn market-copy-button ${keep ? 'is-keep' : 'is-replace'}`}
                disabled={same || invalid[source]}
                aria-describedby={describedBy}
                onClick={() => onOverwrite(source)}
              >
                <Icon name={source === 0 ? 'arrow-right' : 'arrow-left'} />
                <span>
                  用 {planLetter(source)} 覆盖 {planLetter(target)}
                </span>
              </button>
              {!same && (
                <span id={noteId} className={`market-copy-direction ${keep ? 'is-keep' : 'is-replace'}`}>
                  {keep ? '保留当前案' : '替换当前案'}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {hint && (
        <p id="market-copy-hint" className={`market-copy-hint${invalid[0] || invalid[1] ? ' is-error' : ''}`}>
          <Icon name="info" />
          <span>{hint}</span>
        </p>
      )}
      <div id="market-feedback" className={`market-feedback${feedback ? ' is-visible' : ' is-empty'}`}>
        <div id="market-feedback-text" className="market-feedback-text" role="status" aria-live="polite" aria-atomic="true" tabIndex={-1}>
          {copy && (
            <>
              <strong>{copy.primary}</strong>
              <span>{copy.secondary}</span>
            </>
          )}
        </div>
        {feedback?.status === 'action' && (
          <div className="market-feedback-actions">
            <button id="market-undo" type="button" className="market-undo-button" onClick={onUndo}>
              <Icon name="rotate-ccw" />
              {feedback.action.type === 'reset' ? '撤销重置' : '撤销覆盖'}
            </button>
            <button id="market-dismiss" type="button" className="market-dismiss-button" onClick={onDismiss}>
              关闭
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const marketSearch = (config: MarketConfig) => '?' + encodeMarket(config);

export default function Market() {
  const location = useLocation();
  const navigate = useNavigate();
  const decoded = useMemo(() => decodeMarket(location.search), [location.search]);
  const config = decoded.config;
  const results = config.plans.map(calculateMarket);
  const locked = decoded.errors.length > 0;
  const [active, setActive] = useState<0 | 1>(0);
  const [lastFields, setLastFields] = useState<Record<0 | 1, string>>({ 0: 'market-civ-a', 1: 'market-civ-b' });
  const [baseOpen, setBaseOpen] = useState<Record<0 | 1, boolean>>({ 0: false, 1: false });
  const [announcement, setAnnouncement] = useState('');
  const [undoFeedback, setUndoFeedback] = useState<MarketUndoFeedback | null>(null);
  const [observedSearch, setObservedSearch] = useState(location.search);
  if (observedSearch !== location.search) {
    setObservedSearch(location.search);
    if (undoFeedback && undoFeedback.expectedSearch !== location.search) {
      setUndoFeedback((current) => marketUndoTransition(current, { type: 'external' }));
    }
  }
  const narrow = useMediaQuery('(max-width: 900px)');
  const [sideRef, sideSticky] = useStickyWhenFits<HTMLDivElement>();
  const comparisonOrder = narrow ? [active, active === 0 ? 1 : 0] : [0, 1];
  const {
    copy,
    status,
    manualLink,
    reset: resetShare,
  } = useShareLink({
    stateKey: location.search,
    successMessage: '方案链接已复制，包含两份方案、库存与交易顺序。',
    failureMessage: '自动复制失败，请手动复制下方链接。',
    invalidMessage: '两案待修正，暂不能复制两份方案链接。',
  });

  useEffect(() => {
    if (!manualLink) return;
    const frame = requestAnimationFrame(() => {
      const textarea = document.querySelector<HTMLTextAreaElement>('.market-manual textarea');
      textarea?.focus();
      textarea?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [manualLink]);

  const write = (next: MarketConfig) => {
    resetShare();
    navigate({ pathname: '/market', search: marketSearch(next) }, { replace: true });
  };
  const updatePlan = (index: 0 | 1, next: MarketPlan) => {
    setUndoFeedback((current) => marketUndoTransition(current, { type: 'edit' }));
    write({ plans: config.plans.map((plan, planIndex) => (planIndex === index ? next : plan)) as MarketConfig['plans'] });
  };
  const activePlan = config.plans[active]!;
  const visibleUndoFeedback = undoFeedback?.expectedSearch === location.search && undoFeedback.startKey !== location.key ? undoFeedback : null;
  const markField = (index: 0 | 1, id: string) => setLastFields((current) => ({ ...current, [index]: id }));
  const openIfBaseField = (index: 0 | 1, id: string) => {
    if (id.startsWith(`market-base-${planKey(index)}`)) setBaseOpen((current) => ({ ...current, [index]: true }));
  };
  const focusPlanField = (index: 0 | 1, id = lastFields[index]) => {
    setActive(index);
    openIfBaseField(index, id);
    focusElement(id, 'center', `market-civ-${planKey(index)}`);
  };
  const focusFirstError = (index: 0 | 1) => {
    const first = marketFirstErrorId(results[index]!.errors, index, config.plans[index]!);
    focusPlanField(index, first);
  };
  const snapshotBefore = (action: Parameters<typeof createMarketUndoSnapshot>[0]['action'], next: MarketConfig) =>
    createMarketUndoSnapshot({
      action,
      config,
      active,
      baseOpen,
      lastFields,
      expectedSearch: marketSearch(next),
      startKey: location.key,
    });
  const resetAll = () => {
    const next = defaultMarketConfig();
    const makeUndo = !locked && !isDefaultMarketConfig(config);
    if (makeUndo) {
      const snapshot = snapshotBefore({ type: 'reset' }, next);
      setUndoFeedback((current) => marketUndoTransition(current, { type: 'snapshot', snapshot }));
    } else {
      setUndoFeedback(null);
    }
    setActive(0);
    setLastFields({ 0: 'market-civ-a', 1: 'market-civ-b' });
    setBaseOpen({ 0: false, 1: false });
    setAnnouncement('');
    write(next);
    if (makeUndo) focusElement('market-undo', 'center', undefined, 'market-feedback');
    else focusElement('market-civ-a');
  };
  const addOrder = () => {
    const nextIndex = activePlan.orders.length;
    updatePlan(active, { ...activePlan, orders: [...activePlan.orders, { resource: 'Food', direction: 'buy', lots: '1' }] });
    focusElement(`market-order-${planKey(active)}-${nextIndex + 1}-direction`);
  };
  const moveOrder = (orderIndex: number, by: -1 | 1) => {
    const orders = [...activePlan.orders];
    const targetIndex = orderIndex + by;
    if (targetIndex < 0 || targetIndex >= orders.length) return;
    [orders[orderIndex], orders[targetIndex]] = [orders[targetIndex]!, orders[orderIndex]!];
    updatePlan(active, { ...activePlan, orders });
    const newNumber = targetIndex + 1;
    setAnnouncement(`已移至第 ${newNumber} 单。`);
    const sameDirectionUsable = by === -1 ? targetIndex > 0 : targetIndex < orders.length - 1;
    if (sameDirectionUsable) focusElement(`market-order-${planKey(active)}-${newNumber}-${by === -1 ? 'up' : 'down'}`);
    else focusElement(`market-order-${planKey(active)}-${newNumber}-lots`);
  };
  const deleteOrder = (orderIndex: number) => {
    const oldNumber = orderIndex + 1;
    const orders = activePlan.orders.filter((_, index) => index !== orderIndex);
    updatePlan(active, { ...activePlan, orders });
    setAnnouncement(`已删除第 ${oldNumber} 单。`);
    if (!orders.length) focusElement(`market-add-${planKey(active)}`);
    else {
      const nextIndex = Math.min(orderIndex, orders.length - 1);
      focusElement(`market-order-${planKey(active)}-${nextIndex + 1}-direction`);
    }
  };
  const overwrite = (source: 0 | 1) => {
    if (marketErrors(config.plans[source]!).length || areMarketPlansEqual(config.plans[0], config.plans[1])) return;
    const target = source === 0 ? 1 : 0;
    const plans = config.plans.map((plan, index) => (index === target ? clonePlan(config.plans[source]!) : plan)) as MarketConfig['plans'];
    const next = { plans };
    const snapshot = snapshotBefore({ type: 'overwrite', source, target }, next);
    setUndoFeedback((current) => marketUndoTransition(current, { type: 'snapshot', snapshot }));
    setAnnouncement('');
    write(next);
    focusElement('market-undo', 'center', undefined, 'market-feedback');
  };
  const undoDestructive = () => {
    if (undoFeedback?.status !== 'action') return;
    const snapshot = undoFeedback.snapshot;
    const next = structuredClone(snapshot.config);
    const expectedSearch = marketSearch(next);
    setActive(snapshot.active);
    setLastFields(structuredClone(snapshot.lastFields));
    setBaseOpen(structuredClone(snapshot.baseOpen));
    setUndoFeedback((current) => marketUndoTransition(current, { type: 'undo', expectedSearch }));
    setAnnouncement('');
    write(next);
    focusElement('market-feedback-text');
  };
  const dismissUndo = () => {
    setUndoFeedback((current) => marketUndoTransition(current, { type: 'close' }));
    focusElement(`market-edit-${planKey(active)}`);
  };
  const showDetail = (index: 0 | 1) => {
    setActive(index);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const title = document.getElementById('market-result-title');
        title?.scrollIntoView({ block: 'start' });
        title?.focus({ preventScroll: true });
      });
    });
  };
  const returnOrder = (index: 0 | 1, order: number) => {
    const id = `market-order-${planKey(index)}-${order}-lots`;
    markField(index, id);
    focusPlanField(index, id);
  };
  const share = async () => {
    if (!locked && !config.plans.some((plan) => marketErrors(plan).length)) await copy(() => hashShareUrl('/market', encodeMarket(config), true));
  };
  const { needed: jumpNeeded, jump } = useMarketResultJump(`market-summary-${active}`, `[data-market-critical="${active}"]`);
  const invalidIndex = ([0, 1] as const).find((index) => results[index]!.errors.length > 0);
  const copyDisabled = locked || invalidIndex !== undefined;
  const copyNote = status || (invalidIndex !== undefined ? `${planLetter(invalidIndex)} 案待修正，暂不能复制两份方案链接。` : '');
  const dockActions = [
    ...(jumpNeeded && !locked ? [{ label: '看结果', icon: 'arrow-down' as const, primary: true, onClick: jump }] : []),
    ...(locked
      ? []
      : [
          {
            label: '复制两份方案链接',
            icon: 'copy' as const,
            primary: !jumpNeeded,
            disabled: copyDisabled,
            onClick: () => void share(),
          },
        ]),
    { label: '重置两案', icon: 'rotate-ccw' as const, onClick: resetAll },
  ];

  return (
    <section className="pane market-page" data-testid="market-page">
      <ToolPageHeader
        flush
        kicker="MARKET BUDGET"
        title="市场买卖"
        description="按订单顺序核对收支，看看哪一组会停下。"
        dock={<CalcDock note={copyNote} actions={dockActions} />}
      />
      <ManualShareLink label="手动复制方案链接" ariaLabel="手动复制方案链接" value={manualLink} className="market-manual" textarea />
      <div className="market-sr-only" role="status" aria-atomic="true">
        {announcement}
      </div>

      {locked ? (
        <section className="market-panel market-bad-link" aria-labelledby="market-bad-link-title">
          <div role="alert">
            <h2 id="market-bad-link-title">方案链接无效或版本不支持</h2>
            <p>两案均已暂停编辑和计算。重置后将恢复两份默认方案。</p>
          </div>
          <button type="button" className="btn" onClick={resetAll}>
            恢复两份默认方案
          </button>
        </section>
      ) : (
        <>
          <ToolGrid className="market-layout">
            <section className="market-panel market-edit-panel" aria-labelledby="market-edit-title">
              <div className="market-plan-toolbar">
                <h2 id="market-edit-title">方案 {planLetter(active)} 的条件</h2>
                <div className="market-switch" role="group" aria-label="编辑方案">
                  {([0, 1] as const).map((index) => (
                    <button key={index} id={`market-edit-${planKey(index)}`} type="button" aria-pressed={active === index} onClick={() => setActive(index)}>
                      编辑方案 {planLetter(index)}
                    </button>
                  ))}
                </div>
              </div>
              <MarketCopyTools
                active={active}
                plans={config.plans}
                invalid={[Boolean(results[0]!.errors.length), Boolean(results[1]!.errors.length)]}
                feedback={visibleUndoFeedback}
                onOverwrite={overwrite}
                onUndo={undoDestructive}
                onDismiss={dismissUndo}
              />
              <MarketEditor
                key={active}
                plan={activePlan}
                index={active}
                baseOpen={baseOpen[active]}
                onBaseOpenChange={(open) => setBaseOpen((current) => ({ ...current, [active]: open }))}
                updatePlan={(next) => updatePlan(active, next)}
                onFieldEdit={(id) => markField(active, id)}
                onAddOrder={addOrder}
                onMoveOrder={moveOrder}
                onDeleteOrder={deleteOrder}
                onFirstError={() => focusFirstError(active)}
              />
            </section>
            <div ref={sideRef} className={`market-side${sideSticky ? ' is-sticky' : ''}`}>
              <MarketComparison
                plans={[...config.plans]}
                results={results}
                active={active}
                order={comparisonOrder}
                onShowDetail={showDetail}
                onFixPlan={focusFirstError}
                onReturnOrder={returnOrder}
              />
              <p className="market-note">预算估算，游戏实际报价优先。</p>
            </div>
          </ToolGrid>
          <MarketPlanResult
            key={active + JSON.stringify(config.plans[active])}
            plan={config.plans[active]!}
            result={results[active]!}
            name={planLetter(active)}
            onBackToEdit={() => focusPlanField(active)}
          />
        </>
      )}

      <ToolFooter
        related={{
          label: '相关经济工具',
          links: [
            { to: '/relic-income', label: '圣物收益' },
            { to: '/production', label: '持续生产' },
            { to: '/eco-payoff', label: '经济科技收益' },
          ],
        }}
      >
        <p>
          <strong>预算估算，游戏实际报价优先</strong>
        </p>
        <p>
          按每组整数报价估算。费率取自 DE {__DATA_SOURCES__.patch.build}{' '}
          固定数据，其余引擎规则尚未在同版游戏逐组复测。游戏内部可能保留小数余额，累计黄金和预算不足的临界点可能不同。
        </p>
        <p>所有玩家共用市场行情；这里仅执行你给定的交易，假设期间无人改变行情。不计建市场、研究科技或采集资源的开销。</p>
        <details className="market-method">
          <summary>计算规则与数据来源</summary>
          <p>
            每组成交 <span className="num nw">{MARKET_DATA.engine.lot} 资源</span>
            。先使用当前手续费前基价计算买卖报价，按每组四舍五入到整数黄金；成交后，该资源基价按买入增加、卖出减少{' '}
            <span className="num nw">{MARKET_DATA.engine.step}</span>，限制在{' '}
            <span className="num nw">
              {MARKET_DATA.engine.minBase}–{MARKET_DATA.engine.maxBase}
            </span>
            。不对整批总价再次取整。
          </p>
          <p>最低买价由最低基价和当前费率自然计算，不另设统一买价下限。报价是整数预算，实际引擎取整仍需同版复核，临界库存请以游戏为准。</p>
          <p>行会和大干道只切换已研究后的费率，不扣研究费。萨拉森与印度斯坦没有行会，不会叠加两种费率。</p>
          <p className="market-note">
            数据所用游戏 .dat 的固定版本与校验信息见<Link to="/about-data">关于数据</Link>。
          </p>
          <ul>
            {MARKET_DATA.engine.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.scope}
                </a>
              </li>
            ))}
          </ul>
        </details>
      </ToolFooter>
    </section>
  );
}
