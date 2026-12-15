import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';
import type { FormationOriginBaseline } from '../logic/useFormationsOrigin';

interface FormationOriginBarProps {
  readonly origin: FormationOriginBaseline | null;
  readonly activeCivEn: string;
  readonly activeCivZh?: string;
  readonly changedLabels: readonly string[];
  readonly restoreAnnouncement: string;
  readonly onBackToCivDetail: () => void;
  readonly onRestoreOrigin: () => void;
}

export function FormationOriginBar({
  origin,
  activeCivEn,
  activeCivZh,
  changedLabels,
  restoreAnnouncement,
  onBackToCivDetail,
  onRestoreOrigin,
}: FormationOriginBarProps) {
  const originRef = useRef<HTMLDivElement>(null);

  if (!activeCivEn) return null;

  const hasChanges = Boolean(origin && changedLabels.length > 0);
  const currentCivLabel = activeCivZh ?? activeCivEn;

  const handleRestoreClick = () => {
    onRestoreOrigin();
    requestAnimationFrame(() => {
      originRef.current?.focus({ preventScroll: true });
    });
  };

  return (
    <section className="fm-origin-bar ds-panel" data-testid="fm-origin-bar" aria-label="来源与恢复">
      <div className="fm-origin-main">
        <div className="fm-origin-copy" ref={originRef} tabIndex={-1}>
          <div className="fm-origin-title-row">
            {origin ? (
              <>
                <span className="fm-origin-badge" data-testid="fm-origin-source">
                  <Icon name={origin.sourceKind === 'civ-detail' ? 'arrow-left' : 'link'} />
                  <span>{origin.sourceKind === 'civ-detail' ? `来自文明详情 · ${origin.civZh}` : `链接带入 · ${origin.civZh}`}</span>
                </span>
                {origin.sourceKind === 'civ-detail' && origin.onlyCiv && <span className="fm-origin-sub">只带入文明 · 默认封建时代</span>}
                {hasChanges && (
                  <span className="fm-origin-modified" data-testid="fm-origin-modified" aria-label={`已修改：${changedLabels.join('、')}`}>
                    已修改
                  </span>
                )}
              </>
            ) : (
              <span className="fm-origin-badge" data-testid="fm-origin-source">
                <Icon name="users" />
                <span>当前文明 · {currentCivLabel}</span>
              </span>
            )}
          </div>
        </div>

        <div className="fm-origin-actions">
          {hasChanges && (
            <button type="button" className="fm-btn fm-btn-sm fm-btn-primary" data-testid="fm-restore-origin" onClick={handleRestoreClick}>
              <Icon name="rotate-ccw" />
              <span>恢复带入</span>
            </button>
          )}
          {origin?.sourceKind === 'civ-detail' ? (
            <button type="button" className="fm-btn fm-btn-sm" data-testid="fm-origin-back" onClick={onBackToCivDetail}>
              <Icon name="arrow-left" />
              <span className="fm-origin-action-full">返回{origin.civZh}详情</span>
              <span className="fm-origin-action-short">返回详情</span>
            </button>
          ) : activeCivEn ? (
            <Link className="fm-origin-link" data-testid="fm-view-civ-detail" to={`/civ/${activeCivEn}`}>
              <span className="fm-origin-action-full">查看{currentCivLabel}详情</span>
              <span className="fm-origin-action-short">查看详情</span>
              <Icon name="chevron-right" />
            </Link>
          ) : null}
        </div>
      </div>

      <span className="sr-only" role="status" aria-live="polite" data-testid="fm-origin-live">
        {restoreAnnouncement}
      </span>
    </section>
  );
}
