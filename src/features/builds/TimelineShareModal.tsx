import { useEffect, useRef, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import { sharePageUrl } from '../../domain/sharePage';
import { NumUnitText } from './NumUnitText';
import { shareCardBlob } from './shareCardImage';
import type { ShareCardModel } from './shareCard';

/** 分享卡弹层；DOM 与 data-t 钩子保持原时间线实现。 */
export function TimelineShareModal({
  open,
  card,
  boId,
  civ,
  spString,
  onClose,
}: {
  open: boolean;
  card: ShareCardModel;
  boId: string;
  civ: string;
  spString: string;
  onClose: () => void;
}) {
  const [cardUrl, setCardUrl] = useState<string | null>(null);
  const [themeTick, setThemeTick] = useState(0);
  const cardBlob = useRef<Blob | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const cardDlg = useRef<HTMLDivElement>(null);
  const fileName = `aoe2-${boId}${civ ? `-${civ}` : ''}.png`;
  const canSysShare = typeof navigator !== 'undefined' && typeof navigator.canShare === 'function';

  useEffect(() => {
    if (!open) return;
    cardDlg.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', onKey);
    const observer = new MutationObserver(() => setThemeTick((n) => n + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      window.removeEventListener('keydown', onKey);
      observer.disconnect();
      setCardUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      cardBlob.current = null;
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void shareCardBlob(card).then((blob) => {
      if (!live || !blob) return;
      cardBlob.current = blob;
      const nextUrl = URL.createObjectURL(blob);
      setCardUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    });
    return () => {
      live = false;
    };
  }, [open, card, themeTick]);

  if (!open) return null;
  const sysShare = async () => {
    const blob = cardBlob.current;
    if (!blob) return;
    const file = new File([blob], fileName, { type: 'image/png' });
    try {
      await navigator.share({ files: [file], title: card.title, url: sharePageUrl('/sandbox', spString, document.baseURI) });
    } catch {
      /* 用户取消或平台不支持：不提示 */
    }
  };
  return (
    <div className="tl-scrim" onClick={onClose}>
      <div ref={cardDlg} className="tl-sheet tl-cardsheet" role="dialog" aria-modal="true" aria-label="分享卡" onClick={(e) => e.stopPropagation()}>
        <div className="tl-sheet-head">
          <b>分享卡</b>
          <button type="button" className="tl-x" onClick={onClose} aria-label="关闭">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="tl-sheet-body">
          <figure className="tl-cardprev" data-t="share-card">
            <p className="tl-cardprev-title" data-t="card-title">
              <NumUnitText text={card.title} />
            </p>
            <ul>
              {card.cells.map((c, i) => (
                <li key={i} data-t={`card-cell-${i}`}>
                  <span className="k">{c.label}</span>
                  <b className={`tl-num tl-v${c.accent ? ' is-accent' : ''}`}>
                    {c.valueParts
                      ? c.valueParts.map((part, k) => [
                          k > 0 ? ' ' : null,
                          <span key={k} className={k === 0 && part.includes('（') ? 'is-wrap' : undefined}>
                            {k === 0 && part.includes('（') ? (
                              <>
                                <span>{part.slice(0, part.indexOf('（'))}</span>
                                <span>{part.slice(part.indexOf('（'))}</span>
                              </>
                            ) : (
                              part
                            )}
                          </span>,
                        ])
                      : c.value}
                  </b>
                  {c.sub && <span className="s">{c.sub}</span>}
                </li>
              ))}
            </ul>
            <figcaption data-t="card-basis">
              <NumUnitText text={card.basis} />
            </figcaption>
            <span className="tl-cardprev-url" data-t="card-url">
              {card.url}
            </span>
          </figure>
        </div>
        <div className="tl-sheet-foot">
          {cardUrl && (
            <a className="tl-ghost tl-dl" href={cardUrl} download={fileName} data-t="card-download">
              <Download size={16} aria-hidden /> 下载图片
            </a>
          )}
          {canSysShare && cardUrl && (
            <button type="button" className="tl-primary" onClick={sysShare}>
              <Share2 size={16} aria-hidden /> 分享图片
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
