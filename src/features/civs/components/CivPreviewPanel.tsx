import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { civUniqueTechs, civUniqueUnitItems } from '../../../domain/civKit';
import { AGE_ZH } from '../../../domain/ratings';
import type { Civ } from '../../../domain/types';
import { CivIcon, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { uniqueUnitLabel } from '../logic/browse';
import { UniqueUnitText } from './uniqueUnitText';

interface CivPreviewPanelProps {
  detail: Civ | null;
  open: boolean;
  isDesktop: boolean;
  loadingRequirements: boolean;
  core: Core | null;
  corePending: boolean;
  coreError: boolean;
  detailPath: string;
  closeRef: RefObject<HTMLButtonElement>;
  panelRef: RefObject<HTMLElement>;
  onClose: () => void;
  onOpenDetail: (en: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onOpenTool: (en: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onRetryCore: () => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void;
}

export default function CivPreviewPanel({
  detail,
  open,
  isDesktop,
  loadingRequirements,
  core,
  corePending,
  coreError,
  detailPath,
  closeRef,
  panelRef,
  onClose,
  onOpenDetail,
  onOpenTool,
  onRetryCore,
  onKeyDown,
}: CivPreviewPanelProps) {
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [detail?.en, open]);

  const showPendingPlaceholder = isDesktop && loadingRequirements && !open;
  const showContent = open && detail !== null;

  const content = showPendingPlaceholder ? (
    <>
      <div className="civ-panel-head ds-row-between">
        <h2>文明速览</h2>
      </div>
      <div className="civ-panel-body">
        <p className="civ-help" role="status">
          条件待核对
        </p>
      </div>
    </>
  ) : showContent ? (
    (() => {
      const uniqueUnits = core ? civUniqueUnitItems(detail.en, core.units, core.fam) : [];
      const uniqueTechs = core ? civUniqueTechs(detail.en, core.techs) : [];
      const fallbackUu = uniqueUnitLabel(detail.uu);
      const primaryBonus = detail.bon[0] ?? '';
      const extraBonuses = detail.bon.slice(1);
      const sandboxTo = `/sandbox?civ=${encodeURIComponent(detail.en)}`;
      const formationsTo = `/formations?civ=${encodeURIComponent(detail.en)}`;

      return (
        <>
          <div className="civ-panel-head ds-row-between">
            <h2>文明速览</h2>
            <button ref={closeRef} type="button" className="civ-panel-close" aria-label="关闭速览" onClick={onClose}>
              关闭
            </button>
          </div>
          <div ref={bodyRef} className="civ-panel-body">
            <div className="civ-preview-id ds-row">
              <span className="civ-preview-crest">
                <CivIcon c={detail} alt="" />
              </span>
              <div>
                <h3>{detail.zh}</h3>
                <small className="civ-en ds-muted-sm">{detail.en}</small>
                <p className="civ-type" data-ty={detail.ty[0]}>
                  {detail.desc}
                </p>
              </div>
            </div>

            <div className="civ-preview-group">
              <h4>首条文明加成</h4>
              {primaryBonus ? (
                <p className="civ-preview-bonus">
                  <NumWrappedText text={primaryBonus} />
                </p>
              ) : (
                <p className="civ-help">暂无文明加成资料。</p>
              )}
            </div>

            <div className="civ-preview-group">
              <h4>独特单位</h4>
              {uniqueUnits.length > 0 ? (
                <ul className="civ-preview-kit-list" data-testid="civ-preview-unique-units">
                  {uniqueUnits.map(({ u, upgradeLabel }) => (
                    <li key={u.id} className="civ-preview-kit-item">
                      <UnitIcon u={u} />
                      <span className="civ-preview-kit-name">{u.zh}</span>
                      {upgradeLabel && <span className="civ-preview-kit-meta">{upgradeLabel}</span>}
                    </li>
                  ))}
                </ul>
              ) : fallbackUu ? (
                <p className="civ-uu">
                  <UniqueUnitText label={fallbackUu} />
                </p>
              ) : (
                <p className="civ-help">独特单位资料暂缺。</p>
              )}
            </div>

            <div className="civ-preview-group">
              <h4>独特科技</h4>
              {uniqueTechs.length > 0 ? (
                <ul className="civ-preview-kit-list" data-testid="civ-preview-unique-techs">
                  {uniqueTechs.map((tech) => (
                    <li key={tech.id} className="civ-preview-kit-item">
                      <TechIcon t={tech} />
                      <span className="civ-preview-kit-name">{tech.zh}</span>
                      <span className="civ-preview-kit-age nw">{AGE_ZH[tech.age] ?? ''}</span>
                    </li>
                  ))}
                </ul>
              ) : corePending ? (
                <p className="civ-help" role="status">
                  正在加载科技资料…
                </p>
              ) : coreError ? (
                <div className="civ-preview-partial" role="status">
                  <p className="civ-help">部分科技资料暂缺。</p>
                  <button type="button" className="civ-retry-btn" onClick={onRetryCore}>
                    重试
                  </button>
                </div>
              ) : (
                <p className="civ-help">部分科技资料暂缺。</p>
              )}
            </div>

            <Link
              className="civ-open-detail"
              to={detailPath}
              aria-label={`查看详情 ${detail.zh}`}
              onClick={(event) => onOpenDetail(detail.en, event)}
            >
              <span>查看详情</span>
              <Icon name="arrow-right" />
            </Link>

            <div className="civ-preview-tools" data-testid="civ-preview-tools">
              <h4>{`用工具继续 · 带入${detail.zh}`}</h4>
              <div className="civ-preview-tool-links">
                <Link
                  className="civ-tool-link"
                  to={sandboxTo}
                  aria-label={`沙盘 ${detail.zh}`}
                  onClick={(event) => onOpenTool(detail.en, sandboxTo, event)}
                >
                  <Icon name="compass" />
                  <span>沙盘</span>
                </Link>
                <Link
                  className="civ-tool-link"
                  to={formationsTo}
                  aria-label={`阵容推荐 建议 ${detail.zh}`}
                  onClick={(event) => onOpenTool(detail.en, formationsTo, event)}
                >
                  <Icon name="users" />
                  <span>阵容推荐</span>
                  <span className="civ-tool-badge">建议</span>
                </Link>
              </div>
              <p className="civ-help">只带入文明。单位 PK 请先到阵容推荐选兵。</p>
            </div>

            <details key={detail.en} className="civ-preview-more">
              <summary>
                <span>其他文明加成与团队加成</span>
                <Icon name="chevron-down" className="ic civ-more-chevron" />
              </summary>
              <div className="civ-preview-more-body">
                {extraBonuses.length > 0 ? (
                  <ul>
                    {extraBonuses.map((line) => (
                      <li key={line}>
                        <NumWrappedText text={line} />
                      </li>
                    ))}
                  </ul>
                ) : detail.bon.length === 0 ? (
                  <p className="civ-help">暂无文明加成资料。</p>
                ) : null}
                <h5>团队加成</h5>
                {detail.tb ? (
                  <p>
                    <NumWrappedText text={detail.tb} />
                  </p>
                ) : (
                  <p className="civ-help">暂无团队加成资料。</p>
                )}
              </div>
            </details>
          </div>
        </>
      );
    })()
  ) : null;

  if (isDesktop) {
    return (
      <aside
        ref={panelRef}
        id="civ-preview"
        className="civ-panel civ-preview ds-panel"
        hidden={!showContent && !showPendingPlaceholder}
        aria-label="文明速览"
      >
        {content}
      </aside>
    );
  }

  if (!showContent) {
    return <div id="civ-preview" className="civ-panel-shell" hidden />;
  }

  return (
    <>
      <div className="civ-drawer-scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef as RefObject<HTMLDivElement>}
        id="civ-preview"
        className="civ-panel civ-preview civ-drawer ds-panel"
        role="dialog"
        aria-modal="true"
        aria-label="文明速览"
        onKeyDown={onKeyDown}
      >
        {content}
      </div>
    </>
  );
}
