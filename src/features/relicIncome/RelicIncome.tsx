import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  calculateRelicIncome,
  decodeRelicIncome,
  encodeRelicIncome,
  hasLegacyRelicAllyParams,
  newRelicIncomeConfig,
  relicIncomeShareUrl,
  validateRelicIncomeConfig,
  type RelicIncomeConfig,
} from '../../domain/relicIncome';
import { useRelicIncomeData } from '../../shared/hooks/useRelicIncomeData';
import { useResultJump } from '../../shared/hooks/useResultJump';
import { CalculatorPageShell } from '../../shared/ui/CalculatorPageShell';
import { Icon } from '../../shared/ui/Icon';
import { focusCalculatorControl, ManualShareLink } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { RelicEditor } from './RelicEditor';
import { RelicResult } from './RelicResult';
import { firstRelicErrorId } from './relicIncomeView';
import './relicIncome.css';

const focusRelicControl = (id: string) =>
  focusCalculatorControl(id, { fallbackId: 'relic-civ', safeViewport: true, highlightAttr: 'data-relic-focus' });

export default function RelicIncome() {
  const location = useLocation();
  const navigate = useNavigate();
  const decoded = useMemo(() => decodeRelicIncome(location.search), [location.search]);
  const hasLegacyAllies = useMemo(() => hasLegacyRelicAllyParams(location.search), [location.search]);
  const [draft, setDraft] = useState<{ search: string; config: RelicIncomeConfig } | null>(null);
  const pendingFocusRef = useRef<{ id: string; expectedKey: string } | null>(null);
  const relic = useRelicIncomeData(true);

  useEffect(() => {
    if (draft?.search === location.search || decoded.structuralErrors.length > 0 || !hasLegacyAllies) return;
    const nextSearch = '?' + encodeRelicIncome(decoded.config);
    if (nextSearch !== location.search) navigate({ pathname: '/relic-income', search: nextSearch }, { replace: true });
  }, [draft, decoded, hasLegacyAllies, location.search, navigate]);

  const config = draft?.search === location.search ? draft.config : decoded.config;
  const configKey = encodeRelicIncome(config);
  const locked = decoded.structuralErrors.length > 0;
  const result = relic.data ? calculateRelicIncome(config, relic.data) : null;
  const errors = [...decoded.structuralErrors, ...validateRelicIncomeConfig(config)];

  useLayoutEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || locked) return;
    pendingFocusRef.current = null;
    if (configKey === pending.expectedKey) focusRelicControl(pending.id);
  }, [configKey, locked, location.search]);

  const { copy: copyLink, status, manualLink, reset: resetShare } = useShareLink({
    stateKey: JSON.stringify([location.search, config]),
    successMessage: '方案链接已复制，包含文明、圣物数、时长与研究状态。',
    failureMessage: '自动复制失败，请手动复制完整方案链接。',
    invalidMessage: '无法生成完整方案链接，请核对输入。',
  });

  const write = (next: RelicIncomeConfig) => {
    setDraft(null);
    resetShare();
    navigate({ pathname: '/relic-income', search: '?' + encodeRelicIncome(next) }, { replace: true });
  };
  const update = (next: RelicIncomeConfig, focusTarget?: string) => {
    if (locked) return;
    resetShare();
    pendingFocusRef.current = focusTarget ? { id: focusTarget, expectedKey: encodeRelicIncome(next) } : null;
    if (validateRelicIncomeConfig(next).length) setDraft({ search: location.search, config: next });
    else write(next);
  };
  const reset = () => {
    const next = newRelicIncomeConfig();
    const nextKey = encodeRelicIncome(next);
    if (!locked && configKey === nextKey) {
      pendingFocusRef.current = null;
      write(next);
      focusRelicControl('relic-civ');
      return;
    }
    pendingFocusRef.current = { id: 'relic-civ', expectedKey: nextKey };
    write(next);
  };
  const copy = async () => {
    if (!errors.length && relic.data) await copyLink(() => relicIncomeShareUrl(config, document.baseURI));
  };

  const { needed: jumpNeeded, jump } = useResultJump('relic-result-title', '[data-relic-critical]');
  const canCopy = Boolean(relic.data) && !relic.loading && errors.length === 0;

  return (
    <CalculatorPageShell
      className="relic-income"
      pageTestId="relic-income-page"
      loadState={{ status: 'ready' }}
      header={{
        flush: true,
        title: '圣物收益',
        description: '存放的圣物每分钟产多少金？离目标还差多少？',
        dock: {
          note: status,
          actions: [
            ...(jumpNeeded && !locked ? [{ label: '看结果', icon: 'arrow-down' as const, primary: true, onClick: jump }] : []),
            ...(locked
              ? []
              : [{ label: '复制方案链接', icon: 'copy' as const, primary: !jumpNeeded, disabled: !canCopy, onClick: () => void copy() }]),
            { label: '重置', icon: 'rotate-ccw' as const, onClick: reset },
          ],
        },
      }}
      manualShare={manualLink ? { label: '完整方案链接', ariaLabel: '完整方案链接', value: manualLink, className: 'relic-manual', textarea: true } : undefined}
      bodyOverride={
        locked ? (
          <section className="relic-card relic-bad-link" aria-labelledby="relic-bad-link-title">
            <div role="alert">
              <h2 id="relic-bad-link-title">方案链接损坏，已暂停编辑和计算</h2>
              <p>请先保留原链接，再重置并重新配置。</p>
            </div>
            <ManualShareLink
              label="原方案链接"
              ariaLabel="原方案链接"
              value={typeof window === 'undefined' ? '' : window.location.href}
              className="relic-manual relic-original-link"
              textarea
            />
            <button className="btn" type="button" onClick={reset}>重置圣物方案</button>
          </section>
        ) : undefined
      }
      gridClassName="relic-columns"
      form={<RelicEditor config={config} errors={errors} locked={locked} update={update} />}
      result={
        <RelicResult
          config={config}
          data={relic.data}
          loadStatus={relic.status}
          result={result}
          errors={errors}
          onBackToEdit={() => focusRelicControl('relic-civ')}
          onConfirmAtheism={() => focusRelicControl('relic-atheism')}
          onRetry={relic.retry}
          onFixInput={() => focusRelicControl(firstRelicErrorId(errors))}
        />
      }
      afterGrid={
        !locked && relic.data && config.civ === 'Lithuanians' ? (
          <section className="relic-card" data-testid="relic-lithuanian">
            <h2>立陶宛圣物效果说明</h2>
            <p>适用于{relic.data.lithuanians.units.map((u) => u.zh).join('、')}。不适用于翼骑兵。</p>
            <p>
              存放 {relic.data.lithuanians.thresholds.map((t) => t.count).join('、')} 件逐级生效，每级攻击{' '}
              <span className="num nw">+{relic.data.lithuanians.attackIncrement}</span>，封顶{' '}
              <span className="num nw">+{relic.data.lithuanians.cap * relic.data.lithuanians.attackIncrement}</span>。
            </p>
            {!errors.length && result?.lithuanian && (
              <p data-testid="relic-lithuanian-bonus">
                当前数量对应的加成说明：+{result.lithuanian.bonus}（最高 +{result.lithuanian.cap}）。
              </p>
            )}
            <p className="relic-note">只说明固定版本效果，不计算改变后的单位攻击面板、战斗或取出圣物后的过程；不修改单位 PK 及科技模拟器。</p>
          </section>
        ) : undefined
      }
      footer={
        !locked && relic.data
          ? {
              related: {
                label: '相关工具',
                links: [
                  { to: '/production', label: '持续生产工具' },
                  { to: '/building/104?tab=garrison', label: '修道院驻军容量' },
                  { to: '/building/1806?tab=garrison', label: '强化教堂驻军容量' },
                  { to: '/market', label: '市场买卖' },
                ],
              },
              notes: (
                <>
                  <details className="ds-disclosure">
                    <summary>
                      <span>支持范围与资料来源</span>
                      <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
                    </summary>
                    <p>
                      按 {relic.data.meta.patch} 固定数据估算。支持全部{Object.keys(relic.data.civs).length}个本站常规文明；阿兹特克团队黄金倍率{' '}
                      {relic.data.modifiers.aztecs.displayValue}，勃艮第团队每件食物 {relic.data.modifiers.burgundians.displayValue}／游戏分钟，本方大干道黄金倍率{' '}
                      {relic.data.modifiers.grandTrunkRoad.displayValue}，单一对手无神论黄金及食物倍率 {relic.data.modifiers.atheism.displayValue}。
                    </p>
                    <p>每件圣物的收入来自游戏数据里各文明的圣物产出参数和相关效果，按已存放的圣物数量判断立陶宛等门槛。修道院本身不产出这项收入，修道院工作速度加成不会放大圣物收益。</p>
                    <p>亚美尼亚免费圣物如已存放，计入输入数量，不再自动加一件。修道院与强化教堂采用相同收入参数；其他普通团队加成不会凭文案套用成圣物收益。</p>
                    <p>仅算固定数量、固定生效状态和固定期间；不模拟抢夺、携带路程、途中增减、研究完成时刻、战役触发或自制场景奖励。状态未知、期间变化或历史旧链多个无神论来源均未核实，暂停黄金、食物及金耗覆盖。</p>
                    <p className="relic-note">
                      原立陶宛效果还含{relic.data.lithuanians.extraRawTargets.map((u) => u.zh).join('、')}，普通立陶宛科技树不可用，未列入上述普通适用单位。
                    </p>
                    <p className="relic-provenance">
                      数据所用游戏 .dat 的固定版本与校验信息见<Link to="/about-data">关于数据</Link>。核对日：{relic.data.meta.semanticsChecked}。
                    </p>
                    <div className="tool-foot-ext-links">
                      <a
                        className="tool-foot-ext-link"
                        href={`https://github.com/${relic.data.meta.datSource.repo}/blob/${relic.data.meta.datSource.commit}/${relic.data.meta.datSource.path}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <span>所用游戏数据</span>
                        <Icon name="external-link" />
                      </a>
                      <a className="tool-foot-ext-link" href={relic.data.meta.fieldSemantics.resources} target="_blank" rel="noreferrer">
                        <span>资源与时间单位说明</span>
                        <Icon name="external-link" />
                      </a>
                      <a className="tool-foot-ext-link" href={relic.data.meta.fieldSemantics.effectTypes} target="_blank" rel="noreferrer">
                        <span>效果类型说明</span>
                        <Icon name="external-link" />
                      </a>
                    </div>
                  </details>
                  <p>条件不会带入。到持续生产核对文明、时代和产线，再启用多元供给，核对圣物件数与科技。</p>
                  <p>
                    生产仅接受 <span className="num nw">0–20 件</span>。无神论须确认是否生效，大干道还受时代限制。
                  </p>
                </>
              ),
            }
          : undefined
      }
    />
  );
}
