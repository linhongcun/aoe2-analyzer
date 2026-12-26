import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCore, useTrees } from '../../../data/hooks';
import {
  explainGeneralGarrison,
  getFreeGarrisonTechs,
  getGarrisonBuildingAge,
  getGarrisonCandidates,
  getGarrisonTechs,
  partitionGarrisonTechs,
  readGeneralGarrison,
  retainLegalGarrisonConfig,
  toggleGeneralGarrisonTech,
  writeGeneralGarrison,
  GENERAL_GARRISON_LIMIT,
  type GarrisonEntry,
  type GeneralGarrisonConfig,
  type GeneralGarrisonContext,
} from '../../../domain/garrisonGeneral';
import { unitTierOf } from '../../../domain/family';
import { FEMALE_VILLAGER_ID, VILLAGER_UNIT_ID } from '../../../domain/gameIds';
import { AGE_ZH } from '../../../domain/ratings';
import { sharePageUrl } from '../../../domain/shareUrl';
import type { Building } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { AgePicker, buildAgeOptions, type AgeNum } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { MetricDl } from '../../../shared/ui/DataDisplay';
import { UnitOptionPicker, type UnitOptionFallback, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { Loading } from '../../../shared/ui/widgets';
import { GarrisonContributionBar, GarrisonFirepower, GarrisonFiringStatus, GarrisonNumber } from './GarrisonFirepower';
import { GarrisonTechStatus } from './GarrisonTechStatus';
import './garrison.css';

const ENTRY_LABEL: Record<GarrisonEntry, string> = { enter: '从外部进入', created: '生产后留驻', deposit: '存放圣物' };
const GarrisonNote = ({ text }: { text: string }) => (
  <>{text.split(/(\+?\d+(?:\.\d+)?(?:\s*支箭)?)/g).map((part, i) => (/^\+?\d/.test(part) ? <span className="garrison-number" key={i}>{part}</span> : part))}</>
);

export default function GeneralGarrisonPreview({
  b,
  onInspectUnitHealing,
}: {
  b: Building;
  onInspectUnitHealing?: (unitId: number, entry: GarrisonEntry) => void;
}) {
  const core = useCore(),
    trees = useTrees();
  return !core || !trees ? <Loading /> : <ReadyGarrison key={b.id} b={b} ctx={{ core, trees }} onInspectUnitHealing={onInspectUnitHealing} />;
}

function ReadyGarrison({
  b,
  ctx,
  onInspectUnitHealing,
}: {
  b: Building;
  ctx: GeneralGarrisonContext;
  onInspectUnitHealing?: (unitId: number, entry: GarrisonEntry) => void;
}) {
  const [params, setParams] = useSearchParams();
  const [pruneNotice, setPruneNotice] = useState(false);
  const { config, errors: parseErrors } = readGeneralGarrison(params, b);
  const minAge = getGarrisonBuildingAge(b, config.civ, ctx.trees);
  const result = explainGeneralGarrison(ctx, b, config);
  const errors = [...new Set([...parseErrors, ...result.errors])];
  const available = getGarrisonTechs(ctx, b, config);
  const free = new Set(getFreeGarrisonTechs(ctx, b, config));
  const selected = new Set([...config.techs, ...free]);
  const { manual: availableManual, automatic } = partitionGarrisonTechs(available, free);
  const candidates = getGarrisonCandidates(ctx, b, config);
  const compatible = candidates.filter((u) => u.canEnter || u.canCreate || u.canDeposit);
  const { copy: copyLink, status, manualLink, statusProps } = useShareLink({
    stateKey: `${b.id}:${params.toString()}`,
    successMessage: '驻军方案链接已复制。',
    failureMessage: '无法自动复制，请手动复制链接',
  });

  const keepWorkspace = (next: URLSearchParams) => {
    for (const key of ['techs', 'cmp', 'profile']) {
      const val = params.get(key);
      if (val) next.set(key, val);
    }
    return next;
  };
  const baseUri = typeof document === 'undefined' ? 'https://example.invalid/' : document.baseURI;
  const shareUrl = sharePageUrl(`/building/${b.id}`, keepWorkspace(writeGeneralGarrison(config)).toString(), baseUri);
  const update = (next: GeneralGarrisonConfig) => {
    if (!parseErrors.length) setParams(keepWorkspace(writeGeneralGarrison(next)), { replace: true });
  };
  const updateTechs = (ids: number[]) => {
    const next = { ...config, techs: ids.filter((id) => !free.has(id)) };
    const nextFree = new Set(getFreeGarrisonTechs(ctx, b, next));
    setPruneNotice(false);
    update({ ...next, techs: next.techs.filter((id) => !nextFree.has(id)) });
  };
  const reset = () => {
    setPruneNotice(false);
    const paramCiv = params.get('civ');
    const validParamCiv = paramCiv && b.civs.includes(paramCiv) ? paramCiv : null;
    if (!validParamCiv) {
      const next = new URLSearchParams(params);
      for (const key of ['gv', 'gtechs', 'army', 'garrison']) next.delete(key);
      setParams(next, { replace: true });
      return;
    }
    const resetMinAge = getGarrisonBuildingAge(b, validParamCiv, ctx.trees);
    setParams(
      keepWorkspace(
        writeGeneralGarrison({
          civ: validParamCiv,
          age: Math.max(resetMinAge, b.age, 3),
          techs: [],
          rows: [109, 79, 234, 235].includes(b.id) ? [{ unitId: 83, count: '0', entry: 'enter' }] : [],
        }),
      ),
      { replace: true },
    );
  };

  const entries = (id: number): GarrisonEntry[] => {
    const u = candidates.find((item) => item.id === id);
    return [...(u?.canEnter ? ['enter' as const] : []), ...(u?.canCreate ? ['created' as const] : []), ...(u?.canDeposit ? ['deposit' as const] : [])];
  };
  const rowEntries = (id: number, index: number) =>
    entries(id).filter((entry) => !config.rows.some((r, n) => n !== index && r.unitId === id && r.entry === entry));
  const unused = compatible
    .flatMap((u) => entries(u.id).map((entry) => ({ unitId: u.id, count: '1', entry })))
    .find((row) => !config.rows.some((r) => r.unitId === row.unitId && r.entry === row.entry));
  const singleVillager = config.rows.length === 1 && [83, 293].includes(config.rows[0]!.unitId);
  const firing = result.mode === 'arrows' || result.mode === 'cannon';
  const projectile = result.mode === 'cannon' ? '炮弹' : '箭矢';
  const shortProjectile = result.mode === 'cannon' ? '发' : '箭';
  const relicProductionHref = `/production?civ=${encodeURIComponent(config.civ)}&age=${config.age}&sup=1&relics=2`;
  const unitRecOf = (id: number) => ctx.core.unitById[id] ?? (id === FEMALE_VILLAGER_ID ? ctx.core.unitById[VILLAGER_UNIT_ID] : undefined);

  return (
    <section className="garrison-preview" data-testid="garrison-preview" aria-labelledby="garrison-title">
      <div className="garrison-heading ds-wrap">
        <div>
          <h2 id="garrison-title">驻军配置与弹丸预览</h2>
          <p className="note">按文明、时代和科技配置混合驻军，区分外部进入、生产后留驻与圣物存放。驻军人数不改变面板攻击。</p>
        </div>
        <button type="button" disabled={errors.length > 0} onClick={() => !errors.length && void copyLink(shareUrl)}>复制驻军方案</button>
      </div>
      {compatible.some((u) => u.canDeposit) && (
        <p><Link className="community-tool-entry" to={relicProductionHref}>去持续生产看圣物抵扣</Link></p>
      )}

      <fieldset className="garrison-controls garrison-general-controls" aria-label="驻军配置" disabled={parseErrors.length > 0}>
        <div>
          <label htmlFor="garrison-civ">文明</label>
          <CivPicker
            id="garrison-civ"
            label="驻军文明"
            value={config.civ}
            allowed={b.civs}
            scope={{ kind: 'building', name: b.zh }}
            onChange={(nextCiv) => {
              const retained = retainLegalGarrisonConfig(ctx, b, config, nextCiv, config.age);
              setPruneNotice(retained.removedAny);
              update(retained.config);
            }}
          />
        </div>
        <div>
          <label htmlFor="garrison-age">时代</label>
          <AgePicker
            variant="popover"
            id="garrison-age"
            label="驻军时代"
            value={String(config.age)}
            options={buildAgeOptions(([1, 2, 3, 4] as readonly AgeNum[]).filter((age) => age >= minAge))}
            disabled={parseErrors.length > 0}
            invalid={!Number.isSafeInteger(config.age) || config.age < minAge || config.age > 4}
            invalidText="无效时代"
            onChange={(v) => {
              const retained = retainLegalGarrisonConfig(ctx, b, config, config.civ, Number(v));
              setPruneNotice(retained.removedAny);
              update(retained.config);
            }}
          />
        </div>
      </fieldset>
      <p className="note">切换文明或时代时保留可用的配置，移除不再适用的项目。仅模拟所选文明自己的单位与科技。</p>
      {pruneNotice && <p className="note" role="status" aria-live="polite" data-t="garrison-pruned-notice">已移除不适用的驻军配置。</p>}

      <fieldset className="garrison-army" disabled={parseErrors.length > 0}>
        <legend>混合驻军清单</legend>
        {config.rows.length === 0 && <p className="note">清单为空。添加单位后可查看容量占用及驻军贡献。</p>}
        {config.rows.map((row, i) => {
          const choices = rowEntries(row.unitId, i);
          const known = candidates.find((u) => u.id === row.unitId);
          const contribution = result.rows[i];
          const isRowCompatible = compatible.some((u) => u.id === row.unitId);
          const rowOptions: UnitOptionItem[] = compatible
            .filter((u) => u.id === row.unitId || rowEntries(u.id, i).length > 0)
            .map((u) => {
              const rec = unitRecOf(u.id);
              return { value: String(u.id), unitId: rec?.id, zh: u.zh, en: u.en, pic: rec?.pic ?? null, tier: unitTierOf(u.id, ctx.core.fam), triggerMeta: u.category, optionMeta: u.en ? `${u.en} · ${u.category}` : u.category, py: rec?.py, pyi: rec?.pyi, keywords: [u.category] };
            });
          let rowFallback: UnitOptionFallback | undefined;
          if (!isRowCompatible) {
            const rec = unitRecOf(row.unitId);
            const knownZh = row.unitId === FEMALE_VILLAGER_ID ? '女村民' : (rec?.zh ?? ctx.core.buildingById[row.unitId]?.zh);
            rowFallback = { zh: knownZh ?? `单位 ${row.unitId}`, pic: rec?.pic ?? null, tier: unitTierOf(row.unitId, ctx.core.fam), unknown: !knownZh };
          }
          const change = (patch: Partial<typeof row>) => {
            setPruneNotice(false);
            update({ ...config, rows: config.rows.map((r, n) => (n === i ? { ...r, ...patch } : r)) });
          };
          return (
            <div className="garrison-army-row ds-grid-2" key={i}>
              <div className="garrison-unit-field">
                <label htmlFor={`garrison-unit-${i}`}>驻军单位</label>
                <UnitOptionPicker
                  id={`garrison-unit-${i}`}
                  label={`驻军单位 ${i + 1}`}
                  value={String(row.unitId)}
                  options={rowOptions}
                  fallback={rowFallback}
                  invalid={!isRowCompatible}
                  disabled={parseErrors.length > 0}
                  searchable
                  searchPlaceholder="搜索驻军单位（中文、英文或拼音）"
                  emptyText="当前建筑与时代下没有可用驻军单位"
                  onChange={(nextVal) => {
                    const unitId = Number(nextVal);
                    change({ unitId, entry: rowEntries(unitId, i)[0] ?? 'enter' });
                  }}
                />
              </div>
              <label>
                驻扎方式
                <select aria-label={`驻扎方式 ${i + 1}`} value={row.entry} onChange={(e) => change({ entry: e.target.value as GarrisonEntry })}>
                  {!choices.includes(row.entry) && <option value={row.entry}>{ENTRY_LABEL[row.entry]}（不适用）</option>}
                  {choices.map((entry) => <option key={entry} value={entry}>{ENTRY_LABEL[entry]}</option>)}
                </select>
              </label>
              <label>
                {singleVillager ? '驻军人数' : '数量'}
                <input type="number" min="0" step="1" aria-label={singleVillager ? '驻军人数' : `驻军数量 ${i + 1}`} value={row.count} onChange={(e) => change({ count: e.target.value })} />
              </label>
              <button type="button" aria-label={`移除驻军单位 ${i + 1}`} onClick={() => update({ ...config, rows: config.rows.filter((_, n) => n !== i) })}>移除</button>
              {onInspectUnitHealing && isRowCompatible && row.entry !== 'deposit' && (
                <button
                  type="button"
                  className="garrison-row-heal-btn"
                  data-testid={`garrison-inspect-heal-${i}`}
                  onClick={() => onInspectUnitHealing(row.unitId, row.entry)}
                >
                  测此单位回血
                </button>
              )}
              {row.entry === 'deposit' && (
                <p className="note garrison-row-note">
                  圣物只能存放，没有生命值，无法测算回血。
                  <Link className="ulink" to={relicProductionHref}>去持续生产看圣物抵扣</Link>
                </p>
              )}
              {firing && contribution && <GarrisonContributionBar row={contribution} />}
              <p className="note garrison-row-note"><GarrisonNote text={`${known?.reason ?? ''} ${firing ? (contribution?.reason ?? '') : ''}`} /></p>
            </div>
          );
        })}
        <button type="button" disabled={!unused || config.rows.length >= GENERAL_GARRISON_LIMIT} onClick={() => unused && update({ ...config, rows: [...config.rows, unused] })}>添加驻军单位</button>
        {compatible.length === 0 && <p className="note">当前文明和时代没有可用驻军入口；其他文明的特殊加成不会自动套用。</p>}
      </fieldset>

      <fieldset className="garrison-techs" disabled={parseErrors.length > 0}>
        <legend>影响驻军的已研究科技</legend>
        <p className="note">只选择已完成的科技；前置联动，免费科技自动生效。建筑形态视为已解锁，单位按所选时代筛选。</p>
        <GarrisonTechStatus age={AGE_ZH[config.age] ?? '无效时代'} available={availableManual} free={automatic} selected={selected} onSelect={updateTechs} />
        {available.length > 0 && (
          <div className="garrison-tech-grid">
            {available.map((t) => (
              <label key={t.id}>
                <input type="checkbox" checked={selected.has(t.id)} disabled={free.has(t.id)} onChange={() => updateTechs(toggleGeneralGarrisonTech(ctx, b, config, t.id))} />
                <span>{t.zh}{free.has(t.id) ? '（免费）' : ''}</span>
              </label>
            ))}
          </div>
        )}
        {config.techs.filter((id) => !available.some((t) => t.id === id)).map((id) => (
          <button type="button" className="garrison-invalid" key={id} onClick={() => update({ ...config, techs: config.techs.filter((tid) => tid !== id) })}>
            移除 {ctx.core.techById[id]?.zh ?? `科技 ${id}`}
          </button>
        ))}
      </fieldset>

      {errors.length > 0 ? (
        <div role="alert" className="garrison-error">
          <h3>暂不能计算</h3>
          {parseErrors.length > 0 && <p>链接格式无效，常规编辑和复制已停用。请重置驻军方案后重新配置。</p>}
          <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
          <button type="button" onClick={reset}>重置驻军方案</button>
        </div>
      ) : (
        <div data-testid="garrison-result">
          <dl className="garrison-numbers garrison-capacity ds-grid-2-sm">
            {([['实际驻扎容量', 'garrison-capacity', result.capacity], ['已占用容量', 'garrison-used', result.usedSlots], ['剩余容量', 'garrison-remaining', result.remainingSlots]] as const).map(([lbl, tid, val]) => (
              <div key={tid}><dt>{lbl}</dt><dd data-testid={tid} className="num nw">{val}</dd></div>
            ))}
          </dl>
          {firing ? (
            <>
              <dl className="garrison-numbers ds-grid-2-sm">
                {([
                  [`基础${projectile}（无驻军）`, 'garrison-base', result.baseProjectiles, undefined],
                  [`驻军增加的${projectile}`, 'garrison-extra', result.extraProjectiles ?? '待核实', undefined],
                  [`本轮总${projectile}数`, 'garrison-total', result.totalProjectiles ?? '待核实', 'garrison-total'],
                ] as const).map(([lbl, tid, val, cls]) => (
                  <div key={tid} className={cls}><dt>{lbl}</dt><dd data-testid={tid} className="num nw">{val}</dd></div>
                ))}
              </dl>
              <GarrisonFiringStatus result={result} projectile={projectile} shortProjectile={shortProjectile} singleVillager={singleVillager} />
              <GarrisonFirepower result={result} building={b} projectile={projectile} shortProjectile={shortProjectile} />
              <MetricDl
                className="garrison-facts ds-grid-2"
                items={[
                  { label: '实际驻扎容量', value: <GarrisonNumber>{`${result.capacity} ${singleVillager ? '人' : '格'}`}</GarrisonNumber> },
                  { label: `${projectile}上限`, value: <GarrisonNumber>{`${result.maxProjectiles} ${shortProjectile}`}</GarrisonNumber> },
                  result.singleUnitId !== null && { label: `该单位满容量总${projectile}数`, value: <GarrisonNumber>{`${result.maxAtCapacity ?? '待核实'} ${shortProjectile}`}</GarrisonNumber> },
                  result.singleUnitId !== null && {
                    label: `达到${projectile}上限`,
                    value: result.singleUnitSaturationAt === null ? '容量内无法达到' : <GarrisonNumber>{`${result.singleUnitSaturationAt} ${singleVillager ? '人' : '个'}`}</GarrisonNumber>,
                  },
                ]}
              />
              {result.thresholds.length > 0 && (
                <details className="garrison-thresholds ds-disclosure">
                  <summary>
                    <span>{singleVillager ? '查看人数阈值表' : '查看单一单位数量阈值表'}</span>
                    <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
                  </summary>
                  <table>
                    <thead><tr><th>总驻军{singleVillager ? '人数' : '数量'}</th><th>总{projectile}数</th></tr></thead>
                    <tbody>
                      {result.thresholds.map((x) => (
                        <tr key={x.count}>
                          <td><GarrisonNumber>{`${x.count} ${singleVillager ? '人' : '个'}`}</GarrisonNumber></td>
                          <td><GarrisonNumber>{`${x.totalProjectiles} ${shortProjectile}`}</GarrisonNumber></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
              {!singleVillager && result.rows.length > 1 && (
                <ul className="garrison-next">
                  {result.rows.map((row) => {
                    const next = result.nextByUnit[row.unitId];
                    return (
                      <li key={`${row.unitId}-${row.entry}`}>
                        {row.zh}（{ENTRY_LABEL[row.entry]}）：
                        {next ? <>再加 <GarrisonNumber>{next.additionalUnits} 个</GarrisonNumber>，总弹丸变为 <GarrisonNumber>{next.totalProjectiles}</GarrisonNumber>。</> : row.powerEach === null ? '贡献尚待核实。' : '当前剩余容量内无法增加弹丸。'}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : (
            <p className="garrison-status" role="status">
              {result.mode === 'economic' ? '此建筑用于特殊存放或经济用途，本页仅计算存放容量，不计算食物或黄金收益。' : '此建筑仅提供驻扎收容，不会因驻军发射箭矢或炮弹。'}
            </p>
          )}
        </div>
      )}

      {result.warnings.length > 0 && (
        <aside className="garrison-warnings" aria-label="计算提示">
          <h3>计算提示</h3>
          <ul>{[...new Set(result.warnings)].map((w) => <li key={w}>{w}</li>)}</ul>
        </aside>
      )}
      {status && !manualLink && <p {...statusProps}>{status}</p>}
      {manualLink && (
        <label className="garrison-manual">
          <span {...statusProps}>{status}</span>
          <input aria-label="驻军方案链接" readOnly value={manualLink} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <div className="garrison-notes ds-muted-sm">
        <h3>计算口径与限制</h3>
        <p>使用固定 DE {__DATA_SOURCES__.patch.build} 数据和公开驻军公式，尚未完成该版本客户端逐项对账。弹丸数为健康建筑有合法目标时的理论预览，不代表齐射伤害或胜负。</p>
        <p>只显示当前文明、时代可用的普通单位及明确的特殊存放对象。生产后留驻不代表可以从外部重新进入；国王属于弑君模式。盟友、转换单位、战役英雄和经济收益不在此页模拟。</p>
        <p>多弹丸单位使用公开公式估算；蓄力额外弹丸按未蓄力状态处理。不能确认的贡献显示“待核实”，不会当作零。</p>
        <a href="https://ugc.aoe2.rocks/general/attributes/attributes/#130-garrison-firepower" target="_blank" rel="noreferrer">查看驻军火力属性说明</a>
      </div>
    </section>
  );
}
