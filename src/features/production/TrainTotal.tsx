import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { civByEn } from '../../data';
import { PRODUCTION_LIMIT, productionUnits, type ProductionContext } from '../../domain/production';
import { defaultTrainQty, defaultTrainUnit, evaluateTrainTotal, TRAIN_TOTAL_QTY_MAX, type TrainTotalConfig } from '../../domain/trainTotal';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CostView } from '../../shared/ui/art';
import { CalcDock } from '../../shared/ui/CalcDock';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { PairHintLine, PairOddBillingHint } from '../../shared/ui/PairTrainingHint';
import { clampSaxonControlled } from '../../domain/frontlineRoute';
import { ProductionTransferBanner } from '../../shared/ui/ProductionTransferBanner';
import { SupplySaxonsControlled } from '../../shared/ui/supply';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { hashShareUrl, ToolFooter, ToolGrid } from '../../shared/ui/ToolShell';
import { UnitPicker } from '../../shared/ui/UnitPicker';
import { useShareLink } from '../../shared/ui/useShareLink';
import { readProductionTransfer, withoutProductionTransfer } from '../../shared/utils/productionTransferState';
import { ProdExampleGuide, TRAIN_TOTAL_EXAMPLE_CONFIG, TRAIN_TOTAL_EXAMPLE_PROMPT } from './ProdExampleGuide';
import { markProductionControlledEdit, readProductionDrafts, saveTrainTotalDraft, syncProductionControlledArrival, type ProductionDrafts } from './productionDrafts';
import { ProductionCrumbs, ProductionModeNav } from './ProductionModeNav';
import { buildProductionTargets } from './productionTargets';
import { getHeroTrainLimit, heroQtyOnSwitch, summarizeTrainTotalHeroState } from './productionHeroPolicy';
import { QtyStepper } from './QtyStepper';
import { decodeTrainTotal, encodeTrainTotal } from './trainTotalCodec';
import { pendingTrainQuantity, TRAIN_TOTAL_DESCRIPTION, TRAIN_TOTAL_FOOTER, TRAIN_TOTAL_TITLE, trainTotalSummary } from './trainTotalCopy';
import { TechCheck, TrainTotalResult } from './TrainTotalResult';
import './productionModes.css';

export function TrainTotalLinkError({ errors }: { errors: string[] }) {
  return (
    <section className="pane train-total-page" data-testid="train-total-error">
      <ToolPageHeader
        className="prod-head"
        title={TRAIN_TOTAL_TITLE}
        description={TRAIN_TOTAL_DESCRIPTION}
        top={<ProductionCrumbs crumb={TRAIN_TOTAL_TITLE} flat />}
        subnav={<ProductionModeNav />}
        dock={<CalcDock actions={[{ label: '复制方案链接', icon: 'copy', disabled: true, onClick: () => {} }]} />}
      />
      <section className="train-total-summary" aria-labelledby="train-total-result-title">
        <h2 id="train-total-result-title" tabIndex={-1}>无法打开这个方案链接</h2>
        <div role="alert">{errors.map((error) => <p key={error}>{error}</p>)}</div>
        <p className="note">可以回到训练总价的空方案重新开始。不会把无法识别的参数当成已计算的总价。</p>
        <p><a className="btn train-total-entry" href="#/production?mode=train-total">回到训练总价入口</a></p>
      </section>
    </section>
  );
}

export function TrainTotal({ context, migration }: { context: ProductionContext; migration?: ProductionDrafts['lastContextChange'] }) {
  const location = useLocation(),
    navigate = useNavigate(),
    navigationType = useNavigationType();
  const decoded = useMemo(() => decodeTrainTotal(location.search), [location.search]);
  const [observed, setObserved] = useState({ key: location.key, search: location.search });
  const [rawQtys, setRawQtys] = useState<{ search: string; drafts: Record<number, string> }>({ search: location.search, drafts: {} });
  if (observed.key !== location.key || observed.search !== location.search) {
    setObserved({ key: location.key, search: location.search });
    if (navigationType !== 'REPLACE' || rawQtys.search !== location.search) setRawQtys({ search: location.search, drafts: {} });
  }
  const activeDrafts = useMemo(() => (observed.key === location.key && rawQtys.search === location.search ? rawQtys.drafts : {}), [observed.key, location.key, rawQtys, location.search]);
  const config = useMemo(
    () =>
      Object.keys(activeDrafts).length === 0
        ? decoded.config
        : { ...decoded.config, rows: decoded.config.rows.map((r, i) => (Object.hasOwn(activeDrafts, i) ? { ...r, qty: activeDrafts[i]! } : r)) },
    [decoded.config, activeDrafts],
  );
  const result = useMemo(() => evaluateTrainTotal(context, config), [context, config]);
  const hasInvalidDraftRow = result.lines.some((line, index) => line.status === 'unavail' || (line.status === 'badqty' && Boolean(config.rows[index]?.qty)));
  useEffect(() => {
    if (!decoded.warnings.length && !result.blocked.length && !hasInvalidDraftRow) saveTrainTotalDraft(config);
  }, [config, decoded.warnings.length, result.blocked.length, hasInvalidDraftRow]);
  const targets = useMemo(
    () => buildProductionTargets({ ctx: context, current: 'total', search: location.search, trainTotalConfig: config, drafts: { ...readProductionDrafts(), lastContextChange: migration } }),
    [context, config, location.search, migration],
  );
  const summary = trainTotalSummary({ blocked: result.blocked.length > 0, rowCount: result.lines.length, validCount: result.validCount, incomplete: result.incomplete });
  const share = useShareLink({
    stateKey: JSON.stringify([location.search, activeDrafts]),
    successMessage: '链接已复制，包含当前全部设置。',
    failureMessage: '自动复制失败，请手动复制已选中的方案链接。',
  });
  const manualField = useRef<HTMLInputElement>(null);
  const [failedCopies, setFailedCopies] = useState(0);
  useLayoutEffect(() => {
    const input = manualField.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
    input.scrollIntoView({ block: 'center', behavior: 'instant' });
  }, [failedCopies]);
  const write = (next: TrainTotalConfig) => {
    const nextDrafts: Record<number, string> = {};
    const urlConfig: TrainTotalConfig = {
      ...next,
      rows: next.rows.map((r, i) => (r.qty.includes(',') ? ((nextDrafts[i] = r.qty), { ...r, qty: '' }) : r)),
    };
    const search = '?' + encodeTrainTotal(urlConfig);
    const clearNotice = search !== location.search && readProductionTransfer(location.state)?.source === 'mixed-duel';
    markProductionControlledEdit(search, 'train-total', config, next);
    setRawQtys({ search, drafts: nextDrafts });
    if (search !== location.search) navigate({ pathname: '/production', search }, { replace: true, state: clearNotice ? withoutProductionTransfer(location.state) : location.state });
    else syncProductionControlledArrival(search);
    share.reset();
  };
  const toggleTech = (id: number) => write({ ...config, techs: config.techs.includes(id) ? config.techs.filter((item) => item !== id) : [...config.techs, id] });
  const editRow = (index: number, fields: Partial<TrainTotalConfig['rows'][number]>) =>
    write({ ...config, rows: config.rows.map((row, i) => (i === index ? { ...row, ...fields } : row)) });

  const blocked = result.blocked.length > 0;
  const heroState = useMemo(() => summarizeTrainTotalHeroState(result.lines), [result.lines]);
  const copyTrainTotalLink = async () => {
    const outcome = await share.copy(() =>
      hashShareUrl('/production', encodeTrainTotal({ ...config, rows: config.rows.map((row) => (row.qty.includes(',') ? { ...row, qty: '' } : row)) })),
    );
    if (outcome === 'manual') setFailedCopies((n) => n + 1);
  };
  const civName = civByEn(config.civ)?.zh;
  const options = useMemo(
    () => (config.age == null || !civName ? [] : productionUnits(context, { civ: config.civ, age: config.age, techs: config.techs, walk: 0, farm: 0, rows: [] })),
    [context, config.civ, config.age, config.techs, civName],
  );
  const unitEntries = useMemo(() => options.map((u) => ({ u })), [options]);
  const unlocks = result.techs.filter((t) => t.panel === 'unlock');
  const costs = result.techs.filter((t) => t.panel === 'cost');
  const excluded = result.lines.filter((line) => line.status !== 'ok');

  return (
    <section className="pane train-total-page" data-testid="train-total-page">
      <ToolPageHeader
        className="prod-head"
        title={TRAIN_TOTAL_TITLE}
        description={TRAIN_TOTAL_DESCRIPTION}
        top={<ProductionCrumbs crumb={TRAIN_TOTAL_TITLE} flat />}
        subnav={<ProductionModeNav targets={targets} />}
        dock={
          <CalcDock
            note={share.status}
            resultId={config.rows.length > 0 || blocked ? 'train-total-result-title' : undefined}
            actions={[{ label: '复制方案链接', icon: 'copy', primary: true, disabled: blocked || heroState.hasHeroError, onClick: copyTrainTotalLink }]}
          />
        }
      />
      <ProductionTransferBanner />
      {share.manualLink && (
        <label className="train-total-manual">
          方案链接
          <input ref={manualField} readOnly value={share.manualLink} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
      <div className="train-total-setup ds-grid-2">
        <section className="train-total-settings ds-panel ds-grid-2" aria-labelledby="train-total-settings-title">
          <h2 id="train-total-settings-title">文明与时代</h2>
          <div className="train-total-field">
            <label htmlFor="train-total-civ">文明</label>
            <CivPicker id="train-total-civ" label="训练总价文明" value={config.civ} emptyText={!civName ? `无效文明：${config.civ}` : undefined} invalid={!civName} onChange={(civ) => write({ ...config, civ, ...(civ !== 'Saxons' ? { saxonTcCastles: undefined } : {}) })} />
          </div>
          <div className="train-total-field">
            <label htmlFor="train-total-age">时代</label>
            <AgePicker
              variant="popover"
              id="train-total-age"
              label="训练总价时代"
              value={config.age == null ? '' : String(config.age)}
              options={buildAgeOptions()}
              invalid={config.age == null}
              invalidText={`无效时代：${config.ageRaw || '空'}`}
              onChange={(v) => write({ ...config, age: Number(v), ageRaw: null })}
            />
          </div>
        </section>
        {unlocks.length > 0 && (
          <div className="train-total-unlocks">
            <h3>影响是否可训练</h3>
            {unlocks.map((tech) => <TechCheck key={tech.id} choice={tech} onToggle={() => toggleTech(tech.id)} />)}
          </div>
        )}
      </div>
      {config.civ === 'Saxons' && (
        <SupplySaxonsControlled
          idPrefix="train-total"
          value={clampSaxonControlled(config.saxonTcCastles)}
          noHitText={
            clampSaxonControlled(config.saxonTcCastles) > 0 &&
            result.lines.some((l) => l.status === 'ok') &&
            !result.lines.some((l) => l.notes.some((n) => n.includes('徒步士兵')))
              ? '当前没有享受折扣的徒步士兵。'
              : undefined
          }
          onChange={(nextStc) => write({ ...config, saxonTcCastles: nextStc > 0 ? nextStc : undefined })}
        />
      )}
      <ToolGrid className="train-total-workspace">
        <div className="train-total-conditions">
          <section className="train-total-rows" aria-labelledby="train-total-rows-title">
            <h2 id="train-total-rows-title">训练行</h2>
            <button
              type="button"
              className="btn train-total-add"
              disabled={config.rows.length >= PRODUCTION_LIMIT || blocked}
              onClick={() => {
                const unitId = defaultTrainUnit(context, config);
                write({ ...config, rows: [...config.rows, { unit: unitId, qty: defaultTrainQty(unitId ? context.core.unitById[unitId] : null) }] });
              }}
            >
              <Icon name="plus" />添加兵种
            </button>
            <p className="note">
              最多 12 条。填写的是训练数量，不是建筑数量。常规单位数量须为 <span className="num nw">1–1000</span> 的整数。单位列表随文明、时代和化学等解锁科技变化；当前不可用的行会保留，不会自动改成其它形态。没有可训练形态时，新行保持待选，不会自动填入某个单位。
            </p>
            {config.rows.length === 0 && !blocked && (
              <ProdExampleGuide prompt={TRAIN_TOTAL_EXAMPLE_PROMPT} testId="train-total-example" onApply={() => write(TRAIN_TOTAL_EXAMPLE_CONFIG)}>
                填入示例：法兰克 <span className="num nw">10 骑士</span> + <span className="num nw">10 长枪兵</span>
              </ProdExampleGuide>
            )}
            <div className="train-total-row-list">
              {result.lines.map((line, index) => {
                const row = config.rows[index];
                if (!row) return null;
                const waiting = pendingTrainQuantity(line),
                  tc = line.trainCount,
                  isPair = tc > 1,
                  heroLim = getHeroTrainLimit(line.unit);
                const unavailableText = row.unit > 0 && !options.some((u) => u.id === row.unit) ? `当前不可用：${line.unit?.zh ?? row.unit}` : undefined;
                const rowErrorId = line.status !== 'ok' ? `train-total-row-error-${index}` : undefined;
                const unitInvalid = line.status === 'unavail' || line.status === 'pending';
                return (
                  <article className={`train-total-row${waiting ? ' is-waiting' : line.status === 'ok' ? '' : ' is-bad'}`} key={index} data-testid="train-total-row">
                    <h3>
                      <span className="nw num">兵种 {index + 1}</span>
                      {line.status === 'pending' ? ' · 待选' : ''}
                      {waiting ? ' · 待填写数量' : ''}
                    </h3>
                    <div className="train-total-field">
                      <label htmlFor={`train-total-unit-${index}`}>单位形态</label>
                      <UnitPicker
                        id={`train-total-unit-${index}`}
                        label={`兵种 ${index + 1} 单位`}
                        value={line.unit ?? undefined}
                        rawValue={row.unit}
                        civ={civName ? config.civ : undefined}
                        allowUnavailable={false}
                        list={unitEntries}
                        invalid={unitInvalid}
                        describedBy={unitInvalid ? rowErrorId : undefined}
                        unavailableText={unavailableText}
                        onChange={(unit) => {
                          const nextQty = heroQtyOnSwitch(unit, row.qty);
                          editRow(index, nextQty !== undefined ? { unit: unit.id, qty: nextQty } : { unit: unit.id });
                        }}
                      />
                    </div>
                    <div className="train-total-field">
                      <label htmlFor={`train-total-qty-${index}`}>训练数量</label>
                      <QtyStepper
                        id={`train-total-qty-${index}`}
                        value={row.qty}
                        bounds={heroLim !== null ? { min: 1, max: heroLim } : isPair ? { min: tc, max: TRAIN_TOTAL_QTY_MAX, step: tc } : { min: 1, max: TRAIN_TOTAL_QTY_MAX }}
                        inputLabel={`兵种 ${index + 1} 训练数量`}
                        decrementLabel={`兵种 ${index + 1} 数量减 ${tc}`}
                        incrementLabel={`兵种 ${index + 1} 数量加 ${tc}`}
                        placeholder={heroLim !== null ? `1–${heroLim}` : isPair ? `${tc}–${TRAIN_TOTAL_QTY_MAX}` : '1–1000'}
                        invalid={waiting ? undefined : line.status === 'badqty'}
                        describedBy={waiting || line.status === 'badqty' ? rowErrorId : undefined}
                        onChange={(qty) => editRow(index, { qty })}
                      />
                    </div>
                    {isPair &&
                      (line.status === 'ok' && line.qtyValue !== null && line.billedBatches !== null && line.deliveredQty !== null && line.qtyValue % tc !== 0 ? (
                        <PairOddBillingHint qty={line.qtyValue} batches={line.billedBatches} delivered={line.deliveredQty} dataT="train-total-pair-hint" />
                      ) : (
                        <PairHintLine dataT="train-total-pair-hint">每点一次 <span className="num nw">± {tc} 只</span>，最少 <span className="num nw">{tc} 只</span>。</PairHintLine>
                      ))}
                    {line.unlockSelectable && line.needUnlockId != null && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => write({ ...config, techs: config.techs.includes(line.needUnlockId!) ? config.techs : [...config.techs, line.needUnlockId!] })}
                      >
                        勾选{line.unlockName}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn train-total-delete"
                      aria-label={`删除兵种 ${index + 1}`}
                      onClick={() => {
                        const nextRows = config.rows.filter((_, i) => i !== index);
                        write({ ...config, rows: nextRows });
                        requestAnimationFrame(() => {
                          const target = nextRows.length > 0 ? document.getElementById(`train-total-unit-${Math.min(index, nextRows.length - 1)}`) : document.querySelector<HTMLElement>('.train-total-add');
                          target?.focus({ preventScroll: true });
                        });
                      }}
                    >
                      <Icon name="x" />删除
                    </button>
                    {line.status !== 'ok' && (
                      <p className="train-total-flag" id={rowErrorId}>
                        <Icon name={waiting ? 'info' : 'triangle-alert'} />
                        {waiting ? (
                          heroLim === 1 ? (
                            <span>请填写训练数量（同场限 <span className="num nw">1 名</span>）。填写后计入合计。</span>
                          ) : heroLim !== null ? (
                            <span>请填写训练数量（<span className="num nw">1–{heroLim}</span> 的整数）。填写后计入合计。</span>
                          ) : (
                            <span>请填写训练数量（<span className="num nw">1–1000</span> 的整数）。填写后计入合计。</span>
                          )
                        ) : line.reason}
                      </p>
                    )}
                    {line.status === 'ok' && line.cost && line.subtotal && (
                      <div className="train-total-mini">
                        <span>{isPair ? '每对单价' : '有效单价'} <CostView c={line.cost} /></span>
                        <span>{isPair && line.billedBatches !== null ? <>小计（<span className="num nw">{line.billedBatches} 对</span>）</> : '小计'} <CostView c={line.subtotal} /></span>
                        {heroLim !== null && <span className="prod-hero-limit-tag">同场限 <span className="num nw">{heroLim} 名</span></span>}
                        {line.notes.map((note) => <span key={note}>{note}</span>)}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </div>
        <div className="train-total-results">
          <TrainTotalResult context={context} config={config} decodedWarnings={decoded.warnings} result={result} summary={summary} excluded={excluded} write={write} />
          <section className="train-total-techs" aria-labelledby="train-total-techs-title">
            <h2 id="train-total-techs-title">影响训练单价与人口的科技</h2>
            <p className="note">
              科技全方案共享。是否改价按每个单位单独判断；已选不等于每一行都计入，也不等于效果已全部完整计入。人口科技只改变人口占用，不改变训练单价。切文明或时代后，失效的已选科技会保留并标明原因，停止计入，需手动移除。
            </p>
            {costs.length === 0 && <p className="note">当前文明和时代没有可选手动费用科技。</p>}
            {costs.map((tech) => <TechCheck key={tech.id} choice={tech} onToggle={() => toggleTech(tech.id)} />)}
            {result.invalidTechIds.length > 0 && (
              <button type="button" className="btn" onClick={() => write({ ...config, techs: config.techs.filter((id) => !result.invalidTechIds.includes(id)) })}>移除不可用科技</button>
            )}
          </section>
        </div>
      </ToolGrid>
      <ToolFooter
        related={{
          label: '相关工具',
          layout: 'compact-3',
          links: [
            { to: '/market', label: '市场买卖预算', suffix: '（默认条件）' },
            { to: '/dashboards/gold-and-cost', label: '造价与金流', suffix: '（圣物与金源）' },
            ...(civName
              ? [{ to: `/civ/${config.civ}`, label: `${civName}详情` }]
              : [{ label: '当前文明无效，不能打开文明详情。', spanFull: true }]),
          ],
        }}
      >
        {TRAIN_TOTAL_FOOTER.map((text) => {
          const cut = text.indexOf('。') + 1;
          return <p key={text.slice(0, cut)}><strong>{text.slice(0, cut)}</strong>{text.slice(cut)}</p>;
        })}
      </ToolFooter>
    </section>
  );
}
