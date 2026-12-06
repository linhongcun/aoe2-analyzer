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

export default function Siege() {
  const core = useCore();
  const trees = useTrees();
  useEffect(() => {
    void loadBudgetCompare();
  }, []);
  return core && trees ? (
    <SiegeTool core={core} trees={trees} />
  ) : (
    <section className="pane">
      <Loading />
    </section>
  );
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
  const syncedDraft = locationChanged
    ? navigationType === 'REPLACE' && countDraft?.search === location.search
      ? { search: location.search, value: countDraft.value }
      : null
    : countDraft;
  const syncedBudgetDraft = locationChanged
    ? navigationType === 'REPLACE' && budgetDraft?.search === location.search
      ? { search: location.search, value: budgetDraft.value }
      : null
    : budgetDraft;
  const syncedTrimNotice = locationChanged ? (navigationType === 'REPLACE' && trimNotice?.search === location.search ? trimNotice : null) : trimNotice;

  if (locationChanged) {
    setObserved({ key: location.key, search: location.search });
    if (syncedDraft !== countDraft) setCountDraft(syncedDraft);
    if (syncedBudgetDraft !== budgetDraft) setBudgetDraft(syncedBudgetDraft);
    if (syncedTrimNotice !== trimNotice) setTrimNotice(syncedTrimNotice);
  }
  // 原始脏串在规范 replace 前解码出的裁剪事实只随这次过渡保留；干净刷新/POP 不会重播。
  const hasUrlTrim = decoded.trimmedTechs.length > 0 || decoded.trimmedArmor.length > 0;
  if (!locationChanged && hasUrlTrim && canonical !== location.search && trimNotice?.search !== canonical) {
    setTrimNotice({ search: canonical, techIds: decoded.trimmedTechs, armorIds: decoded.trimmedArmor });
  }

  const activeDraft = syncedDraft && (syncedDraft.search === location.search || syncedDraft.fromSearch === location.search) ? syncedDraft.value : null;
  const isCountInvalid = activeDraft !== null;
  const countInputValue = activeDraft ?? String(config.n);

  const activeBudgetDraft =
    syncedBudgetDraft && (syncedBudgetDraft.search === location.search || syncedBudgetDraft.fromSearch === location.search) ? syncedBudgetDraft.value : null;
  const isBudgetInvalid = activeBudgetDraft !== null;
  const budgetInputValue = activeBudgetDraft ?? String(config.budget);

  // HashRouter 的 replace 导航调用 history.replaceState，保持分享状态且不堆积编辑历史。
  // 读地址栏而不是这次渲染的 location：下一次导航可能已经写进 hash，旧的 replace 不能把它盖回去。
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
  const conditions = siegeConditionSummary(
    u,
    config.civ,
    attackerTechs,
    config.techs,
    armorTechs,
    config.armor,
    core.techById,
    config.bage,
    config.aage,
    config.dciv,
  );
  const attackTechNames = attackerTechs.filter((t) => config.techs.includes(t.id)).map((t) => t.zh);
  const armorTechNames = armorTechs.filter((t) => config.armor.includes(t.id)).map((t) => core.techById[t.id]!.zh);
  const trimmedTechIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.techIds : undefined;
  const trimmedArmorIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.armorIds : undefined;

  const zhCiv = config.civ ? (civByEn(config.civ)?.zh ?? config.civ) : '不限文明';
  const zhDefender = config.dciv ? (civByEn(config.dciv)?.zh ?? config.dciv) : '通用';
  const tractionCompareSegments = [
    `攻方：${zhCiv}；`,
    `攻方科技：${attackTechNames.length ? attackTechNames.join('、') : '无'}；`,
    `守方：${zhDefender} · ${SIEGE_AGE_LABELS[config.bage]}时代；`,
    `守方科技：${armorTechNames.length ? armorTechNames.join('、') : '无'}`,
  ];
  const canonicalShareUrl = () => `${window.location.href.split('#')[0]}#/siege${canonical}`;

  const update = (patch: Partial<SiegeConfig>) => {
    const clearsCountDraft = patch.n !== undefined;
    const clearsBudgetDraft = patch.budget !== undefined;
    const nextUnitId = patch.unit ?? config.unit;
    const nextUnit = core.unitById[nextUnitId] ?? u;
    const nextDefaultBage = defaultSiegeTargetAge(nextUnit);
    const nextDefaultAage = defaultSiegeAttackerAge(nextUnit);
    const nextBage = patch.bage ?? (patch.unit !== undefined && patch.unit !== config.unit && config.bage === defaultBage ? nextDefaultBage : config.bage);
    const nextAage =
      patch.aage !== undefined
        ? (Math.max(nextDefaultAage, patch.aage) as SiegeTargetAge)
        : patch.unit !== undefined && patch.unit !== config.unit && config.aage === defaultAage
          ? nextDefaultAage
          : (Math.max(nextDefaultAage, config.aage) as SiegeTargetAge);

    const merged: SiegeConfig = { ...config, ...patch, aage: nextAage, bage: nextBage };
    const nextDecoded = normalizeSiegeConfig(merged, catalog);
    const next = nextDecoded.config;
    const resolvedNextUnit = core.unitById[next.unit] ?? nextUnit;
    const nextSearch = '?' + encodeSiege(next, defaultSiegeTargetAge(resolvedNextUnit), defaultSiegeAttackerAge(resolvedNextUnit));

    if (clearsCountDraft) {
      setCountDraft(null);
    } else if (activeDraft !== null) {
      setCountDraft(
        nextSearch !== location.search ? { search: nextSearch, fromSearch: location.search, value: activeDraft } : { search: nextSearch, value: activeDraft },
      );
    }
    if (clearsBudgetDraft) {
      setBudgetDraft(null);
    } else if (activeBudgetDraft !== null) {
      setBudgetDraft(
        nextSearch !== location.search
          ? { search: nextSearch, fromSearch: location.search, value: activeBudgetDraft }
          : { search: nextSearch, value: activeBudgetDraft },
      );
    }

    if (nextDecoded.trimmedTechs.length > 0 || nextDecoded.trimmedArmor.length > 0) {
      setTrimNotice({ search: nextSearch, techIds: nextDecoded.trimmedTechs, armorIds: nextDecoded.trimmedArmor });
    } else if (trimNotice) {
      setTrimNotice(null);
    }
    if (next.bldg !== config.bldg) setGarrison(false);
    if (nextSearch !== location.search) {
      navigate({ pathname: '/siege', search: nextSearch }, { replace: true });
    }
  };

  const changeCount = (value: number) => update({ n: Math.max(1, Math.min(SIEGE_MAX_COUNT, value)) });
  const onCountChange = (raw: string) => {
    const parsed = parseSiegeCountInput(raw);
    if (parsed === null) {
      setCountDraft(canonical !== location.search ? { search: canonical, fromSearch: location.search, value: raw } : { search: canonical, value: raw });
    } else {
      update({ n: parsed });
    }
  };
  const onBudgetChange = (raw: string) => {
    const parsed = parseSiegeBudgetInput(raw);
    if (parsed === null) {
      setBudgetDraft(canonical !== location.search ? { search: canonical, fromSearch: location.search, value: raw } : { search: canonical, value: raw });
    } else {
      update({ budget: parsed });
    }
  };
  const handleApplyBudgetRow = (row: SiegeBudgetBreakableRow | SiegeBudgetUnbreakableRow) => {
    update({
      unit: row.unitId,
      n: row.count,
      civ: row.repCiv,
      aage: row.attackerAge,
      techs: [...row.techIds],
      bage: config.bage,
    });
  };

  const resultId = isCountInvalid ? 'siege-invalid-title' : result?.verified ? 'siege-result-title' : result ? 'siege-unverified-why' : undefined;
  const showCompareTable = !isCountInvalid && Boolean(result?.verified || result?.code === 'unbuildable' || result?.code === 'unbreakable');
  const shareControls = share.manualLink ? (
    <div className="siege-share">
      <label className="siege-field">
        分享链接
        <input readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />
      </label>
    </div>
  ) : null;

  return (
    <section className="pane siege-page" data-testid="siege-page">
      <ToolPageHeader
        kicker="SIEGE CALCULATOR"
        title="攻城拆建筑"
        description={
          isTraction ? (
            '按数量和目标建筑，估算主弹理想命中时的齐射轮数与用时。'
          ) : (
            <>
              按攻守配置估算拆掉一座建筑所需的击数、游戏秒与 <span className="num">1.7</span> 倍速下的现实秒。
            </>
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
                  if (!isCountInvalid) void share.copy(canonicalShareUrl());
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
            countInputValue={countInputValue}
            isCountInvalid={isCountInvalid}
            civNote={civNote}
            attackerTechs={attackerTechs}
            attackTechNames={attackTechNames}
            techsHint={techsHint}
            trimmedTechIds={trimmedTechIds}
            onUnitChange={(unit) => update({ unit })}
            onCountInputChange={onCountChange}
            onCountChange={changeCount}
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
          {u.id === 331 && (
            <p className="siege-note" data-t="trebuchet-siege">
              按展开态持续攻击；不含打包／展开切换，耗时待确认。
            </p>
          )}
          {isCountInvalid ? (
            <section className="siege-invalid" data-testid="siege-invalid" role="alert" aria-labelledby="siege-invalid-title">
              <h2 id="siege-invalid-title" className="calc-dock-target" tabIndex={-1}>
                <Icon name="triangle-alert" />
                <span>输入无效，暂停计算</span>
              </h2>
              <p>
                攻城数量须为 <span className="num nw">1–{SIEGE_MAX_COUNT}</span> 的整数。请修改「数量」，或点步进按钮、常用数量
                <span className="nw">
                  （<span className="num">1</span> / <span className="num">4</span> / <span className="num">6</span>）
                </span>
                恢复计算。
              </p>
            </section>
          ) : (
            <div aria-live="polite" aria-atomic="true">
              {result &&
                (isTraction ? (
                  <TractionSiegeResult
                    u={u}
                    b={b}
                    config={config}
                    counter={counter}
                    result={result}
                    attackTechNames={attackTechNames}
                    armorTechNames={armorTechNames}
                  />
                ) : (
                  <SiegeResultCard u={u} b={b} config={config} counter={counter} result={result} conditions={conditions} />
                ))}
            </div>
          )}
          {shareControls}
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
              <Icon name="info" />
              <span>模型口径：理想射击间隔，首轮 t=0；不含走位、展开、前摇、飞行、修理、反击。</span>
            </aside>
          )}
        </div>
      </div>
      <Suspense
        fallback={
          <section className="sbg-section" aria-label="同预算拆当前建筑横向对照">
            <Loading />
          </section>
        }
      >
        <LazySiegeBudgetCompare
          config={config}
          targetBuilding={b}
          targetHpFallback={result?.verified ? result.targetHp : result?.unbreakable ? result.unbreakable.targetHp : null}
          armorTechNames={armorTechNames}
          catalog={catalog}
          budgetInputValue={budgetInputValue}
          isBudgetInvalid={isBudgetInvalid}
          onBudgetChange={onBudgetChange}
          onBudgetChip={(budget) => update({ budget })}
          onApplyRow={handleApplyBudgetRow}
        />
      </Suspense>
    </section>
  );
}
