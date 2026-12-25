import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { CalcDock } from './CalcDock';
import { Icon } from './Icon';
import { ToolPageHeader, type ToolHeadAction, type ToolRelatedLayout, type ToolRelatedLink } from './ToolPageHeader';
import { ManualShareLink, ToolFooter, ToolGrid } from './ToolShell';
import './calculator-shell.css';

export type CalculatorLoadState =
  | { readonly status: 'ready' }
  | {
      readonly status: 'loading';
      readonly label?: string;
      readonly skeleton?: boolean;
      readonly testId?: string;
    }
  | {
      readonly status: 'error';
      readonly title?: string;
      readonly message?: string;
      readonly retryLabel?: string;
      readonly onRetry: () => void;
      readonly testId?: string;
    };

export interface CalculatorManualShareConfig {
  readonly label: string;
  readonly value: string;
  readonly className?: string;
  readonly textarea?: boolean;
  readonly ariaLabel?: string;
}

export interface CalculatorHeaderConfig {
  readonly kicker?: string;
  readonly title: string;
  readonly titleId?: string;
  readonly description?: ReactNode;
  readonly crumb?: string;
  readonly flush?: boolean;
  readonly top?: ReactNode;
  readonly subnav?: ReactNode;
  readonly dock?: ComponentProps<typeof CalcDock>;
  readonly dockNode?: ReactNode;
  readonly actions?: ToolHeadAction[];
  readonly more?: ToolHeadAction[];
  readonly related?: { label?: string; links: ToolRelatedLink[] };
  readonly className?: string;
}

export interface CalculatorPageShellProps {
  readonly className: string;
  readonly pageTestId?: string;
  readonly loadingTestId?: string;
  readonly header: CalculatorHeaderConfig;
  readonly loadState?: CalculatorLoadState;
  readonly banners?: ReactNode;
  readonly manualShare?: CalculatorManualShareConfig;
  readonly gridClassName?: string;
  readonly form?: ReactNode;
  readonly result?: ReactNode;
  readonly gridChildren?: ReactNode;
  readonly bodyOverride?: ReactNode;
  readonly afterGrid?: ReactNode;
  readonly footer?: {
    readonly notes?: ReactNode;
    readonly layout?: 'default' | 'split-single';
    readonly className?: string;
    readonly dataT?: string;
    readonly related?: { label?: string; links: ToolRelatedLink[]; layout?: ToolRelatedLayout; hideLabelFromSR?: boolean };
  };
}

const cx = (...parts: readonly (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/** 计算器类工具共享页壳：收口页头、加载/错误态、手动分享回退聚焦、双栏与逃生舱及底栏。 */
export function CalculatorPageShell({
  className,
  pageTestId,
  loadingTestId,
  header,
  loadState = { status: 'ready' },
  banners,
  manualShare,
  gridClassName,
  form,
  result,
  gridChildren,
  bodyOverride,
  afterGrid,
  footer,
}: CalculatorPageShellProps) {
  const manualRef = useRef<HTMLDivElement>(null);
  const manualValue = manualShare?.value ?? '';

  useEffect(() => {
    if (!manualValue) return;
    const field = manualRef.current?.querySelector<HTMLTextAreaElement | HTMLInputElement>('textarea, input');
    if (!field) return;
    field.focus();
    field.select();
  }, [manualValue]);

  const baseHeaderProps = {
    kicker: header.kicker,
    title: header.title,
    titleId: header.titleId,
    description: header.description,
    crumb: header.crumb,
    flush: header.flush,
    top: header.top,
    subnav: header.subnav,
    className: header.className,
  };

  if (loadState.status === 'loading') {
    const showSkeleton = loadState.skeleton !== false;
    return (
      <section className={cx('pane calc-shell', className)} data-testid={loadState.testId ?? loadingTestId ?? pageTestId}>
        <ToolPageHeader {...baseHeaderProps} />
        <section className="calc-shell-state ds-panel" aria-busy="true">
          <p className="calc-shell-loading-text" role="status" aria-live="polite">
            {loadState.label ?? '正在加载方案数据…'}
          </p>
          {showSkeleton && (
            <div className="calc-shell-skeleton" aria-hidden="true">
              <div className="ds-skeleton-bar" />
              <div className="ds-skeleton-bar is-short" />
              <div className="ds-skeleton-bar" />
            </div>
          )}
        </section>
      </section>
    );
  }

  if (loadState.status === 'error') {
    return (
      <section className={cx('pane calc-shell', className)} data-testid={loadState.testId ?? loadingTestId ?? pageTestId}>
        <ToolPageHeader {...baseHeaderProps} />
        <section className="calc-shell-error ds-error-card" role="alert">
          <h2>{loadState.title ?? '数据加载失败'}</h2>
          <p>{loadState.message ?? '已保留链接中的条件。请检查网络后重试。'}</p>
          <button type="button" className="btn btn-primary" onClick={loadState.onRetry}>
            <Icon name="refresh-cw" />
            {loadState.retryLabel ?? '重试原方案'}
          </button>
        </section>
      </section>
    );
  }

  const resolvedDock = header.dock ? <CalcDock {...header.dock} /> : header.dockNode;
  const hasBodyOverride = bodyOverride !== undefined && bodyOverride !== null && bodyOverride !== false;

  return (
    <section className={cx('pane calc-shell', className)} data-testid={pageTestId}>
      <ToolPageHeader
        {...baseHeaderProps}
        dock={resolvedDock}
        actions={header.actions}
        more={header.more}
        related={header.related}
      />
      {manualShare && manualValue && (
        <div ref={manualRef} className="calc-shell-manual">
          <ManualShareLink
            label={manualShare.label}
            value={manualValue}
            className={cx('calc-shell-manual-field', manualShare.className)}
            textarea={manualShare.textarea}
            ariaLabel={manualShare.ariaLabel}
          />
        </div>
      )}
      {banners && <div className="calc-shell-banners">{banners}</div>}
      {hasBodyOverride ? bodyOverride : <ToolGrid className={gridClassName}>{gridChildren ?? <>{form}{result}</>}</ToolGrid>}
      {afterGrid}
      {footer && (
        <ToolFooter related={footer.related} layout={footer.layout} className={footer.className} dataT={footer.dataT}>
          {footer.notes}
        </ToolFooter>
      )}
    </section>
  );
}
