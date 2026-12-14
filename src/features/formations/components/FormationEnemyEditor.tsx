import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { FormationCatalog } from '../../../domain/civFormations';
import {
  ENEMY_THREAT_KINDS,
  ENEMY_THREAT_LABELS,
  formatEnemyUnitLabel,
  listEnemyLandUnits,
  type EnemyIntel,
  type EnemyPartnerMode,
  type EnemyThreatKind,
} from '../../../domain/formationEnemyCatalog';
import type { Unit } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import { ENEMY_THREAT_META } from './FormationEnemyBar';

const AGE_OPTIONS = buildAgeOptions([2, 3, 4], { short: true });
const PARTNER_OPTIONS: ReadonlyArray<{ readonly value: EnemyPartnerMode; readonly label: string }> = [
  { value: 'unknown', label: '还不清楚' },
  { value: 'none', label: '只有主力' },
  { value: 'known', label: '已知搭档' },
];

interface FormationEnemyEditorProps {
  readonly initialEnemy: EnemyIntel;
  readonly catalog: FormationCatalog;
  readonly onSubmitKind: (kind: EnemyThreatKind, wing?: EnemyThreatKind) => void;
  readonly onSubmitSpecific: (enemy: Extract<EnemyIntel, { readonly mode: 'specific' }>) => void;
  readonly onCancel: () => void;
}

export function FormationEnemyEditor({ initialEnemy, catalog, onSubmitKind, onSubmitSpecific, onCancel }: FormationEnemyEditorProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  const initialKind = initialEnemy.mode === 'kind' ? initialEnemy.kind : undefined;
  const initialWing = initialEnemy.mode === 'kind' ? initialEnemy.wing : undefined;

  const [wingOpen, setWingOpen] = useState(Boolean(initialWing));
  const [draftCiv, setDraftCiv] = useState(initialEnemy.mode === 'specific' ? initialEnemy.civ : '');
  const [draftAge, setDraftAge] = useState<string>(initialEnemy.mode === 'specific' ? String(initialEnemy.age) : '');
  const [draftMainId, setDraftMainId] = useState<number | undefined>(initialEnemy.mode === 'specific' ? initialEnemy.mainUnitId : undefined);
  const [draftPartnerMode, setDraftPartnerMode] = useState<EnemyPartnerMode>(
    initialEnemy.mode === 'specific' ? initialEnemy.partnerMode : 'unknown',
  );
  const [draftPartnerId, setDraftPartnerId] = useState<number | undefined>(
    initialEnemy.mode === 'specific' ? initialEnemy.partnerUnitId : undefined,
  );

  // Focus editor heading after React commits visible DOM
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const parsedAge = draftAge === '2' || draftAge === '3' || draftAge === '4' ? (Number(draftAge) as 2 | 3 | 4) : undefined;

  const mainUnits = useMemo(
    () => (draftCiv && parsedAge ? listEnemyLandUnits(catalog, draftCiv, parsedAge) : []),
    [catalog, draftCiv, parsedAge],
  );
  const partnerUnits = useMemo(
    () => (draftCiv && parsedAge && draftMainId !== undefined ? listEnemyLandUnits(catalog, draftCiv, parsedAge, draftMainId) : []),
    [catalog, draftCiv, draftMainId, parsedAge],
  );

  const mainEntries = useMemo(() => mainUnits.map((u) => ({ u })), [mainUnits]);
  const partnerEntries = useMemo(() => partnerUnits.map((u) => ({ u })), [partnerUnits]);

  const selectedMain = useMemo(() => mainUnits.find((u) => u.id === draftMainId), [draftMainId, mainUnits]);
  const selectedPartner = useMemo(() => partnerUnits.find((u) => u.id === draftPartnerId), [draftPartnerId, partnerUnits]);

  const formatMainLabel = useCallback((u: Unit) => formatEnemyUnitLabel(catalog, u, mainUnits), [catalog, mainUnits]);
  const formatPartnerLabel = useCallback((u: Unit) => formatEnemyUnitLabel(catalog, u, partnerUnits), [catalog, partnerUnits]);

  const handleCivChange = (nextCiv: string) => {
    setDraftCiv(nextCiv);
    setDraftMainId(undefined);
    setDraftPartnerId(undefined);
    setDraftPartnerMode('unknown');
  };

  const handleAgeChange = (nextAge: string) => {
    setDraftAge(nextAge);
    setDraftMainId(undefined);
    setDraftPartnerId(undefined);
    setDraftPartnerMode('unknown');
  };

  const handleMainChange = (u: Unit) => {
    setDraftMainId(u.id);
    setDraftPartnerId(undefined);
  };

  const handlePartnerModeChange = (mode: EnemyPartnerMode) => {
    setDraftPartnerMode(mode);
    if (mode !== 'known') setDraftPartnerId(undefined);
  };

  const validationHint = !draftCiv || !parsedAge
    ? '先选择敌方文明和时代。'
    : !selectedMain
      ? '请按看到的兵阶选择主力。'
      : draftPartnerMode === 'known' && !selectedPartner
        ? '还需选择搭档，或改为“还不清楚”。'
        : null;

  const canSubmitSpecific = validationHint === null && Boolean(draftCiv && parsedAge && selectedMain);

  const handleSpecificSubmit = () => {
    if (!canSubmitSpecific || !parsedAge || !selectedMain) return;
    onSubmitSpecific({
      mode: 'specific',
      civ: draftCiv,
      age: parsedAge,
      mainUnitId: selectedMain.id,
      partnerMode: draftPartnerMode,
      ...(draftPartnerMode === 'known' && selectedPartner ? { partnerUnitId: selectedPartner.id } : {}),
      testSeenOnly: false,
    });
  };

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    if (event.defaultPrevented) return;
    // Layered Esc: if an inner picker dialog (.cp-panel / .up-panel) is open, let the inner picker handle Esc first
    if (document.querySelector('.cp-panel, .up-panel')) return;
    event.preventDefault();
    onCancel();
  };

  return (
    <section className="fm-enemy-editor" data-testid="fm-enemy-editor" aria-labelledby="fm-enemy-editor-title" onKeyDown={handleEditorKeyDown}>
      <div className="fm-enemy-editor-head">
        <h4 id="fm-enemy-editor-title" ref={headingRef} tabIndex={-1}>
          对面主要出什么
        </h4>
        <button type="button" className="fm-btn fm-btn-ghost" data-testid="fm-cancel-enemy" onClick={onCancel}>
          <Icon name="x" />
          <span>取消</span>
        </button>
      </div>

      <div className="fm-editor-block">
        <div className="fm-editor-block-head">
          <h5>只知道大类</h5>
          <span className="fm-editor-sub">单击立即查看应对建议，无需猜对方文明。</span>
        </div>
        <div className="fm-kind-grid" role="group" aria-label="敌方主要压力大类">
          {ENEMY_THREAT_KINDS.map((kind) => {
            const active = initialKind === kind;
            const meta = ENEMY_THREAT_META[kind];
            return (
              <button
                key={kind}
                type="button"
                className={`fm-kind-btn${active ? ' is-selected' : ''}`}
                data-testid={`fm-kind-${kind}`}
                aria-pressed={active}
                onClick={() => onSubmitKind(kind)}
              >
                <Icon name={meta.icon} />
                <span>{ENEMY_THREAT_LABELS[kind]}</span>
              </button>
            );
          })}
        </div>

        {initialKind && (
          <div className="fm-wing-row">
            {initialWing ? (
              <button
                type="button"
                className="fm-btn fm-btn-sm"
                data-testid="fm-remove-wing"
                onClick={() => {
                  setWingOpen(false);
                  onSubmitKind(initialKind);
                }}
              >
                移除搭档（{ENEMY_THREAT_LABELS[initialWing]}）
              </button>
            ) : (
              <button
                type="button"
                className="fm-btn fm-btn-sm"
                data-testid="fm-toggle-wing"
                aria-expanded={wingOpen}
                onClick={() => setWingOpen((open) => !open)}
              >
                补充搭档
              </button>
            )}
            {wingOpen && (
              <div className="fm-wing-grid" role="group" aria-label="敌方搭档大类">
                {ENEMY_THREAT_KINDS.filter((k) => k !== initialKind).map((wing) => {
                  const selected = initialWing === wing;
                  return (
                    <button
                      key={wing}
                      type="button"
                      className={`fm-kind-btn fm-wing-btn${selected ? ' is-selected' : ''}`}
                      data-testid={`fm-wing-${wing}`}
                      aria-pressed={selected}
                      onClick={() => onSubmitKind(initialKind, wing)}
                    >
                      {ENEMY_THREAT_LABELS[wing]}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="fm-editor-block fm-editor-specific">
        <div className="fm-editor-block-head">
          <h5>知道具体兵种</h5>
          <span className="fm-editor-sub">敌方时代独立校验，不预填我方时代；只列该文明该时代可用陆战兵。</span>
        </div>
        <div className="fm-specific-grid">
          <div className="fm-field">
            <label className="fm-field-label" htmlFor="fm-enemy-civ">
              敌方文明
            </label>
            <CivPicker
              id="fm-enemy-civ"
              label="敌方文明"
              value={draftCiv}
              emptyText="选择敌方文明"
              compactTrigger
              onChange={handleCivChange}
            />
          </div>
          <div className="fm-field">
            <span className="fm-field-label" id="fm-enemy-age-label">
              敌方时代
            </span>
            <AgePicker
              variant="inline"
              inlineStyle="segmented"
              label="敌方时代"
              labelledBy="fm-enemy-age-label"
              value={draftAge}
              options={AGE_OPTIONS}
              compact
              testId="fm-enemy-age"
              onChange={handleAgeChange}
            />
          </div>
          <div className="fm-field">
            <label className="fm-field-label" htmlFor="fm-enemy-main">
              敌方主力
            </label>
            <UnitPicker
              id="fm-enemy-main"
              label="敌方主力"
              civ={draftCiv || undefined}
              value={selectedMain}
              list={mainEntries}
              allowUnavailable={false}
              disabled={!draftCiv || !parsedAge}
              formatLabel={formatMainLabel}
              onChange={handleMainChange}
            />
          </div>
        </div>

        <div className="fm-partner-section">
          <span className="fm-field-label" id="fm-partner-mode-label">
            搭档情况
          </span>
          <div className="fm-partner-radios" role="radiogroup" aria-labelledby="fm-partner-mode-label" onKeyDown={radioKeyboard}>
            {PARTNER_OPTIONS.map((opt) => {
              const checked = draftPartnerMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  className={`fm-radio-btn${checked ? ' is-checked' : ''}`}
                  data-testid={`fm-partner-${opt.value}`}
                  onClick={() => handlePartnerModeChange(opt.value)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {draftPartnerMode === 'known' && (
            <div className="fm-field fm-partner-unit-field">
              <label className="fm-field-label" htmlFor="fm-enemy-partner">
                敌方搭档
              </label>
              <UnitPicker
                id="fm-enemy-partner"
                label="敌方搭档"
                civ={draftCiv || undefined}
                value={selectedPartner}
                list={partnerEntries}
                allowUnavailable={false}
                disabled={!selectedMain}
                formatLabel={formatPartnerLabel}
                onChange={(u) => setDraftPartnerId(u.id)}
              />
            </div>
          )}
        </div>

        <div className="fm-editor-foot">
          {validationHint ? (
            <p className="fm-editor-hint" role="status" data-testid="fm-editor-hint">
              {validationHint}
            </p>
          ) : (
            <p className="fm-editor-ready-hint" data-testid="fm-editor-ready-hint">
              只提交你确认过的兵种。
            </p>
          )}
          <div className="fm-editor-foot-actions">
            <button
              type="button"
              className="fm-btn fm-btn-primary"
              data-testid="fm-submit-enemy"
              disabled={!canSubmitSpecific}
              onClick={handleSpecificSubmit}
            >
              查看建议
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
