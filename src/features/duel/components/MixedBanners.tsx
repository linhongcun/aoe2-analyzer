/** issue 1635：混编模式顶部状态横幅（从 MixedDuel 抽离，零语义与 DOM 契约变化）。 */
import type { RefObject } from 'react';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import { isLegacyMixedRule, LEGACY_MIXED_RULE_LABELS, MIXED_RULE_LABEL } from '../../../domain/mixedFight';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import { Loading } from '../../../shared/ui/widgets';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { MixedFieldError } from '../logic/mixedDuel';
import { buildMixedHeroBannerErrors } from '../logic/mixedHeroPolicy';

export type MixedNotice = { kind: 'status' | 'error'; text: string };

export function MixedBanners({
  bPending = false,
  canQuickPickB = false,
  bBannerTriggerRef,
  onOpenPickB,
  legacy,
  dataMismatch,
  dataVersion,
  input,
  ready,
  loadError,
  notice,
  protocolErrors,
  viewError,
  fields,
  configErrorRef,
  onUpgrade,
  onResetBroken,
  onConfirmDataVersion,
  onRetry,
  onFocusField,
}: {
  bPending?: boolean;
  canQuickPickB?: boolean;
  bBannerTriggerRef?: RefObject<HTMLButtonElement>;
  onOpenPickB?: () => void;
  legacy: boolean;
  dataMismatch: boolean;
  dataVersion: string;
  input: MixedDuelInput;
  ready: boolean;
  loadError: boolean;
  notice: MixedNotice | null;
  protocolErrors: readonly string[];
  viewError: string;
  fields: readonly MixedFieldError[];
  configErrorRef: RefObject<HTMLElement>;
  onUpgrade: () => void;
  onResetBroken: () => void;
  onConfirmDataVersion: () => void;
  onRetry: () => void;
  onFocusField: (id: string) => void;
}) {
  const legacyRuleLabel = isLegacyMixedRule(input.rule) ? LEGACY_MIXED_RULE_LABELS[input.rule] : input.rule;
  const { nonHeroErrors, heroBanners } = buildMixedHeroBannerErrors(fields);
  const bannerErrors = [...heroBanners, ...nonHeroErrors];
  return (
    <>
      {legacy && (
        <section className="mix-warning mix-upgrade" aria-labelledby="mix-upgrade-title">
          <h2 id="mix-upgrade-title">旧混编链接可升级至新平地规则</h2>
          <p>
            此链接保存于「{legacyRuleLabel}」。已完整保留双方文明、时代、科技、数量与行序；升级后将按「{MIXED_RULE_LABEL}」重新计算（单侧{' '}
            <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>以内运行 2D 逐单位仿真，超限自动回落快速解析引擎）。
          </p>
          {dataMismatch && (
            <p>
              同时将切换为当前站点固定数据（<span className="num nw">DE {DATA_SOURCES.patch?.build ?? '未知'}</span>）重新校验并计算。
            </p>
          )}
          <button type="button" className="pri" disabled={!ready} onClick={onUpgrade}>
            按新规则载入并计算
          </button>
        </section>
      )}
      {bPending && canQuickPickB && (
        <div className="mix-info mix-b-pending-banner" role="status" data-testid="mix-b-pending-banner">
          <p>A 方已带入。可选推荐阵容或手动配置 B 方。</p>
          {onOpenPickB && (
            <button
              ref={bBannerTriggerRef}
              type="button"
              className="mix-quick-load-btn"
              data-testid="mix-b-pending-load-trigger"
              onClick={onOpenPickB}
            >
              <Icon name="scale" className="ic" />
              <span>从推荐阵容选 B 方对手（保留当前 A 方）</span>
            </button>
          )}
        </div>
      )}
      {notice && !(notice.kind === 'error' && !!bannerErrors.length && ready) && (
        <p role={notice.kind === 'error' ? 'alert' : 'status'} className={notice.kind === 'error' ? 'mix-error' : 'mix-info'}>
          {notice.text}
        </p>
      )}
      {!!protocolErrors.length && (
        <section className="mix-error" role="alert" aria-label="链接失效">
          <h2>混编链接失效，未回退为默认对决</h2>
          <ul>
            {protocolErrors.map((message, i) => (
              <li key={i}>{message}</li>
            ))}
          </ul>
          <details>
            <summary>查看保留的原始链接</summary>
            <textarea aria-label="原始混编链接" readOnly value={window.location.href} rows={5} />
          </details>
          <button type="button" onClick={onResetBroken}>
            重新配置双方（清空损坏方案）
          </button>
        </section>
      )}
      {dataMismatch && !legacy && !protocolErrors.length && (
        <section className="mix-warning" role="alert">
          <h2>链接数据版本与当前站点不同</h2>
          <p>无法回放旧版本战果。确认后将保留输入，按当前数据重新校验。</p>
          <details>
            <summary>查看双方数据标识</summary>
            <p className="mix-pin">链接：{input.data}</p>
            <p className="mix-pin">当前：{dataVersion}</p>
          </details>
          <button type="button" disabled={!ready} onClick={onConfirmDataVersion}>
            确认使用当前数据重新校验
          </button>
        </section>
      )}
      {!ready &&
        (loadError ? (
          <p role="alert" className="mix-error">
            资料加载失败，链接与输入均保留。
            <button type="button" onClick={onRetry}>
              重试资料
            </button>
          </p>
        ) : (
          <Loading />
        ))}
      {viewError && (
        <section role="alert" tabIndex={-1} ref={configErrorRef} className="mix-error">
          {viewError}
          <button type="button" onClick={onRetry}>
            重试资料
          </button>
        </section>
      )}
      {!!bannerErrors.length && ready && (
        <section className="mix-error" aria-label="配置错误" role="alert" tabIndex={-1} ref={configErrorRef}>
          {notice?.kind === 'error' && <p>{notice.text}</p>}
          <h2>请修正配置后再计算</h2>
          <ul>
            {bannerErrors.map((error, i) => (
              <li key={`${error.field}-${i}`}>
                <button type="button" className="mix-error-link" onClick={() => onFocusField(error.field)}>
                  {error.message}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
