import { useLayoutEffect, type CSSProperties, type MouseEvent as ReactMouseEvent, type MutableRefObject } from 'react';
import { Link } from 'react-router-dom';
import { img } from '../../../shared/ui/art';
import { treePreviewShell } from '../logic/previewLayout';
import { TREE_PREVIEW_CARD_ID, type TreePreviewActiveSession } from './useTreeNodePreview';

const ICON_DIR = { u: 'units', t: 'techs', b: 'buildings' } as const;

export function TreeNodePreviewCard({
  active,
  cardRef,
  onClose,
  onMeasure,
  onPointerEnter,
  onPointerLeave,
  onDetailClick,
}: {
  active: TreePreviewActiveSession;
  cardRef: MutableRefObject<HTMLDivElement | null>;
  onClose: () => void;
  onMeasure: (width: number, height: number) => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onDetailClick: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
}) {
  const { model } = active;
  const touch = treePreviewShell(active.input) === 'bottom-sheet';

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const measure = () => onMeasure(el.offsetWidth, el.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active.key, active.input, cardRef, onMeasure]);

  const style: CSSProperties | undefined = touch
    ? undefined
    : active.layout
      ? {
          left: active.layout.x,
          top: active.layout.y,
          width: active.layout.width,
          maxHeight: active.layout.maxHeight,
          visibility: 'visible',
        }
      : { left: 0, top: 0, width: 'min(320px, calc(100vw - 24px))', visibility: 'hidden' };

  return (
    <div
      id={TREE_PREVIEW_CARD_ID}
      ref={cardRef}
      className={`tnp-card${touch ? ' tnp-touch' : ' tnp-anchored'}`}
      data-testid="tree-node-preview"
      data-input={active.input}
      data-placement={touch ? 'bottom' : (active.layout?.placement ?? 'measuring')}
      role={touch ? 'region' : 'tooltip'}
      aria-label={touch ? `科技树节点预览：${model.zh}` : undefined}
      style={style}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className="tnp-body">
        <div className="tnp-head">
          <img className="tnp-icon" src={img(`${ICON_DIR[active.entityKind]}/${model.pic}.webp`)} alt="" width={44} height={44} decoding="async" />
          <div className="tnp-titlebox">
            <div className="tnp-title">{model.zh}</div>
            <div className="tnp-sub">
              {model.en} · {model.typeLabel}
            </div>
          </div>
        </div>
        <p className="tnp-summary">{model.summary}</p>
        <div className="tnp-status">
          {model.statusLines.map((line) => (
            <div className="tnp-status-line" key={line}>
              {line}
            </div>
          ))}
        </div>
        {(model.costParts.length > 0 || model.time) && (
          <div className="tnp-values">
            <div className="tnp-values-title">目录基础值</div>
            <div className="tnp-value-grid">
              {model.costParts.length > 0 && (
                <div className="tnp-value-col">
                  <div className="tnp-value-label">{model.costLabel}</div>
                  <div className="tnp-value-numbers">
                    {model.costParts.map((part) => (
                      <span className="num nw" key={part.res}>
                        {part.value} {part.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {model.time && (
                <div className="tnp-value-col">
                  <div className="tnp-value-label">{model.time.label}</div>
                  <div className="tnp-value-numbers">
                    <span className="num nw">{model.time.seconds} 秒</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {touch && (
        <div className="tnp-actions">
          <button type="button" className="tnp-close" aria-label="关闭预览" onClick={onClose}>
            关闭
          </button>
          <Link className="tnp-detail" to={model.detailTo} onClick={onDetailClick}>
            查看详情
          </Link>
        </div>
      )}
    </div>
  );
}
