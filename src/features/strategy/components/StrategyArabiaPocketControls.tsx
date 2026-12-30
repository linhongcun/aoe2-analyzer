/**
 * 阿拉伯中路斥候与骑兵支援专题左侧推演条件控制区（issue 2674）。
 * 科技折叠区复用 discKey + seenErr 渲染期锁存，防窄屏键盘修错失焦；独立 polite 状态区播报文明/时代变化。
 */
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { civByEn, type Core } from '../../../data';
import {
  autoFreePocketMilitaryTechs,
  availablePocketMilitaryTechs,
  defaultPaidPocketMilitaryTechs,
  defaultPocketBuildings,
  defaultPocketUnitId,
  encodePocketTechParam,
  getPocketBuildingId,
  getPocketTechPool,
  getPocketUnitOptions,
  isBarracksPocketCiv,
  POCKET_BARRACKS_ID,
  togglePocketMilitaryTech,
  type ArabiaPocketState,
  type PocketPercentile,
} from '../../../domain/strategyArabiaPocketCodec';
import type { StrategyAge, StrategyInvalidField } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { StrategyDraftContext } from '../strategyDraftContext';

export interface StrategyArabiaPocketControlsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly civ: string;
  readonly age: StrategyAge;
  readonly state: ArabiaPocketState;
  readonly invalidFields: readonly StrategyInvalidField[];
  readonly onChangeShared: (patch: Partial<{ civ: string; age: StrategyAge }>) => void;
  readonly onChangeState: (next: ArabiaPocketState) => void;
  readonly onPatchQuery?: (patch: Readonly<Record<string, string | undefined>>, note?: string) => void;
}

const PRIMARY_QUICK_CIVS = ['Franks', 'Magyars', 'Khmer', 'Persians'] as const;
const MORE_QUICK_CIVS = [
  'Huns', 'Lithuanians', 'Varangians',
  'Poles', 'Berbers', 'Mongols',
  'Cumans', 'Teutons', 'Jurchens',
  'Wei', 'Gurjaras',
] as const;

const PT_OPTIONS: readonly [PocketPercentile, string][] = [
  ['p10', 'P10'],
  ['p50', 'P50'],
  ['p90', 'P90'],
];

const AGE_ZH: Readonly<Record<number, string>> = {
  2: '封建时代',
  3: '城堡时代',
};

export function StrategyArabiaPocketControls({
  core,
  trees,
  civ,
  age,
  state,
  invalidFields,
  onChangeShared,
  onChangeState,
  onPatchQuery,
}: StrategyArabiaPocketControlsProps) {
  const { scopeKey, resetSeq } = useContext(StrategyDraftContext);
  const [navSeq, setNavSeq] = useState(0);
  useEffect(() => {
    const onHash = () => setNavSeq((n) => n + 1);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const discKey = `${scopeKey}:${resetSeq}:${navSeq}`;

  const [moreCivsOpen, setMoreCivsOpen] = useState(false);
  const [techNote, setTechNote] = useState('');

  const badParams = useMemo(() => new Set(invalidFields.map((f) => f.param)), [invalidFields]);
  const badMt = badParams.has('mt');

  const desktopDefaultOpen = typeof window !== 'undefined' && window.innerWidth > 900;
  const [disclosure, setDisclosure] = useState(() => ({ discKey, open: badMt || desktopDefaultOpen, seenErr: badMt }));
  const scopedDisc = disclosure.discKey === discKey ? disclosure : { discKey, open: desktopDefaultOpen, seenErr: false };
  const autoExpandDisc = badMt && !scopedDisc.seenErr;
  if (scopedDisc !== disclosure || badMt !== scopedDisc.seenErr) {
    setDisclosure({ discKey, open: autoExpandDisc ? true : scopedDisc.open, seenErr: badMt });
  }
  const effectiveTechsOpen = autoExpandDisc || scopedDisc.open;

  const unitOptions = useMemo(() => getPocketUnitOptions(core, trees, civ, age), [core, trees, civ, age]);
  const defUnitId = defaultPocketUnitId(core, trees, civ, age);
  const activeUnitId = unitOptions.includes(state.unitId) ? state.unitId : defUnitId;
  const defBldg = defaultPocketBuildings(age);
  const buildingId = getPocketBuildingId(civ);
  const buildingZh = buildingId === POCKET_BARRACKS_ID ? '兵营' : '马厩';
  const techPool = getPocketTechPool(civ, age);
  const availSet = useMemo(() => new Set(availablePocketMilitaryTechs(core, trees, civ, age)), [core, trees, civ, age]);
  const autoFreeSet = useMemo(() => new Set(autoFreePocketMilitaryTechs(core, trees, civ, age)), [core, trees, civ, age]);
  const defPaid = useMemo(() => defaultPaidPocketMilitaryTechs(core, trees, civ, age), [core, trees, civ, age]);
  const autoFreeArr = useMemo(() => [...autoFreeSet], [autoFreeSet]);

  // 独立 polite 状态区：仅在 (civ, age, activeUnitId) 发生变化后播报，不抢焦点
  const civZh = civByEn(civ)?.zh ?? civ;
  const unitZh = core.unitById[activeUnitId]?.zh ?? '';
  const ageZh = AGE_ZH[age === 3 ? 3 : 2] ?? '封建时代';
  const liveKey = `${civ}:${age === 3 ? 3 : 2}:${activeUnitId}`;
  const prevLiveKeyRef = useRef<string | null>(null);
  const [liveMsg, setLiveMsg] = useState('');
  useEffect(() => {
    if (prevLiveKeyRef.current === null) {
      prevLiveKeyRef.current = liveKey;
      return;
    }
    if (prevLiveKeyRef.current !== liveKey) {
      prevLiveKeyRef.current = liveKey;
      setLiveMsg(`已切到${civZh}${ageZh}，主力为${unitZh}，已按当前科技树更新条件。`);
    }
  }, [liveKey, civZh, ageZh, unitZh]);

  const activeTechNames = useMemo(() => {
    const ids = [...new Set([...autoFreeArr, ...(badMt ? [] : state.paidTechs)])].sort((a, b) => a - b);
    return ids.map((tid) => core.techById[tid]?.zh ?? '').filter(Boolean);
  }, [autoFreeArr, badMt, state.paidTechs, core]);

  const patchParam = (key: string, val: string | undefined, next: ArabiaPocketState) => {
    if (onPatchQuery) onPatchQuery({ [key]: val });
    else onChangeState(next);
  };

  const handleSelectCiv = (nextCiv: string) => {
    if (nextCiv === civ) return;
    setTechNote('');
    onChangeShared({ civ: nextCiv });
  };

  const handleSelectAge = (nextAge: StrategyAge) => {
    if (nextAge === age) return;
    setTechNote('');
    onChangeShared({ age: nextAge });
  };

  const handleToggleTech = (tid: number) => {
    if (!availSet.has(tid) || autoFreeSet.has(tid)) return;
    const basePaid = badMt ? [] : state.paidTechs;
    const res = togglePocketMilitaryTech(basePaid, tid, core, trees, civ, age);
    setTechNote(res.note);
    patchParam('mt', encodePocketTechParam(res.nextPaid, defPaid, autoFreeArr), { ...state, paidTechs: res.nextPaid });
  };

  const fieldErr = (p: string) => invalidFields.find((f) => f.param === p)?.reason ?? null;
  const isMeso = isBarracksPocketCiv(civ);

  return (
    <aside className="st-card st-controls" aria-label="中路骑兵推演条件">
      <h2>我的条件</h2>

      <div className="st-field">
        <span className="st-label">己方文明</span>
        <CivPicker id="strategy-civ-self" label="己方文明" value={civ} onChange={handleSelectCiv} compactTrigger fixedPopover />
        <div className="st-pk-quick-civs" role="group" aria-label="常显代表文明">
          {PRIMARY_QUICK_CIVS.map((en) => (
            <button
              key={en}
              type="button"
              className="st-chip"
              aria-pressed={civ === en}
              onClick={() => handleSelectCiv(en)}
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
          <span>{moreCivsOpen ? '收起快捷文明' : <>另有 <span className="num nw">11 个</span>快捷文明</>}</span>
          <Icon name={moreCivsOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
        {moreCivsOpen && (
          <div className="st-pk-quick-grid" role="group" aria-label="更多快捷文明">
            {MORE_QUICK_CIVS.map((en) => (
              <button
                key={en}
                type="button"
                className="st-chip"
                aria-pressed={civ === en}
                onClick={() => handleSelectCiv(en)}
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
          onChange={(v) => handleSelectAge(Number(v) as StrategyAge)}
        />
      </div>

      {unitOptions.length > 1 && (
        <div className="st-field">
          <span className="st-label">城堡主力</span>
          <div id="st-pocket-unit" tabIndex={-1} className="st-seg-row" role="group" aria-label="城堡主力">
            {unitOptions.map((uid) => {
              const active = !badParams.has('u') && activeUnitId === uid;
              return (
                <button
                  key={uid}
                  type="button"
                  className="st-chip"
                  aria-pressed={active}
                  onClick={() => {
                    if (active) return;
                    patchParam('u', uid === defUnitId ? undefined : String(uid), { ...state, unitId: uid });
                  }}
                >
                  {core.unitById[uid]?.zh ?? '主力'}
                </button>
              );
            })}
          </div>
          {fieldErr('u') && <p className="st-fi-field-err">{fieldErr('u')}</p>}
        </div>
      )}

      <div className="st-field">
        <span className="st-label">{buildingZh}数量</span>
        <div id="st-pocket-bldg" tabIndex={-1} className="st-seg-row" role="group" aria-label={`${buildingZh}数量`}>
          {([1, 2] as const).map((n) => {
            const active = !badParams.has('bldg') && state.buildings === n;
            return (
              <button
                key={n}
                type="button"
                className="st-chip"
                aria-pressed={active}
                onClick={() => {
                  if (active) return;
                  patchParam('bldg', n === defBldg ? undefined : String(n), { ...state, buildings: n });
                }}
              >
                <span className="num nw">{n} 座</span>
              </button>
            );
          })}
        </div>
        {fieldErr('bldg') && <p className="st-fi-field-err">{fieldErr('bldg')}</p>}
      </div>

      <div className="st-field">
        <span className="st-label">行军分位</span>
        <div id="st-pocket-pt" tabIndex={-1} className="st-seg-row" role="group" aria-label="行军分位">
          {PT_OPTIONS.map(([val, label]) => {
            const active = !badParams.has('pt') && state.pt === val;
            return (
              <button
                key={val}
                type="button"
                className="st-chip"
                aria-pressed={active}
                onClick={() => {
                  if (active) return;
                  patchParam('pt', val === 'p50' ? undefined : val, { ...state, pt: val });
                }}
              >
                <span className="num nw">{label}</span>
              </button>
            );
          })}
        </div>
        {fieldErr('pt') && <p className="st-fi-field-err">{fieldErr('pt')}</p>}
      </div>

      <button
        type="button"
        className="st-disclosure-btn"
        aria-expanded={effectiveTechsOpen}
        aria-controls="st-pocket-techs-panel"
        onClick={() => setDisclosure({ discKey, open: !effectiveTechsOpen, seenErr: badMt })}
      >
        <span>
          军事科技
          {activeTechNames.length > 0 && !effectiveTechsOpen && `（已生效：${activeTechNames.join('、')}）`}
        </span>
        <Icon name={effectiveTechsOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
      </button>
      {effectiveTechsOpen && (
        <div id="st-pocket-techs-panel" className="st-disclosure-body">
          <p className="st-muted-xs">
            封建默认只计免费军事科技，城堡默认计入可用的核心军事科技。{isMeso ? '无马厩已切换兵营科技。' : ''}
          </p>
          <div id="st-pocket-techs" tabIndex={-1} className="st-chip-wrap" role="group" aria-label="军事科技">
            {techPool.map((tid) => {
              const avail = availSet.has(tid);
              const isFree = avail && autoFreeSet.has(tid);
              const checked = isFree || (avail && !badMt && state.paidTechs.includes(tid));
              const cls = `st-chip st-pk-tech-chip${!avail ? ' is-missing' : isFree ? ' is-free' : ''}`;
              const label = core.techById[tid]?.zh ?? '科技';
              return (
                <button
                  key={tid}
                  type="button"
                  className={cls}
                  aria-pressed={checked}
                  aria-disabled={!avail || isFree || undefined}
                  disabled={!avail || isFree}
                  onClick={() => handleToggleTech(tid)}
                >
                  {checked && <Icon name="check" className="ic" />}
                  <span>
                    {label}
                    {!avail ? '（本国缺失）' : isFree ? '（免费生效）' : !checked ? ' · 未研究' : ''}
                  </span>
                </button>
              );
            })}
          </div>
          {fieldErr('mt') && <p className="st-fi-field-err">{fieldErr('mt')}</p>}
          {techNote && <p className="st-muted-xs" role="status" aria-live="polite">{techNote}</p>}
        </div>
      )}

      <p className="st-pk-sr-status" role="status" aria-live="polite">{liveMsg}</p>
    </aside>
  );
}
