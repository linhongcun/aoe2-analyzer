import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { civByEn } from '../../data';
import { ARMY_RESEARCH } from '../../data/armyResearch';
import { armyResearchChoices, evaluateArmyCost, researchKey } from '../../domain/armyCost';
import { ARMY_RESEARCH_STATES as STATES } from '../../domain/armyResearchEvidence';
import { ARMY_COST_DATA, emptyArmyCost, type ArmyCostConfig } from '../../domain/armyCostConfig';
import { unitTierOf } from '../../domain/family';
import { productionUnits, PRODUCTION_UNLOCK_TECH_IDS, type ProductionContext } from '../../domain/production';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { unitTrainCount } from '../../domain/trainBatch';
import { CostView } from '../../shared/ui/art';
import { CalcDock } from '../../shared/ui/CalcDock';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { PairOddBillingHint } from '../../shared/ui/PairTrainingHint';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { UnitAvatar, UnitTierBadge } from '../../shared/ui/UnitOptionPicker';
import { useShareLink } from '../../shared/ui/useShareLink';
import { ProductionCrumbs, ProductionModeNav } from './ProductionModeNav';
import { PRODUCTION_MODE_LABELS } from '../../domain/productionMode';
import { decodeArmyCost, encodeArmyCost } from './armyCostCodec';
import { ArmyResultsPanel } from './ArmyResultsPanel';
import { ArmyUnitPicker } from './ArmyUnitPicker';
import { armySupplyHref } from './armySupplyCodec';
import { readProductionDrafts, saveArmyCostDraft } from './productionDrafts';
import { buildProductionTargets } from './productionTargets';
import { ProductionTransferBanner } from '../../shared/ui/ProductionTransferBanner';
import { ARMY_COST_EXAMPLE_CONFIG, ARMY_COST_EXAMPLE_PROMPT, canShowArmyCostExample, ProdExampleGuide } from './ProdExampleGuide';
import './armyCost.css';

export default function ArmyCost({ context, loadingError }: { context: ProductionContext | null; loadingError: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const decoded = useMemo(() => decodeArmyCost(location.search), [location.search]);
  const config = decoded.config;
  useEffect(() => saveArmyCostDraft(decoded), [decoded]);
  const targets = useMemo(
    () => buildProductionTargets({ ctx: context, current: 'army', search: location.search, armyConfig: config ?? undefined, drafts: readProductionDrafts() }),
    [context, config, location.search],
  );
  const civ = config?.civ;
  const age = config?.age;
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState<number | null>(null);
  const [doneSearch, setDoneSearch] = useState('');
  const [targetSearch, setTargetSearch] = useState('');
  const editRef = useRef<HTMLButtonElement>(null);
  const restoreEditFocusRef = useRef(false);
  const editorTitle = useRef<HTMLHeadingElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const manualLinkRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing && restoreEditFocusRef.current) {
      restoreEditFocusRef.current = false;
      editRef.current?.focus({ preventScroll: true });
    }
  }, [editing]);
  const share = useShareLink({ stateKey: location.search });
  const result = useMemo(() => (context && config && !decoded.dataChanged ? evaluateArmyCost(context, config) : null), [context, config, decoded.dataChanged]);
  const supplyHref = config && result && !result.blocked.length ? armySupplyHref(config) : null;
  const units = useMemo(
    () =>
      context && civ && age && civByEn(civ) && /^[1-4]$/.test(age)
        ? productionUnits(context, { civ, age: Number(age), techs: [...PRODUCTION_UNLOCK_TECH_IDS], rows: [], walk: 0, farm: 0 })
        : [],
    [context, civ, age],
  );
  const choices = useMemo(() => {
    const keys = new Set<string>(config ? [...config.done, ...config.targets] : []);
    const scoped = new Set(context && config ? armyResearchChoices(context, config, false).map(researchKey) : []);
    if (context && config) for (const id of armyResearchChoices(context, config)) keys.add(researchKey(id));
    for (const e of result?.ledger ?? []) keys.add(e.key);
    return [...keys].map((key) => ({
      key,
      scoped: scoped.has(key),
      entry: result?.ledger.find((e) => e.key === key),
      name: result?.ledger.find((e) => e.key === key)?.name ?? ARMY_RESEARCH.nodes[key.slice(2)]?.name ?? `未识别研究 ${key}`,
    }));
  }, [context, config, result]);
  const update = (next: ArmyCostConfig, confirmData = false) => {
    share.reset();
    navigate(
      '/production?' + encodeArmyCost(next, decoded.dataChanged && !confirmData ? new URLSearchParams(location.search).get('acdata')! : ARMY_COST_DATA),
      { replace: true },
    );
  };
  const focus = (element: HTMLElement | null) => {
    element?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    element?.focus({ preventScroll: true });
  };
  const toggle = (field: 'done' | 'targets', key: string) => {
    if (!config) return;
    const next = config[field].includes(key) ? config[field].filter((k) => k !== key) : [...config[field], key];
    update({ ...config, [field]: next });
  };
  const copy = () => {
    const url = new URL(window.location.href);
    url.hash = '/production?' + encodeArmyCost(config!);
    void share.copy(url.href);
  };
  const rowEdit = (index: number, patch: Partial<ArmyCostConfig['rows'][number]>) =>
    config && update({ ...config, rows: config.rows.map((r, i) => (i === index ? { ...r, ...patch } : r)) });
  const closePicker = () => {
    const index = picker;
    setPicker(null);
    if (index !== null) requestAnimationFrame(() => (document.getElementById(`army-unit-${index}`) ?? addRef.current)?.focus());
  };
  const openEditor = () => {
    setEditing(true);
    requestAnimationFrame(() => focus(editorTitle.current));
  };
  const renderResearch = (field: 'done' | 'targets', query: string, setQuery: (value: string) => void) => (
    <fieldset className="army-card ds-panel">
      <legend>{field === 'done' ? '已完成' : '本次目标'}</legend>
      <p className="note">{field === 'done' ? '只标记已经研究的项目；低级前置自动推导，不重收历史费用。' : '可选强化默认不选；形态必需和必要前置自动保留。'}</p>
      <label>
        搜索{field === 'done' ? '已完成研究' : '目标研究'}
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {choices
        .filter((c) => c.name.includes(query) || c.key.includes(query))
        .map((c) => {
          const manual = !!config?.[field].includes(c.key);
          const derived = field === 'done' ? c.entry && ['inferred-done', 'free'].includes(c.entry.status) : c.entry?.status === 'planned' && !manual;
          return (
            <div key={c.key} className="army-research-choice">
              <label>
                <input type="checkbox" checked={manual || !!derived} disabled={!!derived && !manual} onChange={() => toggle(field, c.key)} />
                <span>
                  {c.name}
                  <small>
                    {c.entry ? STATES[c.entry.status] : field === 'targets' && !c.scoped ? '作用域未核实，本次目标暂不计入' : '可选'}
                    {derived ? ' · 由当前目标或形态推导' : ''}
                  </small>
                </span>
              </label>
              {manual && c.entry?.status === 'invalid' && (
                <button className="btn" type="button" onClick={() => toggle(field, c.key)}>
                  移除无效项
                </button>
              )}
            </div>
          );
        })}
      {!choices.length && <p className="note">先添加兵种，再选择相关研究。</p>}
    </fieldset>
  );
  return (
    <section className="pane army-cost-page" data-testid="army-cost-page">
      <ToolPageHeader
        kicker="PRODUCTION & COST"
        title={PRODUCTION_MODE_LABELS.army}
        description="从已完成科技出发，计算补齐阵容还要投入的训练费与研究费。"
        top={<ProductionCrumbs crumb={PRODUCTION_MODE_LABELS.army} />}
        subnav={<ProductionModeNav targets={targets} />}
        dock={
          <CalcDock
            actions={[{ label: '复制方案链接', icon: 'copy', primary: true, disabled: !config || decoded.dataChanged, onClick: copy }]}
            resultId={editing || !config ? undefined : 'army-result-title'}
            note={share.status}
          />
        }
      />
      <ProductionTransferBanner
        armySummary={
          config && context
            ? [
                ...config.rows.map((row) => `${row.qty ? row.qty + ' 个' : '待填写数量的'}${context.core.unitById[row.unit]?.zh ?? row.unit}`),
                ...config.done.map((key) => `已完成的${context.core.techById[Number(key.slice(2))]?.zh ?? key}`),
                ...config.targets.map((key) => `目标研究${context.core.techById[Number(key.slice(2))]?.zh ?? key}`),
              ].join('、')
            : undefined
        }
      />
      <p className="army-boundary ds-surface ds-row">
        <Icon name="info" />
        <span>
          本期只算新增训练与研究。假设已具备必要的训练与研究建筑，不核实建筑存量、不计建筑投资、升时代、人口住房、维修及其它转型投入；不提供成型时间。
        </span>
      </p>
      {['rows', 'units', 'techs'].some((key) => new URLSearchParams(location.search).has(key)) && (
        <p className="note">链接中的旧模式兵种与科技字段未用于此模式；请分别设置本次阵容、已完成和目标研究。</p>
      )}
      {location.state?.fromArmySupply === true && (
        <p className="note" role="status">
          原兵种、数量和研究状态未更改。
        </p>
      )}
      {share.manualLink && (
        <label>
          手动复制完整链接
          <input readOnly ref={manualLinkRef} value={share.manualLink} onFocus={(e) => e.target.select()} />
          <button
            type="button"
            className="btn"
            onClick={() => {
              manualLinkRef.current?.focus();
              manualLinkRef.current?.select();
            }}
          >
            选中链接
          </button>
        </label>
      )}
      {!config ? (
        <section className="army-card ds-panel">
          <h2>无法打开这个方案链接</h2>
          <div role="alert">
            {decoded.errors.map((e) => (
              <p key={e}>{e}</p>
            ))}
          </div>
          <div className="army-actions ds-row-wrap-between">
            <label>
              原始参数
              <textarea readOnly value={location.search} />
            </label>
            <button className="btn" type="button" onClick={() => void share.copy(location.search)}>
              复制原始参数
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                if (window.confirm('重新开始会清空当前无法解析的方案，是否继续？')) update(emptyArmyCost());
              }}
            >
              重新开始
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="army-context army-card ds-panel">
            <h2>文明与时代</h2>
            <div className="army-fields ds-grid-2">
              <div className="army-field">
                <label htmlFor="army-civ">文明</label>
                <CivPicker
                  id="army-civ"
                  label="阵容文明"
                  value={config.civ}
                  emptyText={!civByEn(config.civ) ? `无效文明：${config.civ}` : undefined}
                  invalid={!civByEn(config.civ)}
                  onChange={(nextCiv) => update({ ...config, civ: nextCiv })}
                />
              </div>
              <div className="army-field">
                <label htmlFor="army-age">已到达时代</label>
                <AgePicker
                  variant="popover"
                  id="army-age"
                  label="已到达时代"
                  value={config.age}
                  options={buildAgeOptions()}
                  invalid={!/^[1-4]$/.test(config.age)}
                  invalidText={`无效时代：${config.age}`}
                  onChange={(v) => update({ ...config, age: v })}
                />
              </div>
            </div>
            <p className="note">按当前已到达时代计价，不比较跨时代研究顺序。切换后保留原有项，并重新核验。</p>
          </div>
          {decoded.dataChanged && (
            <section className="army-card ds-panel" role="alert">
              <h2>数据版本已变化</h2>
              <p>
                输入已保留，旧版金额不会沿用。确认后按当前 DE Update <span className="num">{ARMY_COST_DATA}</span> 重新核算。
              </p>
              <label>
                原始参数
                <textarea readOnly value={location.search} />
              </label>
              <button className="btn" type="button" onClick={() => void share.copy(location.search)}>
                复制原始参数
              </button>
              <button className="btn" type="button" onClick={() => update(config, true)}>
                按当前数据重新核算
              </button>
            </section>
          )}
          {loadingError ? (
            <section className="army-card ds-panel" role="alert">
              <h2>研究与训练资料加载失败</h2>
              <p>方案输入已保留，尚未生成报价。</p>
              <button className="btn" type="button" onClick={() => window.location.reload()}>
                重试加载
              </button>
            </section>
          ) : !context ? (
            <p role="status">正在加载研究与训练资料，方案输入已保留。</p>
          ) : null}
          {editing ? (
            <section className="army-editor">
              <div className="army-section-heading ds-row-wrap-between">
                <h2 ref={editorTitle} tabIndex={-1}>
                  编辑研究
                </h2>
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    restoreEditFocusRef.current = true;
                    setEditing(false);
                  }}
                >
                  完成编辑
                </button>
              </div>
              <p>选择即时应用。取消手动标记只撤销手动意图，仍被需要的前置会继续保留。</p>
              <div className="army-editor-columns ds-grid-2">
                {renderResearch('done', doneSearch, setDoneSearch)}
                {renderResearch('targets', targetSearch, setTargetSearch)}
              </div>
            </section>
          ) : (
            <div className="army-workspace">
              <div className="army-inputs">
                <section className="army-card ds-panel">
                  <div className="army-section-heading ds-row-wrap-between">
                    <h2>新增训练兵种</h2>
                    <span className="nw num">{config.rows.length} / 12 行</span>
                  </div>
                  <p className="note">数量是从现在起额外训练的单位数，不是建筑数或现有兵力。</p>
                  {config.rows.map((row, index) => {
                    const unit = context?.core.unitById[row.unit];
                    const line = result?.training.lines[index];
                    const tc = unitTrainCount(unit),
                      isPair = tc > 1,
                      rowHasError = Boolean(line && line.status !== 'ok' && line.reason);
                    return (
                      <article className="army-unit-row" key={index}>
                        <div className="army-section-heading ds-row-wrap-between">
                          <button
                            id={`army-unit-${index}`}
                            className="army-unit-button"
                            type="button"
                            aria-expanded={picker === index}
                            onClick={() => {
                              setPicker(index);
                            }}
                          >
                            <UnitAvatar
                              pic={unit?.pic ?? null}
                              zh={unit?.zh ?? (row.unit ? `未知单位 ${row.unit}` : '选择兵种')}
                              unknown={!unit}
                              invalid={!unit && Boolean(row.unit)}
                            />
                            <span className="army-unit-btn-body">
                              <span className="army-unit-btn-main">
                                <span className="army-unit-btn-zh">{unit?.zh ?? (row.unit ? `未知单位 ${row.unit}` : '选择兵种')}</span>
                                {context && unit && <UnitTierBadge tier={unitTierOf(unit.id, context.core.fam)} />}
                              </span>
                              <span className="army-unit-btn-sub">
                                <span className="num nw">第 {index + 1} 行</span> · 点击更换形态
                              </span>
                            </span>
                            <Icon name="chevron-down" />
                          </button>
                          <button
                            className="btn"
                            type="button"
                            aria-label={`删除兵种 ${index + 1}`}
                            onClick={() => {
                              setPicker(null);
                              update({ ...config, rows: config.rows.filter((_, i) => i !== index) });
                              requestAnimationFrame(() => (document.getElementById(`army-unit-${Math.max(0, index - 1)}`) ?? addRef.current)?.focus());
                            }}
                          >
                            <Icon name="x" />
                          </button>
                        </div>
                        <div className="army-fields ds-grid-2">
                          <label>
                            新增训练数量
                            <input
                              aria-label={`兵种 ${index + 1} 数量`}
                              id={`army-qty-${index}`}
                              aria-describedby={rowHasError ? `army-row-error-${index}` : undefined}
                              className="num"
                              inputMode="numeric"
                              value={row.qty}
                              aria-invalid={(row.qty !== '' && (!/^\d+$/.test(row.qty) || +row.qty < 1 || +row.qty > 1000)) || undefined}
                              onChange={(e) => rowEdit(index, { qty: e.target.value })}
                            />
                          </label>
                          <div>
                            <span className="note">{isPair ? '目标状态每对单价' : '目标状态单价'}</span>
                            {line?.cost ? <CostView c={line.cost} /> : <span>待核算</span>}
                          </div>
                        </div>
                        {rowHasError && line?.reason && (
                          <p className={line.status === 'badqty' && !row.qty ? 'note' : 'army-warning'} id={`army-row-error-${index}`}>
                            {line.status === 'badqty' && !row.qty ? (
                              '待填写训练数量，暂不计入本行训练费。'
                            ) : (
                              <>
                                <Icon name="triangle-alert" />
                                {line.reason.replace(/研究费用不计。?/g, '')}
                              </>
                            )}
                          </p>
                        )}
                        {line?.subtotal && (
                          <div className="army-line-total ds-wrap">
                            <span>
                              {isPair && line.billedBatches !== null ? (
                                <>
                                  本行训练费（<span className="num nw">{line.billedBatches} 对</span>）
                                </>
                              ) : (
                                '本行训练费'
                              )}
                            </span>
                            <CostView c={line.subtotal} />
                          </div>
                        )}
                        {isPair &&
                          line?.status === 'ok' &&
                          line.qtyValue !== null &&
                          line.billedBatches !== null &&
                          line.deliveredQty !== null &&
                          line.qtyValue % tc !== 0 && (
                            <PairOddBillingHint qty={line.qtyValue} batches={line.billedBatches} delivered={line.deliveredQty} dataT="army-cost-pair-hint" />
                          )}
                        {line?.status === 'ok' && line.estimatedTechs.length > 0 && (
                          <p className="army-boundary army-estimate-note ds-surface ds-row" data-t="army-row-estimate-note" role="note">
                            <Icon name="triangle-alert" />
                            <span>已按可解码条目计入：{line.estimatedTechs.join('、')}；另含未解码资源或条件效果，本行单价与训练费仅为估算。</span>
                          </p>
                        )}
                      </article>
                    );
                  })}
                  {picker !== null && (
                    <ArmyUnitPicker
                      key={picker}
                      units={units}
                      civ={civByEn(config.civ) ? config.civ : undefined}
                      fam={context?.core.fam}
                      selectedUnitId={picker < config.rows.length ? config.rows[picker]?.unit : undefined}
                      editingRowIndex={picker < config.rows.length ? picker : undefined}
                      onClose={closePicker}
                      onSelect={(u) => {
                        const index = picker;
                        const tc = unitTrainCount(u);
                        const defaultQty = String(tc);
                        update({
                          ...config,
                          rows:
                            index === config.rows.length
                              ? [...config.rows, { unit: u.id, qty: defaultQty }]
                              : config.rows.map((r, i) =>
                                  i === index ? { ...r, unit: u.id, ...(tc > 1 && (r.qty === '' || r.qty === '1') ? { qty: defaultQty } : {}) } : r,
                                ),
                        });
                        setPicker(null);
                        requestAnimationFrame(() => document.getElementById(`army-qty-${index}`)?.focus());
                      }}
                    />
                  )}
                  {canShowArmyCostExample(config, context, decoded.dataChanged, picker, result) && (
                    <ProdExampleGuide prompt={ARMY_COST_EXAMPLE_PROMPT} testId="army-cost-example" onApply={() => update(ARMY_COST_EXAMPLE_CONFIG)}>
                      填入示例：法兰克 <span className="num nw">10 游侠</span>（含升级）
                    </ProdExampleGuide>
                  )}
                  <button
                    type="button"
                    className="btn"
                    ref={addRef}
                    disabled={config.rows.length >= 12 || !context}
                    onClick={() => {
                      const index = config.rows.length;
                      setPicker(index);
                    }}
                  >
                    <Icon name="plus" />
                    添加兵种
                  </button>
                  <p className="note">
                    每行 <span className="nw num">1–1000 名</span>，最多 <span className="nw num">12 行</span>。
                    {config.rows.length >= 12 && '已达行数上限，请删除一行后再添加。'}
                  </p>
                  <div className="army-supply-entry">
                    {supplyHref ? (
                      <Link className="community-tool-entry" to={supplyHref}>
                        用这些兵种规划持续生产
                      </Link>
                    ) : (
                      <button className="btn" type="button" disabled>
                        用这些兵种规划持续生产
                      </button>
                    )}
                    <p className="note">
                      {supplyHref ? '带入原兵种和研究记录。生产建筑与座数在下一页设置。' : '请先准备带兵种、有效文明与时代的当前版本账本。'}
                    </p>
                  </div>
                </section>
                <section className="army-card ds-panel">
                  <div className="army-section-heading ds-row-wrap-between">
                    <h2>研究状态</h2>
                    <button className="btn" type="button" ref={editRef} onClick={openEditor}>
                      <Icon name="filter" />
                      编辑研究
                    </button>
                  </div>
                  <div className="army-fields ds-grid-2">
                    <div>
                      <h3>已完成</h3>
                      <strong className="num">{config.done.length} 项</strong>
                      <p className="note">你已支付的历史费用，不再计入。</p>
                    </div>
                    <div>
                      <h3>本次目标</h3>
                      <strong className="num">{result?.ledger.filter((e) => e.status === 'planned').length ?? 0} 项</strong>
                      <p className="note">所选强化，加必要升级与前置。</p>
                    </div>
                  </div>
                  <div className="army-tags ds-wrap">
                    {result?.ledger.map((e) => (
                      <span key={e.key}>
                        {e.name} · {STATES[e.status]}
                      </span>
                    ))}
                  </div>
                  <p className="note">可选强化默认不勾选；形态必需由系统补入，并说明原因。</p>
                </section>
              </div>
              <ArmyResultsPanel
                config={config}
                result={result}
                onRemoveResearch={(key) => update({ ...config, done: config.done.filter((k) => k !== key), targets: config.targets.filter((k) => k !== key) })}
              />
            </div>
          )}
        </>
      )}
      <footer className="army-footer ds-wrap ds-muted-xs">
        <span>
          数据版本：DE Update <span className="num">{ARMY_COST_DATA}</span>
        </span>
        <span>输入是当前方案；分享链接不是旧版价格快照。</span>
      </footer>
    </section>
  );
}
