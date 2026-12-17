import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { AGE_SHORT_ZH, AGE_ZH } from '../../../domain/ratings';
import type { Building, Tech, Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions, type AgePickerOption } from '../../../shared/ui/AgePicker';
import { BuildingIcon, RK, StatIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { evaluateTechPreviewTools } from '../logic/techPreviewTools';
import type { TechPriceBand, TechPriceSchedule, TechQualificationResult } from '../logic/techResearchEngine';
import { SPIES_TECH_ID } from '../logic/techDetailSummary';
import { TechRepeatableRule } from './TechRepeatableRule';

export interface TechResearchSidebarCardProps {
  readonly tech: Tech;
  readonly core: Core;
  readonly building: Building | undefined;
  readonly trees: Trees | null;
  readonly treesPending: boolean;
  readonly treesError: boolean;
  readonly researchPending: boolean;
  readonly researchError: boolean;
  readonly selectedCiv: string;
  readonly selectedAge: number | null;
  readonly hasConditionError: boolean;
  readonly qualification: TechQualificationResult | null;
  readonly priceSchedule: TechPriceSchedule | null;
  readonly hasEntries: boolean;
  readonly hasSelectedTarget: boolean;
  readonly onCivChange: (civ: string) => void;
  readonly onAgeChange: (age: number | null) => void;
  readonly onRetryResearch: () => void;
  readonly onToolCta: () => void;
}

function renderQuoteValue(band: TechPriceBand) {
  const { quote } = band;
  if (quote.state === 'unverified') {
    return (
      <div className="td-price-val">
        <span className="td-badge is-warn">费用未核实</span>
        {quote.reason && <span className="td-kicker">{quote.reason}</span>}
      </div>
    );
  }
  if (quote.free) {
    return (
      <div className="td-price-val">
        <span className="td-price-free nw">免费</span>
      </div>
    );
  }
  if (quote.zero) {
    return (
      <div className="td-price-val">
        <span className="num nw">0 资源</span>
      </div>
    );
  }
  const resKeys = ['Food', 'Wood', 'Gold', 'Stone'] as const;
  const shown = resKeys.filter((k) => {
    const cur = quote.cost?.[k];
    const base = quote.baseCost[k];
    return cur !== undefined && (cur > 0 || (base !== undefined && base > 0));
  });
  return (
    <div className="td-price-val">
      <div className="td-price-res-list">
        {shown.map((k) => (
          <span className="td-price-res num nw" key={k}>
            <StatIcon k={RK[k]!} t={k} />
            <span>{quote.cost![k]}</span>
          </span>
        ))}
      </div>
      <span className="td-price-note">{quote.discounted ? '已计文明折扣。' : '与目录同价。'}</span>
    </div>
  );
}

export function TechResearchSidebarCard({
  tech,
  core,
  building,
  trees,
  treesPending,
  treesError,
  researchPending,
  researchError,
  selectedCiv,
  selectedAge,
  hasConditionError,
  qualification,
  priceSchedule,
  hasEntries,
  hasSelectedTarget,
  onCivChange,
  onAgeChange,
  onRetryResearch,
  onToolCta,
}: TechResearchSidebarCardProps) {
  const ageOptions: AgePickerOption[] = useMemo(
    () => [{ value: '', label: '不指定', ariaLabel: '不指定' }, ...buildAgeOptions([1, 2, 3, 4], { short: true })],
    [],
  );

  const [payoffCheckedState, setPayoffCheckedState] = useState<{ key: string; ids: number[] }>({ key: '', ids: [] });
  const payoffScopeKey = `${tech.id}:${selectedCiv}:${selectedAge ?? ''}`;
  const checkedPrereqs = useMemo(() => new Set(payoffCheckedState.key === payoffScopeKey ? payoffCheckedState.ids : []), [payoffCheckedState, payoffScopeKey]);

  const payoffTools = useMemo(() => {
    const pickedCiv = selectedCiv && qualification?.status === 'available' ? selectedCiv : '';
    return evaluateTechPreviewTools({
      tech,
      core,
      trees,
      treesError,
      pickedCiv,
      pickedAge: selectedAge ? String(selectedAge) : '',
      checkedPrereqs,
    });
  }, [tech, core, trees, treesError, selectedCiv, qualification?.status, selectedAge, checkedPrereqs]);

  const togglePayoffPrereq = (preId: number, checked: boolean) => {
    const next = new Set(payoffCheckedState.key === payoffScopeKey ? payoffCheckedState.ids : []);
    if (checked) next.add(preId);
    else next.delete(preId);
    setPayoffCheckedState({ key: payoffScopeKey, ids: [...next] });
  };

  const pendingClearFocusTechRef = useRef<number | null>(null);

  useEffect(() => {
    if (!selectedCiv && pendingClearFocusTechRef.current === tech.id) {
      pendingClearFocusTechRef.current = null;
      const frame = window.requestAnimationFrame(() => {
        const trigger = document.querySelector<HTMLButtonElement>('#tech-conditions #affciv');
        if (trigger?.isConnected) {
          trigger.focus({ preventScroll: true });
        }
      });
      return () => {
        window.cancelAnimationFrame(frame);
      };
    }
    pendingClearFocusTechRef.current = null;
  }, [selectedCiv, tech.id]);

  const handleClearCiv = () => {
    pendingClearFocusTechRef.current = tech.id;
    onCivChange('');
  };

  const focusCivPicker = () => {
    const el = document.getElementById('affciv');
    el?.focus();
    el?.click();
  };

  const toolCtaLabel = !selectedCiv
    ? '选择研究文明'
    : qualification?.status !== 'available' || priceSchedule?.kind === 'too-early'
      ? '查看对象条件'
      : hasSelectedTarget
        ? '查看前后值'
        : '选择试算对象';

  const hasFreeBand = priceSchedule?.kind === 'ready' && priceSchedule.bands.some((b) => b.quote.free);

  return (
    <section className="td-research" id="tech-conditions" aria-label="研究条件">
      <div className="ds-aside-sticky ds-card td-research-card">
        <div className="td-card-head">
          <h2 className="ds-card-title">研究条件</h2>
          {selectedCiv && (
            <button type="button" className="td-clear-mini" onClick={handleClearCiv}>
              清除文明
            </button>
          )}
        </div>

        <div className="td-cond-controls">
          <div className="td-cond-field">
            <span className="td-cond-label">研究文明</span>
            <CivPicker id="affciv" label="研究文明" value={selectedCiv} onChange={onCivChange} none="不指定" compactTrigger />
          </div>
          <div className="td-cond-field">
            <span className="td-cond-label">试算时代</span>
            <AgePicker
              variant="popover"
              id="tech-age-picker"
              label="试算时代"
              value={selectedAge !== null ? String(selectedAge) : ''}
              options={ageOptions}
              onChange={(val) => onAgeChange(val ? Number(val) : null)}
            />
          </div>
        </div>

        <div className="td-cond-body" data-t="research-condition-body">
          {hasConditionError ? (
            <div className="td-cond-state is-warn" role="alert">
              <p>请先修正链接中的研究条件。</p>
            </div>
          ) : !selectedCiv ? (
            <div className="td-cond-state" data-t="cond-unselected">
              <span className="td-badge">未指定文明</span>
              <h3>按文明查看费用</h3>
              <p className="td-kicker">选定文明后，查看各时代的单项费用和受益对象。</p>
            </div>
          ) : treesPending || researchPending ? (
            <p className="td-kicker" role="status" data-t="cond-loading">
              正在核对科技树和研究条件…
            </p>
          ) : treesError || researchError ? (
            <div className="td-cond-state is-warn" role="alert" data-t="cond-error">
              <p className="td-state-title">研究条件加载失败</p>
              <p className="td-kicker">已保留选择和目录资料。</p>
              <button type="button" className="ds-cta-secondary" onClick={onRetryResearch}>
                重试
              </button>
            </div>
          ) : qualification?.status === 'conflict' ? (
            <div className="td-cond-state is-warn" data-t="cond-conflict">
              <span className="td-badge is-warn">资格待核</span>
              <h3>{`${qualification.civZh}的研究资格待核`}</h3>
              <p className="td-kicker">科技树已点亮，研究表却标为禁用。保留目录记录，暂停报价和试算。</p>
              <div className="td-cond-actions">
                <button type="button" className="ds-cta-secondary" onClick={focusCivPicker}>
                  改选文明
                </button>
              </div>
            </div>
          ) : qualification?.status === 'missing-node' ? (
            <div className="td-cond-state is-warn" data-t="cond-missing-node">
              <span className="td-badge is-warn">资料待核</span>
              <p className="td-kicker">研究资料待核，暂停报价和试算。</p>
            </div>
          ) : qualification?.status === 'unavailable' ? (
            <div className="td-cond-state is-warn" data-t="cond-unavailable">
              <span className="td-badge is-warn">不可研究</span>
              <p>{`${qualification.civZh}无法研究${tech.zh}。`}</p>
              <p className="td-kicker">保留目录资料，可改选其他文明。</p>
              {qualification.franksBloodlinesNote && <p className="td-kicker">骑兵生命值加成来自文明本身。</p>}
            </div>
          ) : qualification?.status === 'available' && priceSchedule ? (
            <div className="td-cond-ready" data-t="cond-available">
              {priceSchedule.kind === 'too-early' ? (
                <div className="td-cond-state is-warn" data-t="cond-too-early">
                  <span className="td-badge is-warn">时代过早</span>
                  <p>{`${tech.zh}最早可在${AGE_ZH[priceSchedule.earliestAge] ?? ''}研究。`}</p>
                  <button type="button" className="ds-cta-primary" data-t="cond-switch-age" onClick={() => onAgeChange(priceSchedule.earliestAge)}>
                    {`改为${AGE_ZH[priceSchedule.earliestAge] ?? ''}`}
                  </button>
                </div>
              ) : priceSchedule.kind === 'dynamic' ? (
                <div className="td-cond-state" data-t="cond-dynamic">
                  <span className="td-badge is-ok">可研究</span>
                  <h3>{priceSchedule.dynamicTitle}</h3>
                  <p className="td-kicker">{priceSchedule.dynamicNote}</p>
                </div>
              ) : (
                <>
                  <div className="td-price-head">
                    <span className="td-badge is-ok">可研究</span>
                    <span className="td-price-title">本项研究费</span>
                  </div>
                  <div className="td-price-bands" data-t="cond-price-bands">
                    {priceSchedule.bands.map((band) => (
                      <div
                        className={`td-price-band${band.isHighlighted ? ' is-active' : ''}`}
                        key={`${band.startAge}-${band.endAge}`}
                        data-ages={`${band.startAge}-${band.endAge}`}
                      >
                        <span className="td-price-age nw">{band.label}</span>
                        {renderQuoteValue(band)}
                      </div>
                    ))}
                  </div>
                  {hasFreeBand && <p className="td-kicker">免费指资源为零，目录时长不变。</p>}
                  <p className="td-kicker">假设已满足前置，不含其他研究和建造费用。</p>
                </>
              )}

              {qualification.earlyEcoNote && (
                <p className="td-kicker td-early-eco-note" data-t="early-eco-note">
                  {qualification.earlyEcoNote}
                </p>
              )}

              {qualification.altBuildings.length > 0 && (
                <div className="td-alt-buildings" data-t="civ-alt-buildings">
                  {qualification.altBuildings.map((alt) => (
                    <p className="td-kicker" key={alt.id}>
                      <span>{`${qualification.civZh}研究地点 `}</span>
                      <Link className="ulink" to={`/building/${alt.id}?civ=${encodeURIComponent(qualification.civEn)}`}>
                        {alt.zh}
                      </Link>
                    </p>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {hasEntries && (
          <div className="td-side-block td-side-tool" data-t="sidebar-tool-cta">
            <p className="td-side-label">用工具继续研究</p>
            <button type="button" className="ds-cta-primary td-side-cta-btn" onClick={selectedCiv ? onToolCta : focusCivPicker}>
              <span>{toolCtaLabel}</span>
              <Icon name="arrow-right" />
            </button>
          </div>
        )}

        {building && (
          <div className="td-side-block td-side-place" data-t="catalog-place">
            <p className="td-side-label">主研究建筑</p>
            <Link
              className="td-place-link"
              to={
                selectedCiv && building.civs.includes(selectedCiv)
                  ? `/building/${building.id}?civ=${encodeURIComponent(selectedCiv)}`
                  : `/building/${building.id}`
              }
            >
              <BuildingIcon b={building} />
              <span>{building.zh}</span>
            </Link>
          </div>
        )}

        {payoffTools.payoff.supported && (
          <div className="td-side-block td-side-payoff" data-t="tech-payoff-block">
            <p className="td-side-label">经济科技收益</p>
            {payoffTools.payoff.isTrialCiv && (
              <p className="td-kicker">{`示例 · 拜占庭 · ${AGE_SHORT_ZH[payoffTools.payoff.effectiveAge as 1 | 2 | 3 | 4] ?? ''}时代，进入后可改选。`}</p>
            )}
            {payoffTools.payoff.prereqs
              .filter((item) => !item.isFree)
              .map((item) => (
                <label className="td-payoff-check" key={item.id}>
                  <input type="checkbox" checked={item.checked} onChange={(e) => togglePayoffPrereq(item.id, e.target.checked)} />
                  <span>{`确认已研究${item.zh}`}</span>
                </label>
              ))}
            {payoffTools.payoff.ready && payoffTools.payoff.href ? (
              <Link className="ds-cta-secondary td-payoff-link" to={payoffTools.payoff.href} data-t="tech-payoff-link">
                <span>查看经济收益</span>
                <Icon name="arrow-right" />
              </Link>
            ) : (
              <p className="td-kicker">
                <NumWrappedText text={payoffTools.payoff.note} />
              </p>
            )}
          </div>
        )}

        <TechRepeatableRule
          key={tech.id}
          repeatable={tech.repeatable}
          researchScope={tech.id === SPIES_TECH_ID ? '本条的研究规则只指随机地图的「间谍」。弑君模式的「叛徒」是可以反复付费使用的指令。' : undefined}
        />
      </div>
    </section>
  );
}
