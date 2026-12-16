import { useState, type RefObject } from 'react';
import { civByEn } from '../../../data';
import type { FormationCatalog } from '../../../domain/civFormations';
import { ENEMY_THREAT_KINDS, ENEMY_THREAT_LABELS, type EnemyIntel, type EnemyThreatKind } from '../../../domain/formationEnemyCatalog';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon, type IconName } from '../../../shared/ui/Icon';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const PARTNER_LABELS = { unknown: '搭档未知', none: '只有主力', known: '已知搭档' } as const;

export const ENEMY_THREAT_META: Readonly<Record<EnemyThreatKind, { readonly sub: string; readonly icon: IconName }>> = {
  rush: { sub: '绕后切入', icon: 'footprints' },
  archer: { sub: '远程齐射', icon: 'bow-arrow' },
  skirm: { sub: '压制弓手', icon: 'shield' },
  spear: { sub: '拦截骑兵', icon: 'shield-half' },
  infantry: { sub: '贴身推进', icon: 'swords' },
  siege: { sub: '远程拆阵', icon: 'castle' },
};

interface FormationEnemyBarProps {
  readonly enemy: EnemyIntel;
  readonly catalog: FormationCatalog;
  readonly holdActive: boolean;
  readonly editorOpen: boolean;
  readonly headingRef?: RefObject<HTMLHeadingElement>;
  readonly triggerRef?: RefObject<HTMLButtonElement>;
  readonly onOpenEditor: () => void;
  readonly onSubmitKind: (kind: EnemyThreatKind, wing?: EnemyThreatKind) => void;
  readonly onClearEnemy: () => void;
  readonly onRestoreOriginal: () => void;
  readonly interactionDisabled?: boolean;
}

export function FormationEnemyBar({
  enemy,
  catalog,
  holdActive,
  editorOpen,
  headingRef,
  triggerRef,
  onOpenEditor,
  onSubmitKind,
  onClearEnemy,
  onRestoreOriginal,
  interactionDisabled = false,
}: FormationEnemyBarProps) {
  const [quickWingOpen, setQuickWingOpen] = useState(false);

  const statusTag = enemy.mode === 'none' ? '可选' : enemy.mode === 'specific' ? '已侦察' : enemy.wing ? '部分覆盖' : '按大类推演';

  const renderSummary = () => {
    if (enemy.mode === 'none') {
      return <p className="fm-enemy-bar-desc">只报看到的兵，选一个大类就能看建议，无需猜对方文明。</p>;
    }
    if (enemy.mode === 'kind') {
      const mainLabel = ENEMY_THREAT_LABELS[enemy.kind];
      const wingLabel = enemy.wing ? ENEMY_THREAT_LABELS[enemy.wing] : null;
      return (
        <div className="fm-enemy-summary" data-testid="fm-enemy-summary">
          <span className="fm-enemy-summary-main">
            {mainLabel}
            {wingLabel ? ` ＋ ${wingLabel}` : ''}
          </span>
          <span className="fm-enemy-summary-meta">{wingLabel ? '仅知两类 · 未确认具体兵种' : '仅知大类 · 敌方文明、时代和搭档未知'}</span>
        </div>
      );
    }
    const mainUnit = catalog.core.unitById[enemy.mainUnitId];
    const partnerUnit = enemy.partnerUnitId !== undefined ? catalog.core.unitById[enemy.partnerUnitId] : undefined;
    const civZh = civByEn(enemy.civ)?.zh ?? enemy.civ;
    return (
      <div className="fm-enemy-summary" data-testid="fm-enemy-summary">
        <span className="fm-enemy-summary-units">
          <span className="fm-enemy-unit-pill">
            {mainUnit && <UnitIcon u={mainUnit} />}
            <span>{mainUnit?.zh ?? enemy.mainUnitId}</span>
          </span>
          {partnerUnit && (
            <>
              <span className="fm-enemy-plus" aria-hidden="true">
                ＋
              </span>
              <span className="fm-enemy-unit-pill">
                <UnitIcon u={partnerUnit} />
                <span>{partnerUnit.zh}</span>
              </span>
            </>
          )}
        </span>
        <span className="fm-enemy-summary-meta">
          {civZh} · {AGE_FULL[enemy.age]} · {PARTNER_LABELS[enemy.partnerMode]}
          {enemy.partnerMode === 'unknown' && enemy.testSeenOnly ? ' · 仅测所见（未计未知搭档）' : ''}
        </span>
      </div>
    );
  };

  const quickKindControls = !editorOpen && (
    <div className="fm-quick-kind-wrap" data-testid="fm-quick-kind-wrap">
      <div className="fm-quick-kind-grid" role="group" aria-label="快速选择对手主力大类">
        {ENEMY_THREAT_KINDS.map((kind) => {
          const active = enemy.mode === 'kind' && enemy.kind === kind;
          return (
            <button
              key={kind}
              type="button"
              className={`fm-quick-kind-card${active ? ' is-selected' : ''}`}
              data-testid={`fm-quick-kind-${kind}`}
              aria-pressed={active}
              disabled={interactionDisabled}
              onClick={() => {
                setQuickWingOpen(false);
                onSubmitKind(kind);
              }}
            >
              <span className="fm-quick-kind-icon" aria-hidden="true">
                <Icon name={ENEMY_THREAT_META[kind].icon} />
              </span>
              <span className="fm-quick-kind-copy">
                <b>{ENEMY_THREAT_LABELS[kind]}</b>
              </span>
            </button>
          );
        })}
      </div>

      {enemy.mode === 'kind' && (
        <div className="fm-wing-row">
          {enemy.wing ? (
            <button
              type="button"
              className="fm-btn fm-btn-sm"
              data-testid="fm-quick-remove-wing"
              disabled={interactionDisabled}
              onClick={() => {
                setQuickWingOpen(false);
                onSubmitKind(enemy.kind);
              }}
            >
              移除搭档（{ENEMY_THREAT_LABELS[enemy.wing]}）
            </button>
          ) : (
            <button
              type="button"
              className="fm-btn fm-btn-sm"
              data-testid="fm-quick-toggle-wing"
              aria-expanded={quickWingOpen}
              disabled={interactionDisabled}
              onClick={() => setQuickWingOpen((open) => !open)}
            >
              补充搭档
            </button>
          )}
          {quickWingOpen && !enemy.wing && (
            <div className="fm-wing-grid" role="group" aria-label="快速选择对手搭档大类">
              {ENEMY_THREAT_KINDS.filter((k) => k !== enemy.kind).map((wing) => (
                <button
                  key={wing}
                  type="button"
                  className="fm-kind-btn fm-wing-btn"
                  data-testid={`fm-quick-wing-${wing}`}
                  disabled={interactionDisabled}
                  onClick={() => {
                    setQuickWingOpen(false);
                    onSubmitKind(enemy.kind, wing);
                  }}
                >
                  {ENEMY_THREAT_LABELS[wing]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <section
      className={`fm-enemy-bar${enemy.mode === 'none' ? ' is-empty' : ' has-intel'}${interactionDisabled ? ' is-awaiting-age' : ''}`}
      data-testid="fm-enemy-bar"
      aria-labelledby="fm-enemy-heading"
    >
      <div className="fm-enemy-bar-main">
        <div className="fm-enemy-bar-copy">
          <div className="fm-enemy-title-row">
            <h4 id="fm-enemy-heading" ref={headingRef} tabIndex={-1} className="fm-enemy-bar-title">
              <Icon name="eye" />
              <span>对手主力</span>
            </h4>
            <span className={`fm-enemy-status-tag${enemy.mode !== 'none' ? ' is-active' : ''}`} data-testid="fm-enemy-status-tag">
              {statusTag}
            </span>
          </div>
          {renderSummary()}
        </div>

        {quickKindControls}

        <div className="fm-enemy-bar-actions">
          {enemy.mode === 'none' ? (
            <button
              ref={triggerRef}
              type="button"
              className="fm-btn fm-btn-primary"
              data-testid="fm-open-enemy-editor"
              aria-expanded={editorOpen}
              disabled={interactionDisabled}
              onClick={onOpenEditor}
            >
              填写具体兵种
            </button>
          ) : (
            <>
              <button
                ref={triggerRef}
                type="button"
                className="fm-btn"
                data-testid="fm-edit-enemy"
                aria-expanded={editorOpen}
                disabled={interactionDisabled}
                onClick={onOpenEditor}
              >
                更改敌情
              </button>
              <button type="button" className="fm-btn fm-btn-ghost" data-testid="fm-clear-enemy" disabled={interactionDisabled} onClick={onClearEnemy}>
                清空敌情
              </button>
            </>
          )}
        </div>
      </div>

      {holdActive && (
        <div className="fm-hold-banner" role="status" data-testid="fm-hold-banner">
          <span>保留了你选用的组合</span>
          <button type="button" className="fm-btn fm-btn-sm" data-testid="fm-restore-original" disabled={interactionDisabled} onClick={onRestoreOriginal}>
            <Icon name="rotate-ccw" />
            <span>还原原组合</span>
          </button>
        </div>
      )}
    </section>
  );
}
