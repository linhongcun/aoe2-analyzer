import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { ToolRelated, type ToolRelatedLayout, type ToolRelatedLink } from './ToolPageHeader';
import './toolShell.css';

const DEFAULT_NUM_UNIT_RE = /(\d+(?:\.\d+)?(?:[–-]\d+(?:\.\d+)?)?(?:\s*(?:分钟|游戏秒|格|字|笔|生命|HP))?)/g;

/** 将文案中的数值与常见单位包裹为 .num.nw，避免窄屏折行。 */
export function renderNumText(text: string, re: RegExp = DEFAULT_NUM_UNIT_RE) {
  return text.split(re).map((part, index) =>
    index % 2 === 1 ? (
      <span className="num nw" key={index}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** 构造字段校验 aria 属性与内联错误提示节点。 */
export function makeFieldHint(id: string, message: string | undefined, opts?: { className?: string; withIcon?: boolean; re?: RegExp }) {
  if (!message) return { props: {} as { 'aria-invalid'?: true; 'aria-describedby'?: string }, hint: null as ReactNode };
  const content = renderNumText(message, opts?.re);
  return {
    props: { 'aria-invalid': true as const, 'aria-describedby': id },
    hint: (
      <span id={id} className={opts?.className ?? 'eco-field-error'}>
        {opts?.withIcon ? (
          <>
            <Icon name="triangle-alert" />
            <span>{content}</span>
          </>
        ) : (
          content
        )}
      </span>
    ),
  };
}

/** 构造 HashRouter 工具分享链接。 */
export function hashShareUrl(path: string, query: string, fromBase = false): string {
  const url = new URL(fromBase ? document.baseURI : window.location.href);
  if (fromBase) url.search = '';
  url.hash = `${path}?${query}`;
  return url.href;
}

/** 剪贴板不可用时的手动复制分享链接输入框。 */
export function ManualShareLink({
  label,
  value,
  className,
  textarea,
  ariaLabel,
}: {
  label: string;
  value: string;
  className: string;
  textarea?: boolean;
  ariaLabel?: string;
}) {
  if (!value) return null;
  return (
    <label className={className}>
      {label}
      {textarea ? (
        <textarea aria-label={ariaLabel} readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
      ) : (
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
      )}
    </label>
  );
}

export { useMediaQuery } from '../utils/useMediaQuery';

export interface FocusCalculatorControlOptions {
  readonly fallbackId?: string;
  readonly block?: ScrollLogicalPosition;
  readonly safeViewport?: boolean;
  readonly highlightAttr?: string;
}

const FOCUSABLE_CONTROL_SELECTOR = 'input:not(:disabled), select:not(:disabled), button:not(:disabled), textarea:not(:disabled), a[href], [tabindex]';

function measureSafeViewportBounds(): { top: number; bottom: number } {
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  const topbarRect = topbar?.getBoundingClientRect();
  const topbarBottom = topbar?.isConnected && topbarRect && topbarRect.height > 0 ? Math.max(0, topbarRect.bottom) : 0;
  const top = topbarBottom + 8;

  const actions = document.querySelector<HTMLElement>('.tool-head-actions');
  const actionsRect = actions?.getBoundingClientRect();
  const fixedBottom =
    actions?.isConnected && actionsRect && actionsRect.height > 0 && typeof getComputedStyle === 'function' && getComputedStyle(actions).position === 'fixed'
      ? actionsRect.top
      : window.innerHeight;
  return { top, bottom: Math.max(top, fixedBottom - 8) };
}

function scrollControlIntoSafeViewport(control: HTMLElement): void {
  const block =
    control.closest<HTMLElement>('.relic-conflict, .relic-field, .calc-field, label') ?? control;
  const { top, bottom } = measureSafeViewportBounds();
  const safeHeight = bottom - top;
  const blockRect = block.getBoundingClientRect();
  if (blockRect.top >= top && blockRect.bottom <= bottom) return;

  const targetRect = blockRect.height <= safeHeight ? blockRect : control.getBoundingClientRect();
  let delta = targetRect.top + targetRect.height / 2 - (top + safeHeight / 2);
  if (targetRect.top - delta < top) delta = targetRect.top - top;

  const nextY = Math.max(0, window.scrollY + delta);
  if (Math.abs(nextY - window.scrollY) > 0.5 && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: nextY, behavior: 'auto' });
  }
}

/** 统一计算器控件滚动定位与焦点恢复，供重置、纠错与返回输入复用。 */
export function focusCalculatorControl(id: string, opts?: FocusCalculatorControlOptions): boolean {
  if (typeof document === 'undefined') return false;
  const raw = document.getElementById(id) ?? (opts?.fallbackId ? document.getElementById(opts.fallbackId) : null);
  if (!raw) return false;
  const target = raw.matches(FOCUSABLE_CONTROL_SELECTOR) ? raw : (raw.querySelector<HTMLElement>(FOCUSABLE_CONTROL_SELECTOR) ?? raw);

  if (opts?.safeViewport) {
    scrollControlIntoSafeViewport(target);
  } else if (typeof target.scrollIntoView === 'function') {
    const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: opts?.block ?? 'center' });
  }

  if (opts?.highlightAttr) {
    const attr = opts.highlightAttr;
    target.setAttribute(attr, 'true');
    target.addEventListener('blur', () => target.removeAttribute(attr), { once: true });
  }
  target.focus({ preventScroll: true });
  return true;
}

/** 首屏双栏：左条件、右结果。≤1023px 改为单栏，条件在前。 */
export function ToolGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={['tool-grid', className].filter(Boolean).join(' ')}>{children}</div>;
}

/** 双栏和通栏结果之后的口径说明与相关工具。 */
export function ToolFooter({
  children,
  related,
  layout,
  className,
  dataT,
}: {
  children?: ReactNode;
  related?: { label?: string; links: ToolRelatedLink[]; layout?: ToolRelatedLayout; hideLabelFromSR?: boolean };
  layout?: 'default' | 'split-single';
  className?: string;
  dataT?: string;
}) {
  const links = related?.links ?? [];
  const hasNotes = children != null && children !== false;
  if (!hasNotes && links.length === 0) return null;
  const cls = ['tool-foot', layout === 'split-single' ? 'is-split-single' : '', className].filter(Boolean).join(' ');
  return (
    <div className={cls} data-t={dataT}>
      {hasNotes && <div className="tool-foot-notes ds-muted-sm">{children}</div>}
      {links.length > 0 && (
        <ToolRelated
          label={related?.label}
          links={links}
          layout={related?.layout}
          hideLabelFromSR={related?.hideLabelFromSR}
        />
      )}
    </div>
  );
}
