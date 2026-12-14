import type { RefObject } from 'react';
import { civByEn } from '../../../data';
import type { FormationCatalog } from '../../../domain/civFormations';
import { ENEMY_THREAT_LABELS, type EnemyIntel } from '../../../domain/formationEnemyCatalog';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const PARTNER_LABELS = { unknown: '搭档未知', none: '只有主力', known: '已知搭档' } as const;

interface FormationEnemyBarProps {
  readonly enemy: EnemyIntel;
  readonly catalog: FormationCatalog;
  readonly holdActive: boolean;
  readonly editorOpen: boolean;
  readonly headingRef?: RefObject<HTMLHeadingElement>;
  readonly triggerRef?: RefObject<HTMLButtonElement>;
  readonly onOpenEditor: () => void;
  readonly onClearEnemy: () => void;
  readonly onRestoreOriginal: () => void;
}

export function FormationEnemyBar({
  enemy,
  catalog,
  holdActive,
  editorOpen,
  headingRef,
  triggerRef,
  onOpenEditor,
  onClearEnemy,
  onRestoreOriginal,
}: FormationEnemyBarProps) {
  const renderSummary = () => {
    if (enemy.mode === 'none') {
      return <p className="fm-enemy-bar-desc">可选。只报一个大类，也能看应对建议。</p>;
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
          <span className="fm-enemy-summary-meta">仅知大类 · 敌方文明、时代和搭档未知</span>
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

  return (
    <section className="fm-enemy-bar" data-testid="fm-enemy-bar" aria-labelledby="fm-enemy-heading">
      <div className="fm-enemy-bar-main">
        <div className="fm-enemy-bar-copy">
          <h4 id="fm-enemy-heading" ref={headingRef} tabIndex={-1} className="fm-enemy-bar-title">
            <Icon name="eye" />
            <span>对面主要出什么</span>
          </h4>
          {renderSummary()}
        </div>
        <div className="fm-enemy-bar-actions">
          {enemy.mode === 'none' ? (
            <button
              ref={triggerRef}
              type="button"
              className="fm-btn fm-btn-primary"
              data-testid="fm-open-enemy-editor"
              aria-expanded={editorOpen}
              onClick={onOpenEditor}
            >
              填写敌情
            </button>
          ) : (
            <>
              <button
                ref={triggerRef}
                type="button"
                className="fm-btn"
                data-testid="fm-edit-enemy"
                aria-expanded={editorOpen}
                onClick={onOpenEditor}
              >
                更改敌情
              </button>
              <button type="button" className="fm-btn fm-btn-ghost" data-testid="fm-clear-enemy" onClick={onClearEnemy}>
                清空敌情
              </button>
            </>
          )}
        </div>
      </div>
      {holdActive && (
        <div className="fm-hold-banner" role="status" data-testid="fm-hold-banner">
          <span>保留了你选用的组合</span>
          <button type="button" className="fm-btn fm-btn-sm" data-testid="fm-restore-original" onClick={onRestoreOriginal}>
            <Icon name="rotate-ccw" />
            <span>还原原组合</span>
          </button>
        </div>
      )}
    </section>
  );
}
