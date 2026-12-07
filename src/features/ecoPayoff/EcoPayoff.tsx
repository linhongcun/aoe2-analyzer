import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../data';
import { useCore, useTrees } from '../../data/hooks';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { Loading } from '../../shared/ui/widgets';
import { CalcDock } from '../../shared/ui/CalcDock';
import { CivPicker } from '../../shared/ui/CivPicker';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ToolFooter, ToolGrid } from '../../shared/ui/ToolShell';
import { civAgeRelatedItems } from '../../domain/civAgeHandoff';
import { RES_ZH } from '../../domain/ratings';
import {
  calculateEcoPayoff,
  decodeEcoPayoff,
  DEFAULT_PAYOFF,
  encodeEcoPayoff,
  isPayoffCivTechId,
  payoffAvailable,
  payoffCivTargets,
  PAYOFF_RESOURCES,
  PAYOFF_TARGETS,
  type EcoPayoffConfig,
} from '../../domain/ecoPayoff';
import type { ProductionContext } from '../../domain/production';
import { useShareLink } from '../../shared/ui/useShareLink';
import { EcoPayoffResult } from './EcoPayoffResult';
import './eco-payoff.css';

export default function EcoPayoff() {
  const core = useCore(),
    trees = useTrees(),
    location = useLocation(),
    navigate = useNavigate();
  const decoded = useMemo(() => decodeEcoPayoff(location.search), [location.search]);
  const {
    copy: copyLink,
    status,
    manualLink,
    reset: resetShare,
  } = useShareLink({
    stateKey: JSON.stringify([location.search, decoded.config]),
    successMessage: '方案链接已复制。',
    failureMessage: '自动复制失败，请手动复制下方方案链接。',
  });
  if (!core || !trees)
    return (
      <section className="pane">
        <Loading />
      </section>
    );
  const write = (config: EcoPayoffConfig) => {
    resetShare();
    navigate({ pathname: '/eco-payoff', search: '?' + encodeEcoPayoff(config) }, { replace: true });
  };
  const update = (config: EcoPayoffConfig) => {
    if (decoded.errors.length) return;
    write(config);
  };
  const reset = () => write({ ...DEFAULT_PAYOFF, workers: { ...DEFAULT_PAYOFF.workers } });
  const copy = async () => {
    await copyLink(() => {
      const url = new URL(window.location.href);
      url.hash = '/eco-payoff?' + encodeEcoPayoff(decoded.config);
      return url.href;
    });
  };
  return (
    <EcoPayoffBody
      ctx={{ core, trees }}
      config={decoded.config}
      parseErrors={decoded.errors}
      update={update}
      reset={reset}
      copy={copy}
      shared={status ? { text: status, link: manualLink } : null}
    />
  );
}

function EcoPayoffBody({
  ctx,
  config,
  parseErrors,
  update,
  reset,
  copy,
  shared,
}: {
  ctx: ProductionContext;
  config: EcoPayoffConfig;
  parseErrors: string[];
  update: (c: EcoPayoffConfig) => void;
  reset: () => void;
  copy: () => Promise<void>;
  shared: { text: string; link: string } | null;
}) {
  const result = calculateEcoPayoff(ctx, config),
    available = payoffAvailable(ctx, config),
    civTargets = payoffCivTargets(ctx, config);
  const errors = [...parseErrors, ...result.errors];
  const groups = [...new Set(available.map((t) => t.bz.replace(/\n/g, '')))];
  const isGenericTarget = PAYOFF_TARGETS.some((id) => id === config.target);
  const isAvailableCivTarget = civTargets.some((t) => t.id === config.target);
  const unavailableCivTech = !isGenericTarget && !isAvailableCivTarget && isPayoffCivTechId(config.target) ? ctx.core.techById[config.target] : undefined;
  const isUnknownTarget = !isGenericTarget && !isAvailableCivTarget && !unavailableCivTech;
  const fieldError = (key: string, prefix: string) => {
    const error = result.errors.find((message) => message.startsWith(prefix));
    const id = `eco-error-${key}`;
    return {
      props: { 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? id : undefined },
      hint: error ? (
        <span id={id} className="eco-field-error">
          {error.split(/(\d+(?:[–-]\d+)*(?:\s*(?:分钟|游戏秒|格|字))?)/g).map((part, index) =>
            index % 2 === 1 ? (
              <span className="num nw" key={index}>
                {part}
              </span>
            ) : (
              part
            ),
          )}
        </span>
      ) : null,
    };
  };
  const minutesError = fieldError('minutes', '观察时长须');
  const distanceError = fieldError('distance', '单程距离须');
  const relatedLinks = civAgeRelatedItems('/production', '持续生产工具', config.civ, config.age, parseErrors.length === 0);
  return (
    <section className="pane eco-payoff" data-testid="eco-payoff-page">
      <ToolPageHeader
        kicker="ECO TECH PAYOFF"
        title="经济科技收益"
        description="固定人数与采集条件，对比现在研究一项科技带来的投入和增量。"
        dock={
          <CalcDock
            note={shared?.text}
            resultId="eco-result"
            actions={[
              { label: '复制方案链接', icon: 'copy', primary: true, disabled: parseErrors.length > 0, onClick: () => void copy() },
              { label: '重置', icon: 'rotate-ccw', onClick: reset },
            ]}
          />
        }
      />
      {shared?.link && (
        <label className="eco-manual">
          方案链接
          <input readOnly value={shared.link} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
      {parseErrors.length > 0 && <p className="note">链接格式有误，设置暂时锁定。请重置方案后重新配置。</p>}
      <ToolGrid className="eco-columns">
        <fieldset className="eco-settings" disabled={parseErrors.length > 0}>
          <section className="eco-card ds-panel">
            <h2>研究方案</h2>
            <div className="eco-form-grid ds-grid-2">
              <div className="eco-field">
                <label htmlFor="eco-civ">文明</label>
                <CivPicker
                  id="eco-civ"
                  label="收益文明"
                  value={config.civ}
                  disabled={parseErrors.length > 0}
                  emptyText={!civByEn(config.civ) ? `无效文明：${config.civ}` : undefined}
                  invalid={!civByEn(config.civ)}
                  onChange={(civ) => update({ ...config, civ })}
                />
              </div>
              <div className="eco-field">
                <label htmlFor="eco-age">时代</label>
                <AgePicker
                  variant="popover"
                  id="eco-age"
                  label="收益时代"
                  value={String(config.age)}
                  options={buildAgeOptions()}
                  disabled={parseErrors.length > 0}
                  invalid={![1, 2, 3, 4].includes(config.age)}
                  invalidText="无效时代"
                  onChange={(v) => update({ ...config, age: Number(v) })}
                />
              </div>
              <label className="eco-full">
                待研究科技
                <select aria-label="待研究科技" value={config.target} onChange={(e) => update({ ...config, target: +e.target.value })}>
                  {isUnknownTarget && <option value={config.target}>无效科技：{config.target}</option>}
                  {PAYOFF_TARGETS.map((id) => (
                    <option key={id} value={id} disabled={!available.some((t) => t.id === id)}>
                      {ctx.core.techById[id]?.zh}
                      {!available.some((t) => t.id === id) ? '（当前不可用）' : result.free.has(id) ? '（自动免费）' : ''}
                    </option>
                  ))}
                  {civTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.zh}（{t.bz.replace(/\n/g, '')}独特科技{result.free.has(t.id) ? '，自动免费' : ''}）
                    </option>
                  ))}
                  {unavailableCivTech && (
                    <option value={config.target} disabled>
                      {unavailableCivTech.zh}（当前不可用）
                    </option>
                  )}
                </select>
              </label>
              <label>
                观察时长（分钟）
                <input
                  {...minutesError.props}
                  aria-label="观察时长"
                  inputMode="decimal"
                  value={config.minutes}
                  onChange={(e) => update({ ...config, minutes: e.target.value })}
                />
                {minutesError.hint}
              </label>
              <label>
                木金石单程距离（格）
                <input
                  aria-label="收益单程距离"
                  {...distanceError.props}
                  inputMode="decimal"
                  value={config.distance}
                  onChange={(e) => update({ ...config, distance: e.target.value })}
                />
                {distanceError.hint}
              </label>
            </div>
          </section>
          <section className="eco-card ds-panel">
            <h2>固定村民人数</h2>
            <div className="eco-form-grid ds-grid-2">
              {PAYOFF_RESOURCES.map((r) => {
                const error = fieldError(r, `${RES_ZH[r]}村民数须`);
                return (
                  <label key={r}>
                    {RES_ZH[r]}
                    <input
                      aria-label={`${RES_ZH[r]}村民数`}
                      {...error.props}
                      inputMode="numeric"
                      value={config.workers[r]}
                      onChange={(e) => update({ ...config, workers: { ...config.workers, [r]: e.target.value } })}
                    />
                    {error.hint}
                  </label>
                );
              })}
            </div>
            <p className="note">每项 0–200 人；人数固定，不计建造和走动干扰。食物基准按贴近磨坊的农田计算，仅用于静态劳动量折算。</p>
          </section>
          <section className="eco-card ds-panel">
            <h2>已研究科技</h2>
            <p className="note">明确勾选已有科技。缺前置时停止计算，不自动补研究队列。推车仅作为已完成条件；其费用和 TC 占用不在本次比较中。</p>
            <button type="button" className="btn" onClick={() => update({ ...config, known: [] })}>
              清空手动选择
            </button>
            {groups.map((group) => (
              <fieldset className="eco-tech-group" key={group}>
                <legend>{group}</legend>
                {available
                  .filter((t) => t.bz.replace(/\n/g, '') === group)
                  .map((t) => (
                    <label className="eco-check ds-row" key={t.id}>
                      <input
                        type="checkbox"
                        aria-label={`已有${t.zh}`}
                        checked={result.known.has(t.id)}
                        disabled={result.free.has(t.id)}
                        onChange={() =>
                          update({ ...config, known: config.known.includes(t.id) ? config.known.filter((id) => id !== t.id) : [...config.known, t.id] })
                        }
                      />
                      <span>
                        {t.zh}
                        {isPayoffCivTechId(t.id) && <small>{t.bz.replace(/\n/g, '')}独特科技</small>}
                        {result.free.has(t.id) && <small>免费，自动已有</small>}
                      </span>
                    </label>
                  ))}
              </fieldset>
            ))}
            {config.known.some((id) => !available.some((t) => t.id === id)) && (
              <button
                type="button"
                className="btn"
                onClick={() => update({ ...config, known: config.known.filter((id) => available.some((t) => t.id === id)) })}
              >
                清除不可用的已有科技
              </button>
            )}
          </section>
        </fieldset>
        <EcoPayoffResult result={result} errors={errors} />
      </ToolGrid>
      <ToolFooter related={{ links: relatedLinks }}>
        <p>评估伐木、采金、采石通用科技及适用的文明采集独特科技的一次升级；不计算人口增长、资源耗尽、农田补种、TC 停产或军事风险。所有时长为游戏时间。</p>
      </ToolFooter>
    </section>
  );
}
