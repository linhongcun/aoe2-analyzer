import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import { civUniqueTechs, civUniqueUnitItems } from '../../../domain/civKit';
import { AGE_ZH } from '../../../domain/ratings';
import type { Civ } from '../../../domain/types';
import { CivIcon, TechIcon, UnitIcon } from '../../../shared/ui/art';
import { EntityPreviewShell } from '../../../shared/ui/EntityCatalogParts';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { uniqueUnitLabel } from '../logic/browse';
import { UniqueUnitText } from './uniqueUnitText';

interface CivPreviewPanelProps {
  detail: Civ | null;
  open: boolean;
  isDesktop: boolean;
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
}

export default function CivPreviewPanel({
  detail, open, isDesktop, core, corePending, coreError, detailPath,
  closeRef, panelRef, onClose, onOpenDetail, onOpenTool, onRetryCore,
}: CivPreviewPanelProps) {
  if (!detail) return null;
  const uniqueUnits = core ? civUniqueUnitItems(detail.en, core.units, core.fam) : [];
  const uniqueTechs = core ? civUniqueTechs(detail.en, core.techs) : [];
  const fallbackUu = uniqueUnitLabel(detail.uu);
  const primaryBonus = detail.bon[0] ?? '';
  const extraBonuses = detail.bon.slice(1);
  const sandboxTo = `/sandbox?civ=${encodeURIComponent(detail.en)}`;
  const formationsTo = `/formations?civ=${encodeURIComponent(detail.en)}`;

  return (
    <EntityPreviewShell
      id="civ-preview"
      titleId="civ-preview-title"
      titleText="文明速览"
      open={open}
      isDesktop={isDesktop}
      scrollKey={detail.en}
      panelRef={panelRef}
      closeRef={closeRef}
      onClose={onClose}
      headContent={<div className="ec-preview-head-titles"><h2 id="civ-preview-title">文明速览</h2></div>}
    >
      <div className="ds-row">
        <span className="civ-preview-crest"><CivIcon c={detail} alt="" /></span>
        <div className="ds-min-0">
          <h3 className="ds-title-md">{detail.zh}</h3>
          <small className="ds-muted-xs">{detail.en}</small>
          <p className="civ-type" data-ty={detail.ty[0]}>{detail.desc}</p>
        </div>
      </div>

      <div className="ec-preview-section">
        <h3>首条文明加成</h3>
        <p className="ec-preview-note">{primaryBonus ? <NumWrappedText text={primaryBonus} /> : '暂无文明加成资料。'}</p>
      </div>

      <div className="ec-preview-section">
        <h3>独特单位</h3>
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
        ) : (
          <p className="ec-preview-note">{fallbackUu ? <UniqueUnitText label={fallbackUu} /> : '独特单位资料暂缺。'}</p>
        )}
      </div>

      <div className="ec-preview-section">
        <h3>独特科技</h3>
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
          <p className="ec-preview-muted" role="status">正在加载科技资料…</p>
        ) : coreError ? (
          <div className="ds-row-wrap" role="status">
            <p className="ec-preview-muted">部分科技资料暂缺。</p>
            <button type="button" className="ec-retry-btn" onClick={onRetryCore}>重试</button>
          </div>
        ) : (
          <p className="ec-preview-muted">部分科技资料暂缺。</p>
        )}
      </div>

      <Link className="ec-detail-cta" to={detailPath} aria-label={`查看详情 ${detail.zh}`} onClick={(e) => onOpenDetail(detail.en, e)}>
        <span>查看详情</span>
        <Icon name="arrow-right" />
      </Link>

      <div className="ec-preview-section" data-testid="civ-preview-tools">
        <h3>{`用工具继续 · 带入${detail.zh}`}</h3>
        <div className="civ-preview-tool-links">
          <Link className="ec-tool-link" to={sandboxTo} aria-label={`沙盘 ${detail.zh}`} onClick={(e) => onOpenTool(detail.en, sandboxTo, e)}>
            <Icon name="compass" /><span>沙盘</span>
          </Link>
          <Link className="ec-tool-link" to={formationsTo} aria-label={`阵容推荐 建议 ${detail.zh}`} onClick={(e) => onOpenTool(detail.en, formationsTo, e)}>
            <Icon name="users" /><span>阵容推荐</span><span className="civ-tool-badge">建议</span>
          </Link>
        </div>
        <p className="ec-preview-muted">只带入文明。单位 PK 请先到阵容推荐选兵。</p>
      </div>

      <details key={detail.en} className="civ-preview-more">
        <summary>
          <span>其他文明加成与团队加成</span>
          <Icon name="chevron-down" className="ic civ-more-chevron" />
        </summary>
        <div className="civ-preview-more-body">
          {extraBonuses.length > 0 ? (
            <ul>{extraBonuses.map((line) => <li key={line}><NumWrappedText text={line} /></li>)}</ul>
          ) : detail.bon.length === 0 ? (
            <p className="ec-preview-muted">暂无文明加成资料。</p>
          ) : null}
          <h5>团队加成</h5>
          <p>{detail.tb ? <NumWrappedText text={detail.tb} /> : '暂无团队加成资料。'}</p>
        </div>
      </details>
    </EntityPreviewShell>
  );
}
