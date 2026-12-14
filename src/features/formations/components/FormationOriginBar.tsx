import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';
import type { FormationOriginBaseline } from '../logic/useFormationsOrigin';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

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
  const [detailsOpen, setDetailsOpen] = useState(true);
  const originRef = useRef<HTMLDivElement>(null);

  if (!activeCivEn) return null;

  const hasChanges = Boolean(origin && changedLabels.length > 0);
  const currentCivLabel = activeCivZh ?? activeCivEn;
  const detailsId = 'fm-origin-details';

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
          {origin ? (
            <>
              <div className="fm-origin-title-row">
                <span className="fm-origin-badge" data-testid="fm-origin-source">
                  <Icon name={origin.sourceKind === 'civ-detail' ? 'arrow-left' : 'link'} />
                  <span>{origin.sourceKind === 'civ-detail' ? `来自文明详情 · ${origin.civZh}` : `链接带入 · ${origin.civZh}`}</span>
                </span>
                {origin.onlyCiv && <span className="fm-origin-sub">只带入文明 · 默认封建时代</span>}
                {hasChanges && (
                  <span className="fm-origin-modified" data-testid="fm-origin-modified">
                    已修改
                  </span>
                )}
              </div>
              {hasChanges && (
                <p className="fm-origin-changed-line" data-testid="fm-origin-changed">
                  已改动 · {changedLabels.join('、')}
                </p>
              )}
            </>
          ) : (
            <div className="fm-origin-title-row">
              <span className="fm-origin-badge" data-testid="fm-origin-source">
                <Icon name="users" />
                <span>当前文明 · {currentCivLabel}</span>
              </span>
            </div>
          )}
        </div>

        <div className="fm-origin-actions">
          {hasChanges && (
            <button
              type="button"
              className="fm-btn fm-btn-sm"
              data-testid="fm-origin-toggle"
              aria-expanded={detailsOpen}
              aria-controls={detailsId}
              onClick={() => setDetailsOpen((open) => !open)}
            >
              <span>{detailsOpen ? '收起来源说明' : '查看恢复说明'}</span>
              <Icon name={detailsOpen ? 'chevron-up' : 'chevron-down'} />
            </button>
          )}
          {origin?.sourceKind === 'civ-detail' ? (
            <button type="button" className="fm-btn fm-btn-sm" data-testid="fm-origin-back" onClick={onBackToCivDetail}>
              <Icon name="arrow-left" />
              <span>返回{origin.civZh}详情</span>
            </button>
          ) : activeCivEn ? (
            <Link className="fm-origin-link" data-testid="fm-view-civ-detail" to={`/civ/${activeCivEn}`}>
              <span>查看{currentCivLabel}详情</span>
              <Icon name="chevron-right" />
            </Link>
          ) : null}
        </div>
      </div>

      {origin && hasChanges && detailsOpen && (
        <div id={detailsId} className="fm-origin-restore-box" data-testid="fm-origin-restore-box">
          <div className="fm-origin-restore-copy">
            <p>
              恢复到{origin.civZh} · {AGE_FULL[origin.initialAge]} · {origin.initialRouteLabel}。
            </p>
            <p className="fm-origin-restore-sub">
              {origin.onlyCiv
                ? '清除后来填写的敌情和调整。'
                : origin.hasEnemyOrAction
                  ? '同时恢复原链接带入的组合、敌情与显式选择，清除后来额外修改。'
                  : '清除后来填写的敌情、调整与额外选择。'}
            </p>
          </div>
          <button type="button" className="fm-btn fm-btn-sm fm-btn-primary" data-testid="fm-restore-origin" onClick={handleRestoreClick}>
            <Icon name="rotate-ccw" />
            <span>恢复带入</span>
          </button>
        </div>
      )}

      <span className="sr-only" role="status" aria-live="polite" data-testid="fm-origin-live">
        {restoreAnnouncement}
      </span>
    </section>
  );
}
