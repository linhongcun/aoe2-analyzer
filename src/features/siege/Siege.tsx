import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn, civs, type Core } from '../../data';
import { useCore, useTrees } from '../../data/hooks';
import { canStepQuantity, stepQuantity } from '../../domain/qtyStepper';
import {
  calculateSiege,
  decideSiegeCanonical,
  decodeSiegeWithTrim,
  defaultSiegeTargetAge,
  encodeSiege,
  parseSiegeCountInput,
  siegeArmorTechs,
  siegeAttackerTechs,
  siegeUnitCounter,
  SIEGE_MANGONEL_IDS,
  SIEGE_MANGONEL_REASON,
  SIEGE_MAX_COUNT,
  SIEGE_AGE_LABELS,
  SIEGE_STONE_DEFENSE_REASON,
  SIEGE_UNIT_IDS,
  toggleSiegeTech,
  type SiegeConfig,
} from '../../domain/siege';
import type { MapTacticReturnSnapshot } from '../../domain/mapTacticReturn';
import type { Trees } from '../../domain/types';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { CalcDock } from '../../shared/ui/CalcDock';
import { Icon } from '../../shared/ui/Icon';
import { MapTacticReturnBar, mapTacticToolState, useMapTacticReturnSnapshot } from '../../shared/ui/MapTacticReturnBar';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { Loading } from '../../shared/ui/widgets';
import { useShareLink } from '../../shared/ui/useShareLink';
import { SiegeCompareTable } from './SiegeCompareTable';
import { TractionSiegeResult } from './TractionSiegeResult';
import { SiegeTargetPanel } from './SiegeTargetPanel';
import {
  formatSiegeRealSeconds,
  formatSiegeSeconds,
  siegeCivNote,
  siegeConditionSummary,
  siegeTargetAgeNote,
  siegeTechsEmptyNote,
  siegeTechsHint,
  tractionSiegeTechHint,
} from './siegeDisplay';
import './siege.css';

const ONE_REASON = new Set([SIEGE_MANGONEL_REASON, SIEGE_STONE_DEFENSE_REASON]);
const SIEGE_COUNT_BOUNDS = { min: 1, max: SIEGE_MAX_COUNT } as const;
const unverifiedBody = (reason: string) => (ONE_REASON.has(reason) ? reason : `${reason} 核实前不显示击数与用时，避免给出错误数字。`);

export default function Siege() {
  const core = useCore();
  const trees = useTrees();
  const mapTacticReturn = useMapTacticReturnSnapshot();
  return core && trees ? (
    <SiegeTool core={core} trees={trees} mapTacticReturn={mapTacticReturn} />
  ) : (
    <section className="pane">
      <Loading />
    </section>
  );
}

function SiegeTool({ core, trees, mapTacticReturn }: { core: Core; trees: Trees; mapTacticReturn: MapTacticReturnSnapshot | null }) {
  const mapReturnId = mapTacticReturn?.id;
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const catalog = useMemo(() => ({ ...core, trees }), [core, trees]);
  const decoded = useMemo(() => decodeSiegeWithTrim(location.search, catalog), [location.search, catalog]);
  const config = decoded.config;
  const u = core.unitById[config.unit]!;
  const b = core.buildingById[config.bldg]!;
  const defaultBage = defaultSiegeTargetAge(u);
  const canonical = '?' + encodeSiege(config, defaultBage);
  const [observed, setObserved] = useState({ key: location.key, search: location.search });
  const [countDraft, setCountDraft] = useState<{ search: string; fromSearch?: string; value: string } | null>(null);
  const [trimNotice, setTrimNotice] = useState<{ search: string; ids: number[] } | null>(null);
  const locationChanged = observed.key !== location.key || observed.search !== location.search;
  const syncedDraft = locationChanged
    ? navigationType === 'REPLACE' && countDraft?.search === location.search
      ? { search: location.search, value: countDraft.value }
      : null
    : countDraft;
  const syncedTrimNotice = locationChanged ? (navigationType === 'REPLACE' && trimNotice?.search === location.search ? trimNotice : null) : trimNotice;
  if (locationChanged) {
    setObserved({ key: location.key, search: location.search });
    if (syncedDraft !== countDraft) setCountDraft(syncedDraft);
    if (syncedTrimNotice !== trimNotice) setTrimNotice(syncedTrimNotice);
  }
  // 原始脏串在规范 replace 前解码出的裁剪事实只随这次过渡保留；干净刷新/POP 不会重播。
  if (!locationChanged && decoded.trimmedTechs.length && canonical !== location.search && trimNotice?.search !== canonical) {
    setTrimNotice({ search: canonical, ids: decoded.trimmedTechs });
  }
  const activeDraft = syncedDraft && (syncedDraft.search === location.search || syncedDraft.fromSearch === location.search) ? syncedDraft.value : null;
  const isCountInvalid = activeDraft !== null;
  const countInputValue = activeDraft ?? String(config.n);
  const canDecrement = canStepQuantity(countInputValue, -1, SIEGE_COUNT_BOUNDS);
  const canIncrement = canStepQuantity(countInputValue, 1, SIEGE_COUNT_BOUNDS);
  // HashRouter 的 replace 导航调用 history.replaceState，保持分享状态且不堆积编辑历史。
  // 读地址栏而不是这次渲染的 location：下一次导航可能已经写进 hash，旧的 replace 不能把它盖回去。
  useEffect(() => {
    if (decideSiegeCanonical(window.location.hash, canonical).kind === 'replace') {
      navigate({ pathname: '/siege', search: canonical }, { replace: true, state: mapTacticToolState(mapReturnId) });
    }
  }, [canonical, location.search, mapReturnId, navigate]);
  const [garrison, setGarrison] = useState(false);
  const share = useShareLink({ stateKey: JSON.stringify([canonical, activeDraft]) });
  const attackerTechs = useMemo(() => siegeAttackerTechs(u, config.civ, catalog), [u, config.civ, catalog]);
  const result = isCountInvalid ? null : calculateSiege(u, b, config.n, config.civ, config.armor, config.techs, catalog, config.bage);
  const armorTechs = siegeArmorTechs(b);
  const counter = siegeUnitCounter(u.id);
  const isTraction = u.id === 1942;
  const civNote = siegeCivNote(u, config.civ, attackerTechs, config.techs);
  const techsHint = isTraction ? tractionSiegeTechHint(attackerTechs, config.techs) : siegeTechsHint(u, attackerTechs, core.techById);
  const targetAgeNote = useMemo(() => siegeTargetAgeNote(b), [b]);
  const conditions = siegeConditionSummary(u, config.civ, attackerTechs, config.techs, armorTechs, config.armor, core.techById, config.bage);
  const allTechsSelected = attackerTechs.length > 0 && config.techs.length === attackerTechs.length;
  const attackTechNames = attackerTechs.filter((t) => config.techs.includes(t.id)).map((t) => t.zh);
  const armorTechNames = armorTechs.filter((t) => config.armor.includes(t.id)).map((t) => core.techById[t.id]!.zh);
  const trimmedTechIds = syncedTrimNotice?.search === location.search ? syncedTrimNotice.ids : undefined;
  const zhCiv = config.civ ? (civByEn(config.civ)?.zh ?? config.civ) : '不限文明';
  const tractionCompareSegments = [
    `攻方：${zhCiv}；`,
    `攻方科技：${attackTechNames.length ? attackTechNames.join('、') : '无'}；`,
    `目标：${SIEGE_AGE_LABELS[config.bage]}时代；`,
    `守方科技：${armorTechNames.length ? armorTechNames.join('、') : '无'}`,
  ];
  const canonicalShareUrl = () => `${window.location.href.split('#')[0]}#/siege${canonical}`;
  const title = (
    <>
      <span className="num nw">
        {config.n} {counter}
      </span>
      {u.zh} 拆 {b.zh}
    </>
  );
  const update = (patch: Partial<SiegeConfig>) => {
    const clearsDraft = patch.n !== undefined;
    const nextUnitId = patch.unit ?? config.unit;
    const nextUnit = core.unitById[nextUnitId] ?? u;
    const nextDefaultBage = defaultSiegeTargetAge(nextUnit);
    const nextBage = patch.bage ?? (patch.unit !== undefined && patch.unit !== config.unit && config.bage === defaultBage ? nextDefaultBage : config.bage);
    const merged: SiegeConfig = { ...config, ...patch, bage: nextBage };
    const nextDecoded = decodeSiegeWithTrim('?' + encodeSiege(merged, nextDefaultBage), catalog);
    const next = nextDecoded.config;
    const nextSearch = '?' + encodeSiege(next, defaultSiegeTargetAge(core.unitById[next.unit] ?? nextUnit));
    if (clearsDraft) {
      setCountDraft(null);
    } else if (activeDraft !== null) {
      setCountDraft(
        nextSearch !== location.search ? { search: nextSearch, fromSearch: location.search, value: activeDraft } : { search: nextSearch, value: activeDraft },
      );
    }
    if (nextDecoded.trimmedTechs.length) setTrimNotice({ search: nextSearch, ids: nextDecoded.trimmedTechs });
    else if (trimNotice) setTrimNotice(null);
    if (next.bldg !== config.bldg) setGarrison(false);
    if (nextSearch !== location.search) {
      navigate({ pathname: '/siege', search: nextSearch }, { replace: true, state: mapTacticToolState(mapReturnId) });
    }
  };
  const changeCount = (value: number) => update({ n: Math.max(1, Math.min(SIEGE_MAX_COUNT, value)) });
  const onCountChange = (raw: string) => {
    const parsed = parseSiegeCountInput(raw);
    if (parsed === null) {
      setCountDraft(canonical !== location.search ? { search: canonical, fromSearch: location.search, value: raw } : { search: canonical, value: raw });
    } else update({ n: parsed });
  };
  const resultId = isCountInvalid ? 'siege-invalid-title' : result?.verified ? 'siege-result-title' : result ? 'siege-unverified-why' : undefined;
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
        title="攻城拆建筑"
        description={
          isTraction ? (
            '按数量和目标建筑，估算主弹理想命中时的齐射轮数与用时。'
          ) : (
            <>
              几台攻城单位拆掉一座建筑要多久：击数、游戏秒、<span className="num">1.7</span> 倍速度下的现实秒。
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
      {mapTacticReturn && <MapTacticReturnBar snapshot={mapTacticReturn} />}
      <div className="siege-grid">
        <div className="siege-inputs">
          <section className="siege-panel" aria-labelledby="siege-attacker-title">
            <h2 id="siege-attacker-title">攻方</h2>
            <div className="siege-field">
              <label htmlFor="siege-unit">攻城单位</label>
              <select id="siege-unit" value={config.unit} onChange={(e) => update({ unit: Number(e.target.value) })}>
                {SIEGE_UNIT_IDS.flatMap((id) =>
                  core.unitById[id]
                    ? [
                        <option key={id} value={id}>
                          {core.unitById[id]!.zh}
                        </option>,
                      ]
                    : [],
                )}
              </select>
            </div>
            <div className="siege-field">
              <label htmlFor="siege-count">数量</label>
              <div className="siege-quantity">
                <div className={isCountInvalid ? 'siege-stepper is-invalid' : 'siege-stepper'}>
                  <button
                    type="button"
                    aria-label={`减少一${counter}`}
                    disabled={!canDecrement}
                    onClick={() => changeCount(Number(stepQuantity(countInputValue, -1, SIEGE_COUNT_BOUNDS)))}
                  >
                    <Icon name="minus" />
                  </button>
                  <input
                    id="siege-count"
                    className="num"
                    type="text"
                    inputMode="numeric"
                    value={countInputValue}
                    aria-invalid={isCountInvalid ? true : undefined}
                    aria-describedby={isCountInvalid ? 'siege-count-error' : undefined}
                    onChange={(e) => onCountChange(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={`增加一${counter}`}
                    disabled={!canIncrement}
                    onClick={() => changeCount(Number(stepQuantity(countInputValue, 1, SIEGE_COUNT_BOUNDS)))}
                  >
                    <Icon name="plus" />
                  </button>
                </div>
                <div className="siege-chips" role="group" aria-label="常用数量">
                  {[1, 4, 6].map((n) => (
                    <button type="button" className="num" key={n} aria-pressed={!isCountInvalid && config.n === n} onClick={() => changeCount(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              {isCountInvalid && (
                <p id="siege-count-error" className="siege-field-error">
                  <Icon name="triangle-alert" />
                  <span>
                    数量须为 <span className="num nw">1–{SIEGE_MAX_COUNT}</span> 的整数。
                  </span>
                </p>
              )}
            </div>
            <div className="siege-field">
              <label htmlFor="siege-civ">攻方文明</label>
              <select id="siege-civ" value={config.civ} onChange={(e) => update({ civ: e.target.value })}>
                <option value="">不限文明（无文明加成）</option>
                {civs.map((c) => (
                  <option key={c.en} value={c.en}>
                    {c.zh}
                  </option>
                ))}
              </select>
              <p className="siege-note siege-civ-note">{civNote}</p>
            </div>
            <fieldset className="siege-field siege-techs" data-testid="siege-attacker-techs">
              <legend>攻方攻城科技</legend>
              {attackerTechs.length > 0 ? (
                <>
                  <div className="siege-techs-bar">
                    <button type="button" disabled={allTechsSelected} onClick={() => update({ techs: attackerTechs.map((t) => t.id) })}>
                      攻方满科技
                    </button>
                    <button type="button" disabled={config.techs.length === 0} onClick={() => update({ techs: [] })}>
                      清空
                    </button>
                    <span className="siege-techs-count nw">
                      已选{' '}
                      <span className="num nw">
                        {config.techs.length}/{attackerTechs.length}
                      </span>
                    </span>
                  </div>
                  <div className="siege-toggles">
                    {attackerTechs.map((t) => {
                      const checked = config.techs.includes(t.id);
                      return (
                        <label className={checked ? 'siege-check siege-check-active' : 'siege-check'} key={t.id}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => update({ techs: toggleSiegeTech(t.id, config.techs, attackerTechs, core.techById) })}
                          />
                          <span>{t.zh}</span>
                          {t.type === 'UniqueTech' && <span className="siege-tech-tag nw">独科</span>}
                        </label>
                      );
                    })}
                  </div>
                  {techsHint && <p className="siege-note siege-techs-hint">{techsHint}</p>}
                  {trimmedTechIds && trimmedTechIds.length > 0 && (
                    <p className="siege-note siege-techs-trimmed" data-testid="siege-techs-trimmed" role="status">
                      未计入此配置不适用的科技。实际计入：{attackTechNames.length ? attackTechNames.join('、') : '无'}。
                    </p>
                  )}
                </>
              ) : (
                <p className="siege-note siege-techs-empty">{siegeTechsEmptyNote(u, config.civ)}</p>
              )}
            </fieldset>
          </section>
          <SiegeTargetPanel
            buildings={core.buildings}
            selectedBuilding={b}
            targetAge={config.bage}
            targetAgeNote={targetAgeNote}
            emptyArmorNote={isTraction ? '石墙不支持石工术、建筑学，未提供守方科技选项。' : undefined}
            armorTechs={armorTechs}
            selectedArmor={config.armor}
            techById={core.techById}
            garrison={garrison}
            onBuildingChange={(bldg) => update({ bldg })}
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
              {isTraction && result ? (
                <TractionSiegeResult
                  u={u}
                  b={b}
                  config={config}
                  counter={counter}
                  result={result}
                  attackTechNames={attackTechNames}
                  armorTechNames={armorTechNames}
                />
              ) : result?.verified ? (
                <section className="siege-result" data-testid="siege-result" aria-labelledby="siege-result-title">
                  <h2 id="siege-result-title" className="calc-dock-target" tabIndex={-1}>
                    {title}
                  </h2>
                  <div className="siege-conds" data-testid="siege-conditions">
                    <span className="siege-cond nw">{conditions.civText}</span>
                    <span className={conditions.techActive ? 'siege-cond siege-cond-active' : 'siege-cond siege-cond-muted'}>
                      {conditions.techActive && <Icon name="flask-conical" />}
                      <span>{conditions.techText}</span>
                    </span>
                    <span
                      className={conditions.targetAgeCustom ? 'siege-cond siege-cond-active siege-cond-target' : 'siege-cond siege-cond-target'}
                      data-testid="siege-cond-target"
                    >
                      <span className="nw">{conditions.targetAgeText}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="num nw">{result.targetHp} HP</span>
                    </span>
                    {conditions.armorText && <span className="siege-cond">{conditions.armorText}</span>}
                  </div>
                  <dl className="siege-metrics">
                    <div>
                      <dt>击数</dt>
                      <dd className="num" data-testid="siege-hits">
                        {result.hits}
                      </dd>
                    </div>
                    <div className="siege-primary">
                      <dt>游戏秒</dt>
                      <dd className="num" data-testid="siege-game-seconds">
                        {formatSiegeSeconds(result.gameSeconds)}
                      </dd>
                    </div>
                    <div>
                      <dt>现实秒</dt>
                      <dd className="num" data-testid="siege-real-seconds">
                        {formatSiegeRealSeconds(result.realSeconds)}
                      </dd>
                    </div>
                  </dl>
                  <div className="siege-result-foot">
                    <span>
                      现实秒 = 游戏秒 ÷ <span className="num">1.7</span>（标准速度）
                    </span>
                    <span className="siege-data">
                      <Icon name="database" />
                      <span className="num">DE {__DATA_SOURCES__.patch.build}</span>
                    </span>
                  </div>
                </section>
              ) : (
                result && (
                  <section className="siege-unverified" data-testid="siege-unverified" role="status" aria-labelledby="siege-unverified-why">
                    <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
                      <Icon name="circle-alert" />
                      {SIEGE_MANGONEL_IDS.includes(u.id) ? '规则未核实' : '数据未核实'}，暂不计算
                    </h2>
                    <p data-testid="siege-unverified-reason">{unverifiedBody(result.reason)}</p>
                    <div className="siege-gap-feedback">
                      <FeedbackLink kind="data" label="反馈数据缺口" />
                    </div>
                  </section>
                )
              )}
            </div>
          )}
          {shareControls}
          {!isCountInvalid && result?.verified && (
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
    </section>
  );
}
