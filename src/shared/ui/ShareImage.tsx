import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { sharePageUrl, SITE_NAME } from '../../domain/sharePage';
import { Icon } from './Icon';
import '../styles/share.css';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function useDocumentTheme() {
  const read = () => (typeof document === 'undefined' ? 'light' : document.documentElement.dataset.theme || 'light');
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export interface ShareImageProps {
  title: string;
  stats: [string, string | number][];
  icon?: string;
  note: string;
  footerNote?: string;
  copyLabel?: string;
  /** 可选查询串覆写（例如详情页遇到非法 URL 参数时传入已清洗的静态查询串），未传时维持当前路由 search。 */
  searchOverride?: string;
  /** 可选外部辅助说明元素 ID，关联到生成与复制两个主操作按钮。 */
  describedBy?: string;
  /** 嵌入具名分享卡时使用普通容器，避免在 region 内重复嵌套 landmark。 */
  embedded?: boolean;
}
/** 与页面使用相同的文字/计算结果；只绘图，不重新推导战斗结论。 */
export default function ShareImage({
  title,
  stats,
  icon,
  note,
  footerNote,
  copyLabel = '复制页面链接',
  searchOverride,
  describedBy,
  embedded = false,
}: ShareImageProps) {
  const { pathname, search, key: locationKey } = useLocation();
  const [generated, setGenerated] = useState<{ signature: string; baseSignature: string; data: string }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copyReceipt, setCopyReceipt] = useState<{ seq: number; kind: 'success' | 'failure' | 'unavailable'; url: string; key: string } | null>(null);
  const theme = useDocumentTheme();
  const reqIdRef = useRef(0);
  const copyReqRef = useRef(0);
  const genBtnRef = useRef<HTMLButtonElement>(null);
  const prevBusyRef = useRef(false);
  const restoreFocusRef = useRef(false);
  const baseUri = typeof document === 'undefined' ? 'https://example.invalid/' : document.baseURI;
  const effectiveSearch = searchOverride !== undefined ? searchOverride : search;
  const url = sharePageUrl(pathname, effectiveSearch, baseUri);
  const resolvedFooter = footerNote ?? `数据版本 DE ${__DATA_SOURCES__.patch.build} · 模拟结果仅作参考`;
  // 复制回执严格绑定当前目标：对象切换产生新 history key、同条目改参改变 url，二者任一不符即绝不展示；目标一旦离开即在 layout 阶段永久作废，切回绝不复活；复制反馈与绘图错误完全分离。
  const activeCopyReceipt = copyReceipt && copyReceipt.url === url && copyReceipt.key === locationKey ? copyReceipt : null;
  const copyTargetRef = useRef(url);
  useIsomorphicLayoutEffect(() => {
    if (copyTargetRef.current === url) return;
    copyTargetRef.current = url;
    copyReqRef.current++;
    setCopyReceipt(null);
  }, [url]);
  const baseSignature = JSON.stringify([title, stats, icon ?? '', note, footerNote ?? '', url]);
  const signature = JSON.stringify([baseSignature, theme]);
  const baseSigRef = useRef(baseSignature);
  useIsomorphicLayoutEffect(() => {
    if (baseSigRef.current === baseSignature) return;
    baseSigRef.current = baseSignature;
    reqIdRef.current++;
    restoreFocusRef.current = false;
    setBusy(false);
    setError('');
    setGenerated(undefined);
  }, [baseSignature]);
  useEffect(() => {
    if (!restoreFocusRef.current) return undefined;
    const cancel = () => {
      restoreFocusRef.current = false;
    };
    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== genBtnRef.current) restoreFocusRef.current = false;
    };
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, [busy]);
  useEffect(() => {
    if (prevBusyRef.current && !busy && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      const active = document.activeElement;
      if (!active || active === document.body || active === document.documentElement) {
        genBtnRef.current?.focus({ preventScroll: true });
      }
    }
    prevBusyRef.current = busy;
  }, [busy]);
  useEffect(
    () => () => {
      reqIdRef.current++;
      copyReqRef.current++;
    },
    [],
  );
  const preview = generated?.signature === signature ? generated.data : undefined;
  const make = async (restoreFocus = false) => {
    const req = ++reqIdRef.current;
    if (restoreFocus) restoreFocusRef.current = true;
    setBusy(true);
    setError('');
    try {
      await document.fonts.ready;
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 630;
      const g = canvas.getContext('2d');
      if (!g) throw new Error('浏览器不支持图片绘制');
      const style = getComputedStyle(document.documentElement);
      const color = (key: string) => style.getPropertyValue(key).trim();
      const font = style.getPropertyValue('--font-sans').trim() || 'sans-serif';
      const serif = style.getPropertyValue('--font-serif').trim() || font;
      const num = style.getPropertyValue('--font-num').trim() || font;
      g.fillStyle = color('--color-bg');
      g.fillRect(0, 0, 1200, 630);
      const text = (value: string, x: number, y: number, size: number, max = 1080, family = font) => {
        let s = size;
        do {
          g.font = `600 ${s}px ${family}`;
          if (g.measureText(value).width <= max) break;
          s -= 2;
        } while (s > 14);
        g.fillText(value, x, y);
      };
      g.fillStyle = color('--color-muted');
      text(SITE_NAME, 60, 65, 26);
      g.fillStyle = color('--color-text');
      if (icon) {
        const image = new Image();
        image.src = new URL(icon, document.baseURI).href;
        await image.decode();
        g.drawImage(image, 60, 110, 90, 90);
      }
      text(title, icon ? 180 : 60, 172, 52, icon ? 960 : 1080, serif);
      stats.slice(0, 3).forEach(([label, value], i) => {
        const x = 60 + i * 370;
        g.fillStyle = color('--color-surface');
        g.fillRect(x, 245, 340, 155);
        g.strokeStyle = color('--color-border');
        g.strokeRect(x + 0.5, 245.5, 339, 154);
        g.fillStyle = color('--color-muted');
        text(label, x + 20, 285, 23, 300);
        g.fillStyle = color('--color-text');
        text(String(value), x + 20, 355, 46, 300, num);
      });
      g.fillStyle = color('--color-muted');
      text(note, 60, 465, 22);
      text(resolvedFooter, 60, 515, 22);
      text(url, 60, 578, 20);
      if (req === reqIdRef.current) setGenerated({ signature, baseSignature, data: canvas.toDataURL('image/png') });
    } catch (e) {
      if (req === reqIdRef.current) setError(e instanceof Error ? e.message : '图片生成失败，请重试');
    } finally {
      if (req === reqIdRef.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (busy || error || !generated || generated.signature === signature || generated.baseSignature !== baseSignature) return undefined;
    const redraw = window.setTimeout(() => void make(false), 0);
    return () => window.clearTimeout(redraw);
    // make 读取最新签名与主题；只需由签名变化触发，避免把生成函数本身变成重复依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, generated, busy, error, baseSignature]);

  const hasCopyAlert = activeCopyReceipt?.kind === 'failure' || activeCopyReceipt?.kind === 'unavailable';
  const showFallbackUrl = Boolean(error) || hasCopyAlert;
  const Wrapper = embedded ? 'div' : 'section';
  const wrapperProps = embedded ? { className: 'share-image' } : { className: 'share-image', 'aria-label': '分享此页' };

  return (
    <Wrapper {...wrapperProps}>
      <div className="share-actions">
        <button
          ref={genBtnRef}
          type="button"
          className="btn btn-primary"
          disabled={busy}
          aria-busy={busy ? 'true' : undefined}
          aria-describedby={describedBy}
          onClick={() => {
            void make(true);
          }}
        >
          <Icon name="image" />
          <span>{busy ? '生成中…' : '生成分享图'}</span>
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          aria-describedby={describedBy}
          onClick={() => {
            const request = ++copyReqRef.current;
            const current = () => copyReqRef.current === request;
            if (!navigator.clipboard) {
              setCopyReceipt({ seq: request, kind: 'unavailable', url, key: locationKey });
              return;
            }
            void navigator.clipboard
              .writeText(url)
              .then(() => {
                if (!current()) return;
                setCopyReceipt({ seq: request, kind: 'success', url, key: locationKey });
              })
              .catch(() => {
                if (!current()) return;
                setCopyReceipt({ seq: request, kind: 'failure', url, key: locationKey });
              });
          }}
        >
          <Icon name="link" />
          <span>{activeCopyReceipt?.kind === 'success' ? '链接已复制' : copyLabel}</span>
        </button>
      </div>
      {(error || hasCopyAlert) && (
        <div className="share-alerts">
          {error && <p role="alert">{error}</p>}
          {hasCopyAlert && (
            <p role="alert" data-t="share-copy-failure">
              {activeCopyReceipt.kind === 'unavailable' ? '浏览器无法自动复制，请使用下方链接' : '复制失败，请使用下方链接'}
            </p>
          )}
        </div>
      )}
      {preview && (
        <div className="share-preview">
          <img src={preview} width="1200" height="630" alt={`${title}分享图`} />
          <div className="share-preview-actions">
            <div className="share-preview-main-actions">
              <a className="share-download-link" href={preview} download="aoe2-share.png">
                下载 PNG
              </a>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setGenerated(undefined);
                  genBtnRef.current?.focus({ preventScroll: true });
                }}
              >
                收起图片
              </button>
            </div>
            <a className="share-open-link" href={url}>
              打开此分享链接
            </a>
          </div>
        </div>
      )}
      {showFallbackUrl && (
        <a className="share-fallback-link" href={url}>
          {url}
        </a>
      )}
    </Wrapper>
  );
}
