/**
 * 阿拉伯边路步弓专题纯单方左侧前置条件控制区（issue 2673）。
 * 科技折叠区复用 discKey + seenErr 渲染期锁存，防窄屏键盘修错失焦。
 */
import { useContext, useEffect, useMemo, useState } from 'react';
import { civByEn, type Core } from '../../../data';
import {
  FLANK_COMBAT_TECHS_BY_AGE,
  FLANK_ECO_TECHS_BY_AGE,
  availableFlankCombatTechs,
  availableFlankEcoTechs,
  defaultFlankCombatTechs,
  defaultFlankEcoTechs,
  encodeFlankTechParam,
  freeFlankCombatTechs,
  freeFlankEcoTechs,
  normalizeFlankAge,
  toggleFlankTech,
  type ArabiaFlankState,
  type FlankDistanceTier,
} from '../../../domain/strategyArabiaFlankCodec';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { StrategyDraftContext } from '../strategyDraftContext';

export interface StrategyArabiaFlankControlsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: ArabiaFlankState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: Partial<{ civ: string; age: StrategyAge }>) => void;
  readonly onChangeState: (next: ArabiaFlankState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
}

const PRIMARY_QUICK_CIVS = ['Britons', 'Ethiopians', 'Mayans'] as const;
const MORE_QUICK_CIVS = [
  'Vietnamese', 'Koreans', 'Portuguese',
  'Italians', 'Muisca', 'Saxons',
  'Aztecs', 'Shu', 'Dravidians',
  'Bulgarians', 'Spanish', 'Burmese',
] as const;

const TIER_OPTIONS: readonly [FlankDistanceTier, string][] = [
  ['p10', '偏近 P10'],
  ['p50', '典型 P50'],
  ['p90', '偏远 P90'],
];

export function StrategyArabiaFlankControls({
  core,
  trees,
  civ,
  age,
  state,
  invalidFields,
  onChangeShared,
  onChangeState,
  onPatchQuery,
}: StrategyArabiaFlankControlsProps) {
  const { scopeKey, resetSeq } = useContext(StrategyDraftContext);
  const [navSeq, setNavSeq] = useState(0);
  useEffect(() => {
    const onHash = () => setNavSeq((n) => n + 1);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const discKey = `${scopeKey}:${resetSeq}:${navSeq}`;

  const [moreCivsOpen, setMoreCivsOpen] = useState(false);

  const badParams = useMemo(() => new Set(invalidFields.map((f) => f.param)), [invalidFields]);
  const badCtech = badParams.has('ctech');
  const badEtech = badParams.has('etech');
  const hasTechErr = badCtech || badEtech;

  const desktopDefaultOpen = typeof window !== 'undefined' && window.innerWidth > 900;
  const [disclosure, setDisclosure] = useState(() => ({ discKey, open: hasTechErr || desktopDefaultOpen, seenErr: hasTechErr }));
  const scopedDisc = disclosure.discKey === discKey ? disclosure : { discKey, open: desktopDefaultOpen, seenErr: false };
  const autoExpandDisc = hasTechErr && !scopedDisc.seenErr;
  if (scopedDisc !== disclosure || hasTechErr !== scopedDisc.seenErr) {
    setDisclosure({ discKey, open: autoExpandDisc ? true : scopedDisc.open, seenErr: hasTechErr });
  }
  const effectiveTechsOpen = autoExpandDisc || scopedDisc.open;

  const fAge = normalizeFlankAge(age);
  const combatPool = FLANK_COMBAT_TECHS_BY_AGE[fAge];
  const ecoPool = FLANK_ECO_TECHS_BY_AGE[fAge];
  const combatAvail = useMemo(() => availableFlankCombatTechs(core, trees, civ, age), [core, trees, civ, age]);
  const combatAvailSet = useMemo(() => new Set(combatAvail), [combatAvail]);
  const combatFree = useMemo(() => new Set(freeFlankCombatTechs(core, trees, civ, age)), [core, trees, civ, age]);
  const combatDef = useMemo(() => defaultFlankCombatTechs(core, trees, civ, age), [core, trees, civ, age]);
  const ecoAvail = useMemo(() => availableFlankEcoTechs(core, trees, civ, age), [core, trees, civ, age]);
  const ecoAvailSet = useMemo(() => new Set(ecoAvail), [ecoAvail]);
  const ecoFree = useMemo(() => new Set(freeFlankEcoTechs(core, trees, civ, age)), [core, trees, civ, age]);
  const ecoDef = useMemo(() => defaultFlankEcoTechs(core, trees, civ, age), [core, trees, civ, age]);

  const activeTechNames = useMemo(() => {
    const ids = [...(badCtech ? [] : state.ctech), ...(badEtech ? [] : state.etech)];
    return ids.map((tid) => core.techById[tid]?.zh ?? String(tid));
  }, [badCtech, badEtech, state.ctech, state.etech, core]);

  const patchParam = (key: string, val: string | undefined, next: ArabiaFlankState) => {
    if (onPatchQuery) onPatchQuery({ [key]: val });
    else onChangeState(next);
  };

  const handleToggleCombat = (id: number) => {
    const base = badCtech ? [...combatFree] : state.ctech;
    const nextIds = toggleFlankTech(base, id, 'combat', core, trees, civ, age);
    patchParam('ctech', encodeFlankTechParam(nextIds, combatDef), { ...state, ctech: nextIds });
  };

  const handleToggleEco = (id: number) => {
    const base = badEtech ? [...ecoFree] : state.etech;
    const nextIds = toggleFlankTech(base, id, 'eco', core, trees, civ, age);
    patchParam('etech', encodeFlankTechParam(nextIds, ecoDef), { ...state, etech: nextIds });
  };

  const fieldErr = (p: string) => invalidFields.find((f) => f.param === p)?.reason ?? null;

  return (
    <aside className="st-card st-controls" aria-label="边路步弓推演条件">
      <h2>我的条件</h2>

      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={(next) => onChangeShared({ civ: next })} compactTrigger fixedPopover />
        <div className="st-af-quick-civs" role="group" aria-label="代表文明快切">
          {PRIMARY_QUICK_CIVS.map((en) => (
            <button
              key={en}
              type="button"
              className="st-chip"
              aria-pressed={civ === en}
              onClick={() => onChangeShared({ civ: en })}
            >
              {civByEn(en)?.zh ?? en}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="st-disclosure-btn"
          aria-expanded={moreCivsOpen}
          onClick={() => setMoreCivsOpen((v) => !v)}
        >
          <span>{moreCivsOpen ? '收起其余代表文明' : '展开更多代表文明（12 国）'}</span>
          <Icon name={moreCivsOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
        {moreCivsOpen && (
          <div className="st-af-quick-grid" role="group" aria-label="更多代表文明">
            {MORE_QUICK_CIVS.map((en) => (
              <button
                key={en}
                type="button"
                className="st-chip"
                aria-pressed={civ === en}
                onClick={() => onChangeShared({ civ: en })}
              >
                {civByEn(en)?.zh ?? en}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="st-field">
        <span className="st-label">时代</span>
        <AgePicker
          id="strategy-age"
          label="时代"
          variant="inline"
          value={String(age)}
          options={buildAgeOptions([2, 3])}
          onChange={(v) => onChangeShared({ age: Number(v) as StrategyAge })}
        />
      </div>

      <div className="st-field">
        <span className="st-label">靶场数量</span>
        <div id="af-ranges" tabIndex={-1} className="st-seg-row" role="group" aria-label="靶场数量">
          {([1, 2] as const).map((n) => (
            <button
              key={n}
              type="button"
              className="st-chip"
              aria-pressed={!badParams.has('ranges') && state.ranges === n}
              onClick={() => patchParam('ranges', n === 2 ? undefined : String(n), { ...state, ranges: n })}
            >
              <span className="num nw">{n} 座</span>
            </button>
          ))}
        </div>
        {fieldErr('ranges') && <p className="st-fi-field-err">{fieldErr('ranges')}</p>}
      </div>

      <div className="st-field">
        <label className="st-fi-check" htmlFor="af-tc">
          <input
            id="af-tc"
            type="checkbox"
            checked={!badParams.has('tc') && state.tc}
            onChange={(e) => patchParam('tc', e.target.checked ? undefined : '0', { ...state, tc: e.target.checked })}
          />
          <span>叠加 <span className="num nw">1 座</span>城镇中心不断出村民</span>
        </label>
        {fieldErr('tc') && <p className="st-fi-field-err">{fieldErr('tc')}</p>}
      </div>

      <div className="st-field">
        <span className="st-label">接敌距离分位</span>
        <div id="af-dtier" tabIndex={-1} className="st-seg-row" role="group" aria-label="接敌距离分位">
          {TIER_OPTIONS.map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="st-chip"
              aria-pressed={!badParams.has('dtier') && state.dtier === val}
              onClick={() => patchParam('dtier', val === 'p50' ? undefined : val, { ...state, dtier: val })}
            >
              {label}
            </button>
          ))}
        </div>
        {fieldErr('dtier') && <p className="st-fi-field-err">{fieldErr('dtier')}</p>}
      </div>

      {civ === 'Saxons' && (
        <div className="st-field">
          <span className="st-label">已控城镇中心与城堡数（撒克逊折扣）</span>
          <div id="af-stc" tabIndex={-1} className="st-af-stc-row" role="group" aria-label="已控城镇中心与城堡数">
            {[0, 1, 2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                className="st-chip"
                aria-pressed={!badParams.has('stc') && state.stc === n}
                onClick={() => patchParam('stc', n === 1 ? undefined : String(n), { ...state, stc: n })}
              >
                <span className="num nw">{n} 座</span>
              </button>
            ))}
          </div>
          <p className="st-muted-xs">每控 <span className="num nw">1 座</span>步弓造价 <span className="num nw">−5%</span>，上限 <span className="num nw">−20%</span>（与是否叠加出民独立）。</p>
          {fieldErr('stc') && <p className="st-fi-field-err">{fieldErr('stc')}</p>}
        </div>
      )}

      <button
        type="button"
        className="st-disclosure-btn"
        aria-expanded={effectiveTechsOpen}
        aria-controls="af-techs-panel"
        onClick={() => setDisclosure({ discKey, open: !effectiveTechsOpen, seenErr: hasTechErr })}
      >
        <span>
          战斗与经济科技
          {activeTechNames.length > 0 && !effectiveTechsOpen && `（已选：${activeTechNames.join('、')}）`}
        </span>
        <Icon name={effectiveTechsOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </button>
      {effectiveTechsOpen && (
        <div id="af-techs-panel" className="st-disclosure-body">
          <div className="st-field">
            <span className="st-label">战斗科技</span>
            <div id="af-ctech" tabIndex={-1} className="st-chip-wrap" role="group" aria-label="战斗科技">
              {combatPool.map((tid) => {
                const avail = combatAvailSet.has(tid);
                const locked = avail && combatFree.has(tid);
                const pressed = avail && !badCtech && state.ctech.includes(tid);
                return (
                  <button
                    key={tid}
                    type="button"
                    className="st-chip st-af-tech-chip"
                    aria-pressed={pressed}
                    aria-disabled={!avail || locked || undefined}
                    disabled={!avail || locked}
                    onClick={() => handleToggleCombat(tid)}
                  >
                    {core.techById[tid]?.zh ?? tid}{!avail ? '（缺失）' : locked ? '（免费）' : ''}
                  </button>
                );
              })}
            </div>
            {fieldErr('ctech') && <p className="st-fi-field-err">{fieldErr('ctech')}</p>}
          </div>

          <div className="st-field">
            <span className="st-label">经济科技</span>
            <div id="af-etech" tabIndex={-1} className="st-chip-wrap" role="group" aria-label="经济科技">
              {ecoPool.map((tid) => {
                const avail = ecoAvailSet.has(tid);
                const locked = avail && ecoFree.has(tid);
                const pressed = avail && !badEtech && state.etech.includes(tid);
                return (
                  <button
                    key={tid}
                    type="button"
                    className="st-chip st-af-tech-chip"
                    aria-pressed={pressed}
                    aria-disabled={!avail || locked || undefined}
                    disabled={!avail || locked}
                    onClick={() => handleToggleEco(tid)}
                  >
                    {core.techById[tid]?.zh ?? tid}{!avail ? '（缺失）' : locked ? '（免费）' : ''}
                  </button>
                );
              })}
            </div>
            {civ === 'Khitans' && <p className="st-muted-xs">契丹缺失马轭，改用牧场独立展示。</p>}
            {fieldErr('etech') && <p className="st-fi-field-err">{fieldErr('etech')}</p>}
          </div>
        </div>
      )}
    </aside>
  );
}
