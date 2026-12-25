/** 单位 PK 结果分享图。沿用 ShareImage 的绘制/复制回执状态机，但按结果区契约在图内省略过长地址并写明战报口径。 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { sharePageUrl, SITE_NAME } from '../../../domain/sharePage';
import { Icon } from '../../../shared/ui/Icon';
import '../../../shared/styles/share.css';

const SHARE_IMAGE_MODE_COPY = {
  sim2d: {
    button: '生成分享图',
    note: '图片记录本局终局，不随播放位置变化。',
  },
  'analytic-fallback': {
    button: '生成分享图',
    note: '图片记录本局估算结果及未计入的条件。',
  },
  'static-fallback': {
    button: '生成对照图',
    note: '图片只记录静态对照。',
  },
} as const;

function useDocumentTheme() {
  const read = () => (typeof document === 'undefined' ? 'light' : document.documentElement.dataset.theme || 'light');
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

export interface DuelShareImageProps {
  title: string;
  stats: [string, string | number][];
  icon?: string;
  note: string;
  mode?: 'sim2d' | 'analytic-fallback' | 'static-fallback';
}

function wrapCanvasText(g: CanvasRenderingContext2D, value: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const ch of value) {
    const next = line + ch;
    if (line && g.measureText(next).width > maxWidth) {
      lines.push(line);
      line = ch.trimStart();
      if (lines.length === maxLines) break;
    } else line = next;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && lines[maxLines - 1] !== value) {
    const last = lines[maxLines - 1]!;
    if (g.measureText(value).width > maxWidth || lines.join('').length < value.length) lines[maxLines - 1] = `${last.slice(0, Math.max(0, last.length - 1))}…`;
  }
  return lines;
}

/** 与页面使用相同的文字/计算结果；只绘图，不重新推导战斗结论。 */
export default function DuelShareImage({ title, stats, icon, note, mode = 'sim2d' }: DuelShareImageProps) {
  const modeCopy = SHARE_IMAGE_MODE_COPY[mode];
  const { pathname, search, key: locationKey } = useLocation();
  const [generated, setGenerated] = useState<{ signature: string; baseSignature: string; data: string }>();
  const [errorState, setErrorState] = useState<{ signature: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyReceipt, setCopyReceipt] = useState<{ seq: number; kind: 'success' | 'failure' | 'unavailable'; url: string; key: string } | null>(null);
  const theme = useDocumentTheme();
  const reqIdRef = useRef(0);
  const copyReqRef = useRef(0);
  const url = sharePageUrl(pathname, search, typeof document === 'undefined' ? 'https://example.invalid/' : document.baseURI);
  const activeCopyReceipt = copyReceipt && copyReceipt.url === url && copyReceipt.key === locationKey ? copyReceipt : null;
  const copyTargetRef = useRef(url);
  useLayoutEffect(() => {
    if (copyTargetRef.current === url) return;
    copyTargetRef.current = url;
    copyReqRef.current++;
    setCopyReceipt(null);
  }, [url]);
  const baseSignature = JSON.stringify([title, stats, note, mode, url]);
  const signature = JSON.stringify([baseSignature, theme]);
  const preview = generated?.signature === signature ? generated.data : undefined;
  const error = errorState?.signature === signature ? errorState.message : '';
  const make = async () => {
    const req = ++reqIdRef.current;
    setBusy(true);
    setErrorState(null);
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
      g.font = `600 22px ${font}`;
      wrapCanvasText(g, note, 1080, 2).forEach((line, index) => g.fillText(line, 60, 448 + index * 30));
      text(modeCopy.note, 60, 526, 21);
      text(`数据版本 DE ${__DATA_SOURCES__.patch.build} · 模拟结果仅作参考 · 完整配置链接可在结果页复制，打开后按配置重新计算`, 60, 572, 20);
      if (req === reqIdRef.current) setGenerated({ signature, baseSignature, data: canvas.toDataURL('image/png') });
    } catch (e) {
      if (req === reqIdRef.current) setErrorState({ signature, message: e instanceof Error ? e.message : '图片生成失败，请重试' });
    } finally {
      if (req === reqIdRef.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (busy || error || !generated || generated.signature === signature || generated.baseSignature !== baseSignature) return undefined;
    const redraw = window.setTimeout(() => void make(), 0);
    return () => window.clearTimeout(redraw);
    // make 读取最新签名与主题；只需由签名变化触发，避免把生成函数本身变成重复依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, generated, busy, error, baseSignature]);

  return (
    <section className="share-image" aria-label="分享此页">
      <div className="share-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          aria-busy={busy ? 'true' : undefined}
          onClick={() => {
            void make();
          }}
        >
          <Icon name="image" />
          <span>{busy ? '正在生成图片…' : error ? '重新生成图片' : modeCopy.button}</span>
        </button>
        <button
          type="button"
          className="btn btn-secondary"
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
          <span>{activeCopyReceipt?.kind === 'success' ? '链接已复制' : '复制页面链接'}</span>
        </button>
      </div>
      <p className="note share-image-note">{modeCopy.note}</p>
      {(error || activeCopyReceipt?.kind === 'failure' || activeCopyReceipt?.kind === 'unavailable') && (
        <div className="share-alerts">
          {error && <p role="alert">{error}</p>}
          {(activeCopyReceipt?.kind === 'failure' || activeCopyReceipt?.kind === 'unavailable') && (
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
              <button type="button" className="btn btn-secondary" onClick={() => setGenerated(undefined)}>
                收起图片
              </button>
            </div>
            <a className="share-open-link" href={url}>
              打开此分享链接
            </a>
          </div>
        </div>
      )}
      {(error || (activeCopyReceipt && activeCopyReceipt.kind !== 'success')) && (
        <a className="share-fallback-link" href={url}>
          {url}
        </a>
      )}
    </section>
  );
}
