import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { FormationCatalog } from '../../../domain/civFormations';
import { formatEnemyUnitLabel, listEnemyLandUnits, type EnemyIntel, type EnemyPartnerMode } from '../../../domain/formationEnemyCatalog';
import type { Unit } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { UnitPicker } from '../../../shared/ui/UnitPicker';

const AGE_OPTIONS = buildAgeOptions([2, 3, 4], { short: true });
const PARTNER_OPTIONS: ReadonlyArray<{ readonly value: EnemyPartnerMode; readonly label: string }> = [
  { value: 'unknown', label: '还不清楚' },
  { value: 'none', label: '只有主力' },
  { value: 'known', label: '已知搭档' },
];

interface FormationEnemyEditorProps {
  readonly initialEnemy: EnemyIntel;
  readonly draftCiv: string;
  readonly catalog: FormationCatalog;
  readonly onSubmitSpecific: (enemy: Extract<EnemyIntel, { readonly mode: 'specific' }>) => void;
  readonly onCancel: () => void;
}

export function FormationEnemyEditor({ initialEnemy, draftCiv, catalog, onSubmitSpecific, onCancel }: FormationEnemyEditorProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const editingSpecific = initialEnemy.mode === 'specific' && !draftCiv;

  const [civ] = useState(draftCiv || (editingSpecific ? initialEnemy.civ : ''));
  const [draftAge, setDraftAge] = useState<string>(editingSpecific ? String(initialEnemy.age) : '');
  const [draftMainId, setDraftMainId] = useState<number | undefined>(editingSpecific ? initialEnemy.mainUnitId : undefined);
  const [draftPartnerMode, setDraftPartnerMode] = useState<EnemyPartnerMode | undefined>(editingSpecific ? initialEnemy.partnerMode : undefined);
  const [draftPartnerId, setDraftPartnerId] = useState<number | undefined>(editingSpecific ? initialEnemy.partnerUnitId : undefined);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const parsedAge = draftAge === '2' || draftAge === '3' || draftAge === '4' ? (Number(draftAge) as 2 | 3 | 4) : undefined;

  const mainUnits = useMemo(
    () => (civ && parsedAge ? listEnemyLandUnits(catalog, civ, parsedAge) : []),
    [catalog, civ, parsedAge],
  );
  const partnerUnits = useMemo(
    () => (civ && parsedAge && draftMainId !== undefined ? listEnemyLandUnits(catalog, civ, parsedAge, draftMainId) : []),
    [catalog, civ, draftMainId, parsedAge],
  );

  const mainEntries = useMemo(() => mainUnits.map((u) => ({ u })), [mainUnits]);
  const partnerEntries = useMemo(() => partnerUnits.map((u) => ({ u })), [partnerUnits]);

  const selectedMain = useMemo(() => mainUnits.find((u) => u.id === draftMainId), [draftMainId, mainUnits]);
  const selectedPartner = useMemo(() => partnerUnits.find((u) => u.id === draftPartnerId), [draftPartnerId, partnerUnits]);

  const formatMainLabel = useCallback((u: Unit) => formatEnemyUnitLabel(catalog, u, mainUnits), [catalog, mainUnits]);
  const formatPartnerLabel = useCallback((u: Unit) => formatEnemyUnitLabel(catalog, u, partnerUnits), [catalog, partnerUnits]);

  const handleAgeChange = (nextAge: string) => {
    setDraftAge(nextAge);
    setDraftMainId(undefined);
    setDraftPartnerId(undefined);
  };

  const handleMainChange = (u: Unit) => {
    setDraftMainId(u.id);
    setDraftPartnerId(undefined);
  };

  const handlePartnerModeChange = (mode: EnemyPartnerMode) => {
    setDraftPartnerMode(mode);
    if (mode !== 'known') setDraftPartnerId(undefined);
  };

  const validationHint = !civ
    ? '先在上方选择对手文明。'
    : !parsedAge
      ? '先选敌方时代，再按侦察结果选择主力。'
      : !selectedMain
        ? '请按看到的兵阶选择主力。'
        : !draftPartnerMode || (draftPartnerMode === 'known' && !selectedPartner)
          ? '还需选择搭档，或改为“还不清楚”。'
          : null;

  const canSubmitSpecific = validationHint === null && Boolean(civ && parsedAge && selectedMain && draftPartnerMode);

  const handleSpecificSubmit = () => {
    if (!canSubmitSpecific || !parsedAge || !selectedMain || !draftPartnerMode) return;
    onSubmitSpecific({
      mode: 'specific',
      civ,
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
    if (document.querySelector('.cp-panel, .up-panel')) return;
    event.preventDefault();
    onCancel();
  };

  return (
    <section className="fm-enemy-editor" data-testid="fm-enemy-editor" aria-labelledby="fm-enemy-editor-title" onKeyDown={handleEditorKeyDown}>
      <div className="fm-enemy-editor-head">
        <div>
          <h4 id="fm-enemy-editor-title" ref={headingRef} tabIndex={-1}>
            具体敌情
          </h4>
          <p className="fm-editor-sub">不预填敌方时代、主力或搭档；只提交你确认过的兵种。</p>
        </div>
        <button type="button" className="fm-btn fm-btn-ghost" data-testid="fm-cancel-enemy" onClick={onCancel}>
          <Icon name="x" />
          <span>取消</span>
        </button>
      </div>

      <div className="fm-editor-block fm-editor-specific">
        <div className="fm-specific-grid">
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
              civ={civ || undefined}
              value={selectedMain}
              list={mainEntries}
              allowUnavailable={false}
              disabled={!civ || !parsedAge}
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
                  tabIndex={checked || (!draftPartnerMode && opt.value === 'unknown') ? 0 : -1}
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
                civ={civ || undefined}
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
