import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { Icon } from '../../../shared/ui/Icon';
import type { CustomBuildDraft } from './customBuildCodec';

/** 单栏未生成/待修正/求解失败时的就近摘要与生成底栏。 */
export function SandboxMobileSetupBar({
  draft,
  totalVillagers,
  solving,
  invalid,
  invalidText,
  ctaLabelZh = '生成开局方案',
  summarySubTextZh,
  solveFailed,
  onOpenSummary,
  onGenerate,
  onFix,
}: {
  draft: CustomBuildDraft;
  totalVillagers: number | null;
  solving: boolean;
  invalid: boolean;
  invalidText: string | null;
  ctaLabelZh?: string;
  summarySubTextZh?: string;
  solveFailed: boolean;
  onOpenSummary: () => void;
  onGenerate: () => void;
  onFix: () => void;
}) {
  const target = AGE_SHORT_ZH[draft.targetAge]!;
  if (solveFailed) {
    return (
      <div className="cbo-mobile-actions cbo-mobile-setup is-error" data-testid="cbo-mobile-setup-bar">
        <button type="button" className="cbo-mobile-secondary" onClick={onFix}>
          生成失败<small>返回修改</small>
        </button>
        <button type="button" className="cbo-mobile-primary" data-testid="cbo-mobile-generate" disabled={solving || invalid} onClick={onGenerate}>
          <Icon name="refresh-cw" /> 重试生成
        </button>
      </div>
    );
  }
  return (
    <div className={`cbo-mobile-actions cbo-mobile-setup${invalid ? ' is-invalid' : ''}`} data-testid="cbo-mobile-setup-bar">
      {invalid ? (
        <button type="button" className="cbo-mobile-secondary" data-testid="cbo-mobile-fix" onClick={onFix}>
          {invalidText ?? '待修正'}<small>去修正</small>
        </button>
      ) : (
        <button type="button" className="cbo-mobile-secondary" data-testid="cbo-mobile-summary-open" onClick={onOpenSummary}>
          {solving ? (
            <span className="cbo-mobile-secondary-main">正在实算…</span>
          ) : summarySubTextZh ? (
            <>
              <span className="num nw">{summarySubTextZh}</span>
              <small>查看摘要</small>
            </>
          ) : (
            <>
              <span className="num nw">维持生产所需 {totalVillagers ?? '—'} 人</span>
              <small>{target}时代 · 查看摘要</small>
            </>
          )}
        </button>
      )}
      <button type="button" className="cbo-mobile-primary" data-testid="cbo-mobile-generate" disabled={solving || invalid} onClick={onGenerate}>
        <Icon name={solving ? 'refresh-cw' : 'play'} /> {solving ? '正在实算…' : ctaLabelZh}
      </button>
    </div>
  );
}
