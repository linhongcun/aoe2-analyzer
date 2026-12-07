import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { ToolRelated, type ToolRelatedLink } from './ToolPageHeader';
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
export function makeFieldHint(
  id: string,
  message: string | undefined,
  opts?: { className?: string; withIcon?: boolean; re?: RegExp },
) {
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

/** 响应式媒体查询订阅钩子。 */
export function useMediaQuery(query: string, defaultValue = false): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : defaultValue,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/** 首屏双栏：左条件、右结果。≤1023px 改为单栏，条件在前。 */
export function ToolGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={['tool-grid', className].filter(Boolean).join(' ')}>{children}</div>;
}

/** 双栏和通栏结果之后的口径说明与相关工具。 */
export function ToolFooter({ children, related }: { children?: ReactNode; related?: { label?: string; links: ToolRelatedLink[] } }) {
  const links = related?.links ?? [];
  if (children == null && links.length === 0) return null;
  return (
    <div className="tool-foot">
      {children != null && children !== false && <div className="tool-foot-notes ds-muted-sm">{children}</div>}
      {links.length > 0 && <ToolRelated label={related?.label} links={links} />}
    </div>
  );
}
