import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../data';
import { useCore, useTrees } from '../../data/hooks';
import {
  DEFAULT_HEALING_CONFIG,
  availableHealingTechs,
  calculateGarrisonHealing,
  freeHealingTechs,
  getHealingBuildings,
  getHealingCandidates,
  readHealingConfig,
  resolveBuildingHealingHandoff,
  toggleHealingTech,
  writeHealingConfig,
  type HealingConfig,
  type HealingContext,
} from '../../domain/garrisonHealing';
import { unitTierOf } from '../../domain/family';
import { FEMALE_VILLAGER_ID, VILLAGER_UNIT_ID } from '../../domain/gameIds';
import { getGarrisonBuildingAge, type GarrisonCandidate, type GarrisonEntry } from '../../domain/garrisonGeneral';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { Loading } from '../../shared/ui/widgets';
import { CalcDock } from '../../shared/ui/CalcDock';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { ToolGrid } from '../../shared/ui/ToolShell';
import { UnitOptionPicker, type UnitOptionFallback, type UnitOptionItem } from '../../shared/ui/UnitOptionPicker';
import { useShareLink } from '../../shared/ui/useShareLink';
import './garrisonHealing.css';

const HEALING_PILL: Record<string, string> = {
  valid: '静态驻军治疗 · 可计算',
  complete: '已达目标 HP · 0 秒',
  'zero-rate': '零速率暂停 · 不可用 0 秒表示',
  ineligible: '无治疗资格 · 已暂停',
  unverified: '机制待核实 · 已暂停',
  invalid: '输入无效 · 已暂停',
};

const num = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const NUM_UNIT_RE = /(\d+(?:\.\d+)?(?:\s*(?:生命|HP))?)/g;
function renderNumText(text: string) {
  return text.split(NUM_UNIT_RE).map((part, index) =>
    index % 2 === 1 ? (
      <span className="num nw" key={index}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}
const ENTRY_LABEL: Record<GarrisonEntry, string> = { enter: '从外部进入', created: '生产后留驻', deposit: '存放圣物' };
const entries = (candidate: GarrisonCandidate | undefined): GarrisonEntry[] => [
  ...(candidate?.canEnter ? ['enter' as const] : []),
  ...(candidate?.canCreate ? ['created' as const] : []),
  ...(candidate?.canDeposit ? ['deposit' as const] : []),
];
const STATUS_LABEL = {
  valid: '理论恢复时间',
  complete: '已达到目标，无需恢复',
  invalid: '当前配置无法计算',
  ineligible: '不具备建筑治疗资格',
  'zero-rate': '建筑治疗速率为零',
  unverified: '治疗机制待核实',
};

export default function GarrisonHealing() {
  const core = useCore(),
    trees = useTrees();
  if (!core || !trees)
    return (
      <section className="pane">
        <Loading />
      </section>
    );
  return <HealingBody ctx={{ core, trees }} />;
}

function HealingBody({ ctx }: { ctx: HealingContext }) {
  const [, setParams] = useSearchParams();
  const source = useLocation().search;
  const handoff = useMemo(() => resolveBuildingHealingHandoff(source, { core: ctx.core, trees: ctx.trees }), [source, ctx.core, ctx.trees]);
  const decoded = useMemo(
    () =>
      handoff.kind === 'resolved'
        ? { config: handoff.config, errors: [] as string[] }
        : readHealingConfig(new URLSearchParams(source), { core: ctx.core, trees: ctx.trees }, source),
    [handoff, source, ctx.core, ctx.trees],
  );
  useEffect(() => {
    if (handoff.kind !== 'resolved') return;
    setParams(handoff.canonicalParams, { replace: true });
  }, [handoff, setParams]);
  const [draft, setDraft] = useState({ source, config: decoded.config });
  const config = draft.source === source ? draft.config : decoded.config;
  const {
    copy: copyLink,
    status: shareStatus,
    manualLink,
    reset: resetShare,
  } = useShareLink({
    stateKey: JSON.stringify([source, config]),
    successMessage: '链接已复制，包含当前全部设置。',
    failureMessage: '自动复制失败，请手动复制下方链接。',
  });
  // Discard an unfinished draft when history navigation selects another URL.
  // Returning to its old URL must restore that URL rather than revive the draft.
  if (draft.source !== source) setDraft({ source, config: decoded.config });
  const result = calculateGarrisonHealing(ctx, config);
  const buildings = getHealingBuildings(ctx);
  const candidates = getHealingCandidates(ctx, config);
  const candidate = candidates.find((unit) => unit.id === config.unitId);
  const options = entries(candidate);
  const available = availableHealingTechs(ctx, config);
  const free = new Set(freeHealingTechs(ctx, config));
  const selected = new Set([...result.selected, ...free]);
  const locked = decoded.errors.length > 0;
  const errors = [...new Set([...decoded.errors, ...result.errors])];
  const currentHpError = !locked ? result.fieldErrors.currentHp : undefined;
  const targetHpError = !locked ? result.fieldErrors.targetHp : undefined;
  const unitOptions: UnitOptionItem[] = candidates.map((unit) => {
    const catUnit = ctx.core.unitById[unit.id] ?? (unit.id === FEMALE_VILLAGER_ID ? ctx.core.unitById[VILLAGER_UNIT_ID] : undefined);
    return {
      value: String(unit.id),
      unitId: catUnit?.id,
      zh: unit.zh,
      en: unit.en,
      pic: catUnit?.pic ?? null,
      tier: unitTierOf(unit.id, ctx.core.fam),
      triggerMeta: unit.category,
      optionMeta: unit.en ? `${unit.en} · ${unit.category}` : unit.category,
      py: catUnit?.py,
      pyi: catUnit?.pyi,
      keywords: [unit.category],
    };
  });
  let unitFallback: UnitOptionFallback | undefined;
  if (!candidate) {
    const unitRec = ctx.core.unitById[config.unitId] ?? (config.unitId === FEMALE_VILLAGER_ID ? ctx.core.unitById[VILLAGER_UNIT_ID] : undefined);
    const knownZh = config.unitId === FEMALE_VILLAGER_ID ? '女村民' : (unitRec?.zh ?? ctx.core.buildingById[config.unitId]?.zh);
    unitFallback = {
      zh: knownZh ?? `单位 ${config.unitId}`,
      pic: unitRec?.pic ?? null,
      tier: unitTierOf(config.unitId, ctx.core.fam),
      unknown: !knownZh,
    };
  }
  const blocked = locked || result.status === 'invalid';
  const unshareable = blocked || (result.status === 'ineligible' && config.entry !== 'deposit');

  const update = (next: HealingConfig) => {
    if (locked) return;
    setDraft({ source, config: next });
    resetShare();
    // Keep unfinished HP input editable without turning it into a broken URL.
    // Directly opened malformed links remain locked until the explicit reset.
    const nextStatus = calculateGarrisonHealing(ctx, next).status;
    if (nextStatus !== 'invalid' && !(nextStatus === 'ineligible' && next.entry !== 'deposit')) setParams(writeHealingConfig(next), { replace: true });
  };
  const changeContext = (patch: Partial<HealingConfig>) => {
    let next = { ...config, ...patch, techs: [] };
    const allowed = buildings.filter((building) => building.civs.includes(next.civ) && getGarrisonBuildingAge(building, next.civ, ctx.trees) <= next.age);
    if (!allowed.some((building) => building.id === next.buildingId) && allowed[0]) next = { ...next, buildingId: allowed[0].id };
    const units = getHealingCandidates(ctx, next);
    const unit = units.find((item) => item.id === next.unitId) ?? units.find((item) => item.id === 83) ?? units[0];
    const unitEntries = entries(unit);
    if (unit) next = { ...next, unitId: unit.id, entry: unitEntries.includes(next.entry) ? next.entry : (unitEntries[0] ?? 'enter') };
    update(next);
  };
  const reset = () => {
    const next = { ...DEFAULT_HEALING_CONFIG, techs: [] };
    setDraft({ source: '?' + writeHealingConfig(next).toString(), config: next });
    setParams(writeHealingConfig(next), { replace: true });
    resetShare();
  };
  const copy = async () => {
    if (unshareable) return;
    await copyLink(() => {
      const url = new URL(document.baseURI);
      url.search = '';
      url.hash = '/garrison-healing?' + writeHealingConfig(config).toString();
      return url.href;
    });
  };
  const comparison = [
    { label: '未研究草药', value: result.beforeHerbal, testId: 'healing-before' },
    { label: '草药生效后', value: result.afterHerbal, testId: 'healing-after' },
  ];
  const beforeRate = result.beforeHerbal.hpPerSecond,
    afterRate = result.afterHerbal.hpPerSecond;
  const multiplier = beforeRate !== null && beforeRate > 0 && afterRate !== null ? afterRate / beforeRate : null;

  const displayStatus = locked ? 'invalid' : result.status;

  return (
    <section className="pane healing-page" data-testid="garrison-healing-page">
      <ToolPageHeader
        kicker="GARRISON HEALING"
        title="驻军回血"
        description="查看一个单位在建筑内的静态治疗速率，以及草药前后的理论恢复时间。时间均为游戏时间。"
        dock={
          <CalcDock
            note={shareStatus}
            resultId="healing-result-title"
            actions={[{ label: '复制回血方案', icon: 'copy', disabled: unshareable, onClick: () => void copy() }]}
          />
        }
      />
      {manualLink && (
        <label className="healing-manual">
          回血方案链接
          <input readOnly value={manualLink} onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
      {locked && (
        <div role="alert" className="healing-error" data-testid="healing-link-error">
          <h2>链接无效，配置已锁定</h2>
          <p>请显式重置后重新配置。修改其他字段不会清除损坏链接。</p>
          <ul>
            {decoded.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
          <button type="button" className="btn" onClick={reset}>
            重置回血方案
          </button>
        </div>
      )}

      <ToolGrid className="healing-columns">
        <section className="healing-card ds-panel" aria-labelledby="healing-config-title">
          <h2 id="healing-config-title">恢复配置</h2>
          <fieldset disabled={locked} className="healing-fields ds-grid-2" aria-label="回血配置">
            <div className="healing-field">
              <label htmlFor="healing-civ">文明</label>
              <CivPicker
                id="healing-civ"
                label="回血文明"
                value={config.civ}
                disabled={locked}
                emptyText={config.civ && !civByEn(config.civ) ? `无效文明：${config.civ}` : undefined}
                invalid={Boolean(config.civ) && !civByEn(config.civ)}
                onChange={(civ) => changeContext({ civ })}
              />
            </div>
            <div className="healing-field">
              <label htmlFor="healing-age">时代</label>
              <AgePicker
                variant="popover"
                id="healing-age"
                label="回血时代"
                value={String(config.age)}
                options={buildAgeOptions()}
                disabled={locked}
                onChange={(v) => changeContext({ age: Number(v) })}
              />
            </div>
            <label className="healing-span">
              建筑
              <select aria-label="回血建筑" value={config.buildingId} onChange={(event) => changeContext({ buildingId: Number(event.target.value) })}>
                {!buildings.some((building) => building.id === config.buildingId) && <option value={config.buildingId}>不可用建筑</option>}
                {buildings.map((building) => (
                  <option
                    value={building.id}
                    key={building.id}
                    disabled={!building.civs.includes(config.civ) || getGarrisonBuildingAge(building, config.civ, ctx.trees) > config.age}
                  >
                    {building.zh}
                  </option>
                ))}
              </select>
            </label>
            <div className="healing-field healing-span">
              <label htmlFor="healing-unit">单位</label>
              <UnitOptionPicker
                id="healing-unit"
                label="回血单位"
                value={String(config.unitId)}
                options={unitOptions}
                fallback={unitFallback}
                invalid={!candidate}
                disabled={locked}
                searchable
                searchPlaceholder="搜索回血单位（中文、英文或拼音）"
                emptyText="当前组合没有可用驻留单位"
                onChange={(nextVal) => {
                  const unitId = Number(nextVal);
                  const nextEntries = entries(candidates.find((unit) => unit.id === unitId));
                  const next = { ...config, unitId, entry: nextEntries.includes(config.entry) ? config.entry : (nextEntries[0] ?? 'enter') };
                  const related = new Set(availableHealingTechs(ctx, next).map((tech) => tech.id));
                  update({ ...next, techs: config.techs.filter((id) => related.has(id)) });
                }}
              />
            </div>
            <label className="healing-span">
              驻留方式
              <select aria-label="回血驻留方式" value={config.entry} onChange={(event) => update({ ...config, entry: event.target.value as GarrisonEntry })}>
                {!options.includes(config.entry) && <option value={config.entry}>{ENTRY_LABEL[config.entry]}（不适用）</option>}
                {options.map((entry) => (
                  <option value={entry} key={entry}>
                    {ENTRY_LABEL[entry]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              当前 HP
              <input
                type="text"
                inputMode="decimal"
                aria-label="当前 HP"
                aria-invalid={currentHpError ? true : undefined}
                aria-describedby={currentHpError ? 'healing-error-current-hp' : undefined}
                value={config.currentHp}
                onChange={(event) => update({ ...config, currentHp: event.target.value })}
              />
            </label>
            <label>
              目标 HP
              <input
                type="text"
                inputMode="decimal"
                aria-label="目标 HP"
                aria-invalid={targetHpError ? true : undefined}
                aria-describedby={targetHpError ? 'healing-error-target-hp' : undefined}
                value={config.targetHp}
                onChange={(event) => update({ ...config, targetHp: event.target.value })}
              />
            </label>
            {(currentHpError || targetHpError) && (
              <div className="healing-span healing-field-errors ds-grid-sm">
                {currentHpError && (
                  <p id="healing-error-current-hp" className="healing-field-error ds-row">
                    <Icon name="triangle-alert" />
                    <span>{renderNumText(currentHpError)}</span>
                  </p>
                )}
                {targetHpError && (
                  <p id="healing-error-target-hp" className="healing-field-error ds-row">
                    <Icon name="triangle-alert" />
                    <span>{renderNumText(targetHpError)}</span>
                  </p>
                )}
              </div>
            )}
          </fieldset>
          <p className="note" data-testid="healing-max-hp">
            所选单位最大 HP：{result.maxHp === null ? '待核实' : <strong className="healing-number">{num(result.maxHp)} HP</strong>}。
            切换文明、时代或建筑会清空自选科技；切换单位仅保留相关科技。当前与目标 HP 均保留，超出新上限时请手动修正。
          </p>
          {candidates.length === 0 && <p className="healing-warning">当前组合没有可用驻留单位，请更换建筑、文明或时代。</p>}
          {candidate?.reason && <p className="note">{candidate.reason}</p>}
          {config.entry === 'created' && (
            <p className="healing-warning" data-testid="healing-created-warning">
              生产后留驻仅表示单位自产后留在建筑内，不表示受伤单位能从外部重新进入。此项不提供返场疗伤建议。
            </p>
          )}
          {config.entry === 'deposit' && <p className="healing-warning">圣物存放与单位恢复不同，驻留合法不等于具备治疗资格。</p>}
          <fieldset disabled={locked} className="healing-techs">
            <legend>影响 HP 与治疗的已研究科技</legend>
            <p className="note">前置联动；免费及自动科技各生效一次。不从弹丸科技列表推断治疗效果。</p>
            <div className="healing-tech-grid ds-grid-sm">
              {available.map((tech) => (
                <label key={tech.id}>
                  <input
                    type="checkbox"
                    checked={selected.has(tech.id)}
                    disabled={free.has(tech.id)}
                    onChange={() => update({ ...config, techs: toggleHealingTech(ctx, config, tech.id) })}
                  />
                  <span>
                    {tech.zh}
                    {free.has(tech.id) ? '（免费，自动生效）' : ''}
                  </span>
                </label>
              ))}
            </div>
            {available.length === 0 && <p className="note">当前组合没有可选择的相关科技。</p>}
            <button type="button" className="btn" onClick={() => update({ ...config, techs: [] })}>
              清空自选科技
            </button>
          </fieldset>
          <p>
            <Link className="ulink" to={`/building/${config.buildingId}?tab=garrison`}>
              查看建筑驻军配置与弹丸预览
            </Link>
          </p>
        </section>

        <section className="healing-card healing-result ds-panel" aria-labelledby="healing-result-title" data-testid="healing-result" data-status={displayStatus}>
          <span className={`ds-pill healing-status-pill is-${displayStatus}`}>{HEALING_PILL[displayStatus]}</span>
          <h2 id="healing-result-title" className="calc-dock-target" tabIndex={-1}>
            {locked ? '链接无效，暂停计算' : STATUS_LABEL[result.status]}
          </h2>
          {blocked ? (
            <div role={locked ? undefined : 'alert'} className="healing-error">
              {!locked && (
                <ul>
                  {errors.map((error) => (
                    <li key={error}>{renderNumText(error)}</li>
                  ))}
                </ul>
              )}
              <p>修正当前配置后再查看恢复时间。HP 输入不会自动夹到最大值。</p>
            </div>
          ) : (
            <>
              <p>{result.reason}</p>
              {(result.status === 'valid' || result.status === 'complete') && (
                <dl className="healing-metrics ds-grid-2">
                  <div>
                    <dt>达到目标</dt>
                    <dd className="healing-number" data-testid="healing-seconds">
                      {result.seconds === null ? '待核实' : `${num(result.seconds)} 秒`}
                    </dd>
                  </div>
                  <div>
                    <dt>建筑治疗</dt>
                    <dd className="healing-number" data-testid="healing-rate">
                      {result.hpPerMinute === null ? '待核实' : `${num(result.hpPerMinute)} HP / 分钟`}
                    </dd>
                  </div>
                  <div>
                    <dt>恢复区间</dt>
                    <dd className="healing-number">
                      {config.currentHp} 至 {config.targetHp} HP
                    </dd>
                  </div>
                </dl>
              )}
              {!['valid', 'complete'].includes(result.status) && (
                <p className="healing-warning" data-testid="healing-paused">
                  已暂停恢复时间计算。该状态不能用零秒表示。
                </p>
              )}
              <h3>草药前后对照</h3>
              <p className="note">使用相同的绝对当前 HP 与目标 HP。若某侧最大 HP 不足，该侧暂停比较，不改变目标。</p>
              <div className="healing-comparison ds-grid-2">
                {comparison.map(({ label, value, testId }) => (
                  <section key={label} aria-label={label} data-testid={testId} data-status={value.status}>
                    <h4>{label}</h4>
                    <p>{value.reason}</p>
                    {value.hpPerMinute !== null && <p className="healing-number">{num(value.hpPerMinute)} HP / 分钟</p>}
                    {value.seconds !== null ? <strong className="healing-number">{num(value.seconds)} 秒</strong> : <strong>暂停比较</strong>}
                  </section>
                ))}
              </div>
              {multiplier !== null && (
                <p className="healing-multiplier ds-text2-sm" data-testid="healing-multiplier">
                  草药后速率为原来的 <strong className="healing-number">{num(multiplier)} 倍</strong>，即增加{' '}
                  <strong className="healing-number">{num((multiplier - 1) * 100)}%</strong>。 百分比表示新增部分；免费草药不会再重复乘一次。
                </p>
              )}
              {result.warnings.length > 0 && (
                <ul className="healing-warning">
                  {result.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}
            </>
          )}
          {!locked && (
            <button type="button" className="btn" onClick={reset}>
              重置回血方案
            </button>
          )}
        </section>
      </ToolGrid>

      <section className="healing-card healing-boundary ds-panel ds-text2-sm" aria-labelledby="healing-boundary-title">
        <h2 id="healing-boundary-title">来源与计算范围</h2>
        <p>
          固定数据：DE Update {__DATA_SOURCES__.patch.build}。建筑速率、相关科技与治疗资格由固定版 .dat 可复现导出，驻留权限复用驻军兼容性模型，最大 HP
          使用单位科技模型。
        </p>
        <p>假定一个目标已在建筑内、没有继续受伤，只计算建筑提供的静态治疗。机械等机制尚未核实的组合会暂停；未经过当前版本游戏客户端实测。</p>
        <p>不计单位自身再生、僧侣主动治疗或范围治疗，不模拟往返、微操、战斗与批次调度，也不据此判断治疗是否回本。</p>
        <p>
          <Link className="ulink" to="/about-data">
            查看本站数据来源
          </Link>
        </p>
      </section>
    </section>
  );
}
