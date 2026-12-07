import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn, type Core } from '../../data';
import { useCore, useTrees } from '../../data/hooks';
import {
  calculateSiege,
  decideSiegeCanonical,
  decodeSiegeWithTrim,
  defaultSiegeAttackerAge,
  defaultSiegeTargetAge,
  encodeSiege,
  normalizeSiegeConfig,
  parseSiegeBudgetInput,
  parseSiegeCountInput,
  siegeArmorTechs,
  siegeAttackerTechs,
  siegeUnitCounter,
  SIEGE_AGE_LABELS,
  SIEGE_MAX_COUNT,
  type SiegeConfig,
  type SiegeTargetAge,
} from '../../domain/siege';
import type { SiegeBudgetBreakableRow, SiegeBudgetUnbreakableRow } from '../../domain/siegeBudgetCompare';
import type { Trees } from '../../domain/types';
import { CalcDock } from '../../shared/ui/CalcDock';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ManualShareLink } from '../../shared/ui/ToolShell';
import { useShareLink } from '../../shared/ui/useShareLink';
import { Loading } from '../../shared/ui/widgets';
import { SiegeAttackerPanel } from './SiegeAttackerPanel';
import { SiegeCompareTable } from './SiegeCompareTable';
import { SiegeResultCard } from './SiegeResultCard';
import { SiegeTargetPanel } from './SiegeTargetPanel';
import { TractionSiegeResult } from './TractionSiegeResult';
import { siegeArmorEmptyNote, siegeCivNote, siegeConditionSummary, siegeTargetAgeNote, siegeTechsHint, tractionSiegeTechHint } from './siegeDisplay';
import './siege.css';

interface DraftState {
  search: string;
  fromSearch?: string;
  value: string;
}

interface TrimNoticeState {
  search: string;
  techIds: number[];
  armorIds: number[];
}

const loadBudgetCompare = () => import('./SiegeBudgetCompare').then((m) => ({ default: m.SiegeBudgetCompare }));
const LazySiegeBudgetCompare = lazy(loadBudgetCompare);

const syncDraft = (draft: DraftState | null, changed: boolean, navType: string, search: string): DraftState | null =>
  changed ? (navType === 'REPLACE' && draft?.search === search ? { search, value: draft.value } : null) : draft;
const readDraft = (draft: DraftState | null, search: string) =>
  draft && (draft.search === search || draft.fromSearch === search) ? draft.value : null;
const makeDraft = (search: string, currentSearch: string, value: string): DraftState =>
  search !== currentSearch ? { search, fromSearch: currentSearch, value } : { search, value };

export default function Siege() {
  const core = useCore(),
    trees = useTrees();
  useEffect(() => {
    void loadBudgetCompare();
  }, []);
  return core && trees ? <SiegeTool core={core} trees={trees} /> : <section className="pane"><Loading /></section>;
}

function SiegeTool({ core, trees }: { core: Core; trees: Trees }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const catalog = useMemo(() => ({ ...core, trees }), [core, trees]);
  const decoded = useMemo(() => decodeSiegeWithTrim(location.search, catalog), [location.search, catalog]);
  const config = decoded.config;
  const u = core.unitById[config.unit]!;
  const b = core.buildingById[config.bldg]!;
  const defaultBage = defaultSiegeTargetAge(u);
  const defaultAage = defaultSiegeAttackerAge(u);
  const canonical = '?' + encodeSiege(config, defaultBage, defaultAage);

  const [observed, setObserved] = useState({ key: location.key, search: location.search });
  const [countDraft, setCountDraft] = useState<DraftState | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<DraftState | null>(null);
  const [trimNotice, setTrimNotice] = useState<TrimNoticeState | null>(null);

  const locationChanged = observed.key !== location.key || observed.search !== location.search;
  const syncedDraft = syncDraft(countDraft, locationChanged, navigationType, location.search);
  const syncedBudgetDraft = syncDraft(budgetDraft, locationChanged, navigationType, location.search);
  const syncedTrimNotice = locationChanged ? (navigationType === 'REPLACE' && trimNotice?.search === location.search ? trimNotice : null) : trimNotice;

  if (locationChanged) {
    setObserved({ key: location.key, search: location.search });
    if (syncedDraft !== countDraft) setCountDraft(syncedDraft);
    if (syncedBudgetDraft !== budgetDraft) setBudgetDraft(syncedBudgetDraft);
    if (syncedTrimNotice !== trimNotice) setTrimNotice(syncedTrimNotice);
  }
  const hasUrlTrim = decoded.trimmedTechs.length > 0 || decoded.trimmedArmor.length > 0;
  if (!locationChanged && hasUrlTrim && canonical !== location.search && trimNotice?.search !== canonical) {
    setTrimNotice({ search: canonical, techIds: decoded.trimmedTechs, armorIds: decoded.trimmedArmor });
  }

  const activeDraft = readDraft(syncedDraft, location.search);
  const isCountInvalid = activeDraft !== null;
  const activeBudgetDraft = readDraft(syncedBudgetDraft, location.search);
  const isBudgetInvalid = activeBudgetDraft !== null;

  useEffect(() => {
    if (decideSiegeCanonical(window.location.hash, canonical).kind === 'replace') {
      navigate({ pathname: '/siege', search: canonical }, { replace: true });
    }
  }, [canonical, location.search, navigate]);

  const [garrison, setGarrison] = useState(false);
  const share = useShareLink({ stateKey: JSON.stringify([canonical, activeDraft, activeBudgetDraft]) });

  const attackerTechs = useMemo(() => siegeAttackerTechs(u, config.civ, catalog, config.aage), [u, config.civ, catalog, config.aage]);
  const armorTechs = useMemo(() => siegeArmorTechs(b, config.dciv, catalog), [b, config.dciv, catalog]);
  const result = isCountInvalid ? null : calculateSiege(u, b, config.n, config.civ, config.armor, config.techs, catalog, config.bage, config.aage, config.dciv);

  const counter = siegeUnitCounter(u.id);
  const isTraction = u.id === 1942;
  const civNote = siegeCivNote(u, config.civ, attackerTechs, config.techs);
  const techsHint = isTraction ? tractionSiegeTechHint(attackerTechs, config.techs) : siegeTechsHint(u, attackerTechs, core.techById);
  const targetAgeNote = useMemo(() => siegeTargetAgeNote(b), [b]);
  const conditions = siegeConditionSummary(u, config.civ, attackerTechs, config.techs, armorTechs, config.armor, core.techById, config.bage, config.aage, config.dciv);
  const attackTechNames = attackerTechs.filter((t) => config.techs.includes(t.id)).map((t) => t.zh);
  const armorTechNames = armorTechs.filter((t) => config.armor.includes(t.id)).map((t) => core.techById[t.id]!.zh);
  const trimmedTechIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.techIds : undefined;
  const trimmedArmorIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.armorIds : undefined;

  const tractionCompareSegments = [
    `攻方：${config.civ ? (civByEn(config.civ)?.zh ?? config.civ) : '不限文明'}；`,
    `攻方科技：${attackTechNames.length ? attackTechNames.join('、') : '无'}；`,
    `守方：${config.dciv ? (civByEn(config.dciv)?.zh ?? config.dciv) : '通用'} · ${SIEGE_AGE_LABELS[config.bage]}时代；`,
    `守方科技：${armorTechNames.length ? armorTechNames.join('、') : '无'}`,
  ];

  const update = (patch: Partial<SiegeConfig>) => {
    const nextUnit = core.unitById[patch.unit ?? config.unit] ?? u;
    const nextDefaultBage = defaultSiegeTargetAge(nextUnit);
    const nextDefaultAage = defaultSiegeAttackerAge(nextUnit);
    const unitChanged = patch.unit !== undefined && patch.unit !== config.unit;
    const nextBage = patch.bage ?? (unitChanged && config.bage === defaultBage ? nextDefaultBage : config.bage);
    const nextAage = (
      patch.aage !== undefined ? Math.max(nextDefaultAage, patch.aage) : unitChanged && config.aage === defaultAage ? nextDefaultAage : Math.max(nextDefaultAage, config.aage)
    ) as SiegeTargetAge;

    const nextDecoded = normalizeSiegeConfig({ ...config, ...patch, aage: nextAage, bage: nextBage }, catalog);
    const next = nextDecoded.config;
    const resolvedNextUnit = core.unitById[next.unit] ?? nextUnit;
    const nextSearch = '?' + encodeSiege(next, defaultSiegeTargetAge(resolvedNextUnit), defaultSiegeAttackerAge(resolvedNextUnit));

    if (patch.n !== undefined) setCountDraft(null);
    else if (activeDraft !== null) setCountDraft(makeDraft(nextSearch, location.search, activeDraft));
    if (patch.budget !== undefined) setBudgetDraft(null);
    else if (activeBudgetDraft !== null) setBudgetDraft(makeDraft(nextSearch, location.search, activeBudgetDraft));

    if (nextDecoded.trimmedTechs.length > 0 || nextDecoded.trimmedArmor.length > 0) {
      setTrimNotice({ search: nextSearch, techIds: nextDecoded.trimmedTechs, armorIds: nextDecoded.trimmedArmor });
    } else if (trimNotice) setTrimNotice(null);
    if (next.bldg !== config.bldg) setGarrison(false);
    if (nextSearch !== location.search) navigate({ pathname: '/siege', search: nextSearch }, { replace: true });
  };

  const onCountChange = (raw: string) => {
    const parsed = parseSiegeCountInput(raw);
    if (parsed === null) setCountDraft(makeDraft(canonical, location.search, raw));
    else update({ n: parsed });
  };
  const onBudgetChange = (raw: string) => {
    const parsed = parseSiegeBudgetInput(raw);
    if (parsed === null) setBudgetDraft(makeDraft(canonical, location.search, raw));
    else update({ budget: parsed });
  };
  const handleApplyBudgetRow = (row: SiegeBudgetBreakableRow | SiegeBudgetUnbreakableRow) =>
    update({ unit: row.unitId, n: row.count, civ: row.repCiv, aage: row.attackerAge, techs: [...row.techIds], bage: config.bage });

  const resultId = isCountInvalid ? 'siege-invalid-title' : result?.verified ? 'siege-result-title' : result ? 'siege-unverified-why' : undefined;
  const showCompareTable = !isCountInvalid && Boolean(result?.verified || result?.code === 'unbuildable' || result?.code === 'unbreakable');

  return (
    <section className="pane siege-page" data-testid="siege-page">
      <ToolPageHeader
        kicker="SIEGE CALCULATOR"
        title="攻城拆建筑"
        description={
          isTraction ? '按数量和目标建筑，估算主弹理想命中时的齐射轮数与用时。' : (
            <>按攻守配置估算拆掉一座建筑所需的击数、游戏秒与 <span className="num">1.7</span> 倍速下的现实秒。</>
          )
        }
        dock={
          <CalcDock
            note={share.status}
            resultId={resultId}
            actions={[
              {
                label: share.copied ? '已复制' : '复制分享链接',
                icon: 'copy',
                disabled: isCountInvalid,
                onClick: () => {
                  if (!isCountInvalid) void share.copy(`${window.location.href.split('#')[0]}#/siege${canonical}`);
                },
              },
            ]}
          />
        }
      />
      <div className="siege-grid">
        <div className="siege-inputs">
          <SiegeAttackerPanel
            unit={u}
            unitById={core.unitById}
            techById={core.techById}
            fam={core.fam}
            config={config}
            counter={counter}
            countInputValue={activeDraft ?? String(config.n)}
            isCountInvalid={isCountInvalid}
            civNote={civNote}
            attackerTechs={attackerTechs}
            attackTechNames={attackTechNames}
            techsHint={techsHint}
            trimmedTechIds={trimmedTechIds}
            onUnitChange={(unit) => update({ unit })}
            onCountInputChange={onCountChange}
            onCountChange={(value) => update({ n: Math.max(1, Math.min(SIEGE_MAX_COUNT, value)) })}
            onCivChange={(civ) => update({ civ })}
            onAttackerAgeChange={(aage) => update({ aage })}
            onTechsChange={(techs) => update({ techs })}
          />
          <SiegeTargetPanel
            buildings={core.buildings}
            selectedBuilding={b}
            defenderCiv={config.dciv}
            targetAge={config.bage}
            targetAgeNote={targetAgeNote}
            emptyArmorNote={siegeArmorEmptyNote(u, b, config.dciv)}
            armorTechs={armorTechs}
            selectedArmor={config.armor}
            armorTechNames={armorTechNames}
            trimmedArmorIds={trimmedArmorIds}
            techById={core.techById}
            garrison={garrison}
            onBuildingChange={(bldg) => update({ bldg })}
            onDefenderCivChange={(dciv) => update({ dciv })}
            onTargetAgeChange={(bage) => update({ bage })}
            onArmorChange={(armor) => update({ armor })}
            onGarrisonChange={setGarrison}
          />
        </div>
        <div className="siege-output">
          {u.id === 331 && <p className="siege-note" data-t="trebuchet-siege">按展开态持续攻击；不含打包／展开切换，耗时待确认。</p>}
          {isCountInvalid ? (
            <section className="siege-invalid" data-testid="siege-invalid" role="alert" aria-labelledby="siege-invalid-title">
              <h2 id="siege-invalid-title" className="calc-dock-target" tabIndex={-1}><Icon name="triangle-alert" /><span>输入无效，暂停计算</span></h2>
              <p>
                攻城数量须为 <span className="num nw">1–{SIEGE_MAX_COUNT}</span> 的整数。请修改「数量」，或点步进按钮、常用数量
                <span className="nw">（<span className="num">1</span> / <span className="num">4</span> / <span className="num">6</span>）</span>恢复计算。
              </p>
            </section>
          ) : (
            <div aria-live="polite" aria-atomic="true">
              {result &&
                (isTraction ? (
                  <TractionSiegeResult u={u} b={b} config={config} counter={counter} result={result} attackTechNames={attackTechNames} armorTechNames={armorTechNames} />
                ) : (
                  <SiegeResultCard u={u} b={b} config={config} counter={counter} result={result} conditions={conditions} />
                ))}
            </div>
          )}
          {share.manualLink && <div className="siege-share"><ManualShareLink label="分享链接" value={share.manualLink} className="siege-field" /></div>}
          {showCompareTable && (
            <SiegeCompareTable
              unit={u}
              counter={counter}
              config={config}
              buildingById={core.buildingById}
              catalog={catalog}
              compareSegments={isTraction ? tractionCompareSegments : conditions.compareSegments}
              hitsLabel={isTraction ? '齐射轮数' : '击数'}
              integerZeroReal={isTraction}
              onSelectBuilding={(bldg) => update({ bldg })}
            />
          )}
          {!isTraction && (
            <aside className="siege-model">
              <Icon name="info" /><span>模型口径：理想射击间隔，首轮 t=0；不含走位、展开、前摇、飞行、修理、反击。</span>
            </aside>
          )}
        </div>
      </div>
      <Suspense fallback={<section className="sbg-section" aria-label="同预算拆当前建筑横向对照"><Loading /></section>}>
        <LazySiegeBudgetCompare
          config={config}
          targetBuilding={b}
          targetHpFallback={result?.verified ? result.targetHp : result?.unbreakable ? result.unbreakable.targetHp : null}
          armorTechNames={armorTechNames}
          catalog={catalog}
          budgetInputValue={activeBudgetDraft ?? String(config.budget)}
          isBudgetInvalid={isBudgetInvalid}
          onBudgetChange={onBudgetChange}
          onBudgetChip={(budget) => update({ budget })}
          onApplyRow={handleApplyBudgetRow}
        />
      </Suspense>
    </section>
  );
}
