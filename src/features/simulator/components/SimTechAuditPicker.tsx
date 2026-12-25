import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { civByEn } from '../../../data';
import { trainingUnitAge } from '../../../domain/availabilityAge';
import { baseUnit, isElite, type Families, type FamilyEntry } from '../../../domain/family';
import { AGE_ZH } from '../../../domain/ratings';
import { AUDIT_PRESETS, formatAuditOppSpec, type ResolvedAuditOpponent } from '../../../domain/simTechAudit';
import { resolveFormSwitchTarget, resolveTierSwitchTarget } from '../../../domain/simWorkbench';
import { parseAuditOppToken, type AuditOppSpec } from '../../../domain/simWorkbenchCodec';
import type { Tech, Unit } from '../../../domain/types';
import { FORM_KIND_META, resolveUnitOrFormFromMap } from '../../../domain/unitForm';
import { AgePicker, buildAgeOptions, type AgeNum } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { UnitPicker } from '../../../shared/ui/UnitPicker';

type PickerTab = 'era' | 'all' | 'custom';
type DraftTier = 'empty' | 'c' | 'f' | 'explicit';
interface AuditPickerDraft {
  uid?: number;
  civ?: string;
  age?: AgeNum;
  tier: DraftTier;
  explicitTechs?: readonly number[];
}
const HEADER_SAFE_TOP = 64;

export interface SimTechAuditPickerProps {
  myAge: number;
  unitList: readonly FamilyEntry[];
  unitById: Record<number, Unit>;
  techById: Record<number, Tech>;
  fam: Families;
  opponent: ResolvedAuditOpponent;
  activeOppParam: string | null;
  onSelectOpp: (oppParam: string, notice?: string) => void;
  focusSelectRef?: React.RefObject<HTMLButtonElement>;
}

function draftFromOpponent(opponent: ResolvedAuditOpponent, rawParam: string | null): AuditPickerDraft {
  if (opponent.status === 'ready') {
    if (Array.isArray(opponent.spec.techs)) {
      return opponent.selectedTechIds.length > 0
        ? { uid: opponent.resolved.unit.id, civ: opponent.spec.civ, age: opponent.spec.age as AgeNum, tier: 'explicit', explicitTechs: [...opponent.selectedTechIds] }
        : { uid: opponent.resolved.unit.id, civ: opponent.spec.civ, age: opponent.spec.age as AgeNum, tier: 'empty' };
    }
    return { uid: opponent.resolved.unit.id, civ: opponent.spec.civ, age: opponent.spec.age as AgeNum, tier: opponent.spec.techs === 'f' ? 'f' : 'c' };
  }
  const parsed = rawParam ? parseAuditOppToken(rawParam) : null;
  if (parsed?.ok) {
    const { spec } = parsed;
    if (Array.isArray(spec.techs) && spec.techs.length > 0) {
      return { uid: spec.uid, civ: spec.civ, age: spec.age as AgeNum, tier: 'explicit', explicitTechs: [...spec.techs] };
    }
    return { uid: spec.uid, civ: spec.civ, age: spec.age as AgeNum, tier: spec.techs === 'f' ? 'f' : spec.techs === 'c' ? 'c' : 'empty' };
  }
  return { tier: 'c' };
}

export function SimTechAuditPicker({
  myAge, unitList, unitById, techById, fam, opponent, activeOppParam, onSelectOpp, focusSelectRef,
}: SimTechAuditPickerProps) {
  const [tab, setTab] = useState<PickerTab>('era');
  const [customNotice, setCustomNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<AuditPickerDraft>(() => draftFromOpponent(opponent, activeOppParam));
  const [prevOppKey, setPrevOppKey] = useState(activeOppParam);
  if (prevOppKey !== activeOppParam) {
    setPrevOppKey(activeOppParam);
    if (activeOppParam) {
      setDraft(draftFromOpponent(opponent, activeOppParam));
    } else {
      setDraft({ tier: 'c' });
      setCustomNotice(null);
    }
  }

  const civWrapRef = useRef<HTMLDivElement>(null);
  const [civFlipUp, setCivFlipUp] = useState(false);

  // 动态约束非 fixed CivPicker 弹层最大高度与上翻方向，防短视口裁切与跳滚。
  useLayoutEffect(() => {
    const wrap = civWrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const panel = wrap.querySelector<HTMLElement>('.cp-panel');
      const trigger = wrap.querySelector<HTMLElement>('.cp-trigger');
      if (!panel || !trigger) { setCivFlipUp(false); return; }
      const rect = trigger.getBoundingClientRect();
      const below = Math.floor(window.innerHeight - rect.bottom - 12);
      const above = Math.floor(rect.top - HEADER_SAFE_TOP - 12);
      const flip = below < 280 && above > below;
      setCivFlipUp(flip);
      const avail = flip ? above : below;
      wrap.style.setProperty('--audit-cp-max-h', `${Math.min(440, Math.max(220, avail))}px`);
    };
    const obs = new MutationObserver(measure);
    obs.observe(wrap, { childList: true, subtree: true });
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      obs.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
    };
  }, [tab]);

  const eraPresets = useMemo(() => {
    const matched = AUDIT_PRESETS.filter((p) => p.age === myAge);
    return matched.length ? matched : AUDIT_PRESETS;
  }, [myAge]);
  const visiblePresets = tab === 'all' ? AUDIT_PRESETS : eraPresets;

  const draftResolved = useMemo(() => (draft.uid ? resolveUnitOrFormFromMap(unitById, draft.uid) : null), [draft.uid, unitById]);
  const draftOwner = draftResolved?.owner;
  const isSubform = Boolean(draftResolved?.isSubform);
  const baseOwner = draftOwner ? baseUnit(draftOwner, fam) : undefined;
  const hasElite = Boolean(baseOwner && fam.eliteOf[baseOwner.id]);
  const eliteActive = Boolean(draftOwner && isElite(draftOwner, fam));
  const form = draftOwner?.form;
  const formMeta = form ? FORM_KIND_META[form.kind] : null;
  const allowedCivs = draftOwner?.civs ?? [];
  const validCiv = draft.civ && allowedCivs.includes(draft.civ) ? draft.civ : '';
  const minAge = draftOwner && validCiv ? trainingUnitAge(validCiv, draftOwner.id, draftOwner.age) : (draftOwner?.age ?? 1);
  const ageValues = useMemo<AgeNum[]>(() => ([1, 2, 3, 4] as const).filter((a) => a >= minAge), [minAge]);
  const ageOptions = useMemo(() => buildAgeOptions(ageValues), [ageValues]);
  const activeExplicitIds = draft.tier === 'explicit' && draft.explicitTechs?.length
    ? draft.explicitTechs
    : opponent.status === 'ready' && Array.isArray(opponent.spec.techs) && opponent.selectedTechIds.length > 0
      ? opponent.selectedTechIds
      : null;

  const emitCustom = (next: AuditPickerDraft, notice?: string) => {
    setDraft(next);
    setCustomNotice(notice ?? null);
    if (!next.uid || !next.civ || !next.age) return;
    const target = resolveUnitOrFormFromMap(unitById, next.uid);
    if (!target || !target.owner.civs.includes(next.civ)) return;
    const min = trainingUnitAge(next.civ, target.owner.id, target.owner.age);
    if (next.age < min) return;
    const techs: AuditOppSpec['techs'] = next.tier === 'explicit' && next.explicitTechs?.length
      ? [...next.explicitTechs]
      : next.tier === 'empty' || next.tier === 'explicit'
        ? []
        : next.tier;
    onSelectOpp(formatAuditOppSpec({ uid: next.uid, civ: next.civ, age: next.age, techs }), notice);
  };

  const applyTargetUnitId = (targetId: number) => {
    const target = resolveUnitOrFormFromMap(unitById, targetId);
    if (!target) return;
    const owner = target.owner;
    const nextCiv = draft.civ && owner.civs.includes(draft.civ) ? draft.civ : owner.civs[0];
    const min = nextCiv ? trainingUnitAge(nextCiv, owner.id, owner.age) : owner.age;
    const rawAge = draft.age && draft.age >= min ? draft.age : (min as AgeNum);
    const keepExplicit = draft.tier === 'explicit' && Boolean(draft.explicitTechs?.length);
    const nextTier: DraftTier = keepExplicit ? 'explicit' : draft.tier === 'f' && rawAge < 4 ? 'c' : draft.tier;
    const notice = draft.civ && !owner.civs.includes(draft.civ)
      ? `原对手文明无法训练${target.unit.zh}，已切换为${civByEn(nextCiv ?? '')?.zh ?? nextCiv ?? ''}。`
      : !keepExplicit && draft.tier === 'f' && rawAge < 4
        ? '已改用当前时代满科。'
        : undefined;
    emitCustom({ uid: target.unit.id, civ: nextCiv, age: rawAge, tier: nextTier, explicitTechs: keepExplicit ? draft.explicitTechs : undefined }, notice);
  };

  const handleTierSwitch = (targetTier: 'base' | 'elite') => {
    if (!draftResolved) return;
    const targetId = resolveTierSwitchTarget(draftResolved, fam, targetTier);
    if (targetId !== null) applyTargetUnitId(targetId);
  };

  const handleFormSwitch = (targetForm: 'main' | 'sub') => {
    if (!draftResolved) return;
    const targetId = resolveFormSwitchTarget(draftResolved, targetForm);
    if (targetId !== null) applyTargetUnitId(targetId);
  };

  const handleCivChange = (en: string) => {
    if (!en || !draftOwner) { setDraft((d) => ({ ...d, civ: en })); return; }
    const min = trainingUnitAge(en, draftOwner.id, draftOwner.age);
    const nextAge = draft.age && draft.age >= min ? draft.age : (min as AgeNum);
    const keepExplicit = draft.tier === 'explicit' && Boolean(draft.explicitTechs?.length);
    const nextTier: DraftTier = keepExplicit ? 'explicit' : draft.tier === 'f' && nextAge < 4 ? 'c' : draft.tier;
    emitCustom({ ...draft, civ: en, age: nextAge, tier: nextTier }, !keepExplicit && draft.tier === 'f' && nextAge < 4 ? '已改用当前时代满科。' : undefined);
  };

  const handleAgeChange = (val: string) => {
    const nextAge = Number(val) as AgeNum;
    const keepExplicit = draft.tier === 'explicit' && Boolean(draft.explicitTechs?.length);
    if (!keepExplicit && draft.tier === 'f' && nextAge < 4) {
      emitCustom({ ...draft, age: nextAge, tier: 'c', explicitTechs: undefined }, '已改用当前时代满科。');
      return;
    }
    emitCustom({ ...draft, age: nextAge });
  };

  const handleTechPresetChange = (tier: 'empty' | 'c' | 'f') => {
    if (tier === 'f' && draft.age !== 4) {
      emitCustom({ ...draft, age: 4, tier: 'f', explicitTechs: undefined }, '已切换至帝王时代。');
      return;
    }
    emitCustom({ ...draft, tier, explicitTechs: undefined });
  };

  const isCustomIncomplete = !draft.uid || !validCiv || !draft.age;

  return (
    <div className="sta-picker" data-t="sta-picker">
      <div className="sta-picker-bar">
        <div className="sta-seg" role="group" aria-label="对手选择方式">
          <button ref={focusSelectRef} type="button" className="sta-btn" aria-pressed={tab === 'era'} onClick={() => setTab('era')}>
            本时代
          </button>
          <button type="button" className="sta-btn" aria-pressed={tab === 'all'} onClick={() => setTab('all')}>
            全部 <span className="num nw">8 组</span>
          </button>
          <button type="button" className="sta-btn" aria-pressed={tab === 'custom'} onClick={() => setTab('custom')}>
            自选
          </button>
        </div>
        <span className="sta-picker-hint">按各自时代满科</span>
      </div>

      {tab !== 'custom' ? (
        <div className="sta-preset-grid" role="group" aria-label="常见对手预设">
          {visiblePresets.map((p) => {
            const active = activeOppParam === p.opp;
            const sameEra = p.age === myAge;
            return (
              <button
                key={p.id}
                type="button"
                className={`sta-preset-btn${sameEra ? ' is-same-era' : ''}`}
                aria-pressed={active}
                data-preset-id={p.id}
                onClick={() => { setCustomNotice(null); onSelectOpp(p.opp); }}
              >
                <span className="sta-preset-l1">{p.line1}</span>
                <span className="sta-preset-l2">{p.line2}</span>
                {active && <Icon name="check" className="ic sta-preset-check" />}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="sta-custom" data-t="sta-custom">
          <div className="sta-custom-grid">
            <div className="sta-field">
              <label className="sta-label" htmlFor="sta-opp-unit">对手单位</label>
              <UnitPicker
                id="sta-opp-unit" label="对手单位" value={draftOwner} list={unitList}
                onChange={(u) => applyTargetUnitId(u.id)} allowUnavailable={false} portalClassName="sim-audit-portal"
              />
            </div>
            <div className="sta-field">
              <label className="sta-label" htmlFor="sta-opp-civ">对手文明</label>
              <div ref={civWrapRef} className={`sta-civ-wrap${civFlipUp ? ' is-flip-up' : ''}`}>
                <CivPicker
                  id="sta-opp-civ" label="对手文明" value={validCiv} allowed={draftOwner ? allowedCivs : undefined}
                  onChange={handleCivChange} disabled={!draftOwner} fixedPopover={false} emptyText={draftOwner ? '请选择文明' : '先选单位'}
                />
              </div>
            </div>
            <div className="sta-field">
              <label className="sta-label" htmlFor="sta-opp-age">对手时代</label>
              {ageValues.length === 1 && ageValues[0] ? (
                <div id="sta-opp-age" className="sta-static-age" role="status">{AGE_ZH[ageValues[0]]}</div>
              ) : (
                <AgePicker
                  id="sta-opp-age" variant="popover" label="对手时代"
                  value={draft.age && ageValues.includes(draft.age) ? String(draft.age) : ''}
                  options={ageOptions} onChange={handleAgeChange} disabled={!draftOwner || !validCiv} portalClassName="sim-audit-portal"
                />
              )}
            </div>
          </div>

          {(hasElite || (form && formMeta)) && (
            <div className="sta-variant-row">
              {hasElite && (
                <div className="sta-variant-group">
                  <span className="sta-label">档位</span>
                  <div className="sta-seg" role="radiogroup" aria-label="对手普通或精锐" onKeyDown={radioKeyboard}>
                    <button type="button" role="radio" className="sta-btn" aria-checked={!eliteActive} tabIndex={!eliteActive ? 0 : -1} onClick={() => handleTierSwitch('base')}>普通</button>
                    <button type="button" role="radio" className="sta-btn" aria-checked={eliteActive} tabIndex={eliteActive ? 0 : -1} onClick={() => handleTierSwitch('elite')}>精锐</button>
                  </div>
                </div>
              )}
              {form && formMeta && (
                <div className="sta-variant-group">
                  <span className="sta-label">形态</span>
                  <div className="sta-seg" role="radiogroup" aria-label="对手单位形态" onKeyDown={radioKeyboard}>
                    <button type="button" role="radio" className="sta-btn" aria-checked={!isSubform} tabIndex={!isSubform ? 0 : -1} onClick={() => handleFormSwitch('main')}>{formMeta.mainLabel}</button>
                    <button type="button" role="radio" className="sta-btn" aria-checked={isSubform} tabIndex={isSubform ? 0 : -1} onClick={() => handleFormSwitch('sub')}>{formMeta.subLabel}</button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="sta-tier-row">
            <span className="sta-label">对手科技</span>
            <div className="sta-seg" role="group" aria-label="对手科技">
              <button type="button" className="sta-btn" aria-pressed={draft.tier === 'empty' && !activeExplicitIds} onClick={() => handleTechPresetChange('empty')}>未点科技</button>
              <button type="button" className="sta-btn" aria-pressed={draft.tier === 'c' && !activeExplicitIds} onClick={() => handleTechPresetChange('c')}>当前时代满科</button>
              <button type="button" className="sta-btn" aria-pressed={draft.tier === 'f' && !activeExplicitIds} onClick={() => handleTechPresetChange('f')}>帝王满科</button>
            </div>
          </div>

          {activeExplicitIds && (
            <p className="sta-custom-techs" data-t="sta-explicit-techs">
              已保留自选科技 · <span className="num nw">{activeExplicitIds.length} 项</span>：
              {activeExplicitIds.map((id) => techById[id]?.zh ?? String(id)).join('、')}
            </p>
          )}
          {isCustomIncomplete && <p className="sta-note">请选齐对手单位、文明和时代。</p>}
          {customNotice && <p className="sta-note" role="status">{customNotice}</p>}
        </div>
      )}
    </div>
  );
}
