/** 单座防御建筑折叠摘要栏与四段展开编辑区（建筑选型 / 摆位 / 科技摘要 / 驻军配置）。 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Core } from '../../../data';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedBuildingGarrisonInput, MixedBuildingInput, MixedBuildingPlacement, MixedSideInput } from '../../../domain/mixedDuelParams';
import type { Building, Trees } from '../../../domain/types';
import { BuildingThumb } from '../../../shared/ui/art';
import { BuildingOptionPicker } from '../../../shared/ui/BuildingOptionPicker';
import { Icon } from '../../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import {
  BOMBARD_TOWER_ID, BUILDING_PLACEMENT_META, FORTIFIED_CHURCH_ID,
  MAX_GARRISON_ROWS_PER_BUILDING, RELIC_GARRISON_ID, type MixedResolvedBuildingSlot,
} from '../logic/mixedBuildings';
import { getMixedHeroTrainLimit, isHeroExhaustedElsewhere, remainingMixedHeroQuota } from '../logic/mixedHeroPolicy';
import '../duel-env-stagger.css';

const PLACEMENT_ORDER: readonly MixedBuildingPlacement[] = ['front', 'middle', 'rear'];
const TOWER_IDS = new Set([79, 234, 235]);

interface MixedBuildingSlotCardProps {
  readonly side: 'a' | 'b'; readonly index: number; readonly civ: string; readonly core: Core; readonly trees: Trees;
  readonly sideInput: MixedSideInput;
  readonly selectedTechIds: readonly string[]; readonly availableBuildings: readonly Building[]; readonly slotView: MixedResolvedBuildingSlot;
  readonly expanded: boolean; readonly onToggleExpand: () => void;
  readonly onChange: (next: MixedBuildingInput, announcement?: string) => void;
  readonly onDelete: () => void; readonly onJumpTech: (buildingIndex: number, hasMurderHoles: boolean) => void;
  readonly onDraftInvalidChange?: (slotIndex: number, invalid: boolean) => void;
}

function buildFeaturePills(slotView: MixedResolvedBuildingSlot, civ: string, techSet: ReadonlySet<number>) {
  const p = slotView.preview;
  const b = slotView.building;
  if (!b || !p) return [];
  const pills: { label: string; tone: 'good' | 'warn' | 'neutral' }[] = [
    p.murderHolesActive
      ? { label: '已点近射孔 · 无近身死角', tone: 'good' }
      : p.minRange > 0 && p.range > 0
        ? { label: `最小射程 ${formatHp(p.minRange)} 格（未点近射孔，贴脸停火）`, tone: 'warn' }
        : { label: '无最小射程死角', tone: 'neutral' },
  ];
  const entries: readonly [boolean, string, 'good' | 'neutral'][] = [
    [p.ballisticsActive, '弹道学', 'good'],
    [p.arquebusActive, '火绳枪追踪提速', 'good'],
    [p.svanTowersActive, '斯万箭塔穿透', 'good'],
    [p.greekFireActive, '希腊之火溅射（免友伤）', 'good'],
    [p.poisonActive, '箭毒持续伤害', 'good'],
    [techSet.has(11) && b.id === 82, '开垛口 +3 射程 · 步兵加箭', 'good'],
    [techSet.has(484) && TOWER_IDS.has(b.id), '射箭孔 +2 箭', 'good'],
    [techSet.has(608) && TOWER_IDS.has(b.id), '射箭槽增伤', 'good'],
    [techSet.has(576) && b.id === 109, '蛮王空城自动射箭', 'good'],
    [techSet.has(7) && b.id === 82, '城塞 -25% 附加伤', 'good'],
    [civ === 'Teutons' && (TOWER_IDS.has(b.id) || b.id === 109), '条顿容量加成', 'neutral'],
    [p.baseProjectiles === 0 && p.range > 0, '靠驻军/圣物开火', 'neutral'],
  ];
  for (const [ok, label, tone] of entries) if (ok) pills.push({ label, tone });
  return pills;
}

export function MixedBuildingSlotCard({
  side, index, civ, core, trees, sideInput, selectedTechIds, availableBuildings, slotView, expanded, onToggleExpand, onChange, onDelete, onJumpTech, onDraftInvalidChange,
}: MixedBuildingSlotCardProps) {
  const sideLabel = `${side.toUpperCase()} 方`;
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, { value: string; committed: string }>>({});
  const updateDrafts = (next: Record<string, { value: string; committed: string }>) => {
    setQtyDrafts(next);
    onDraftInvalidChange?.(index, Object.keys(next).length > 0);
  };
  const onDraftInvalidRef = useRef(onDraftInvalidChange);
  useEffect(() => { onDraftInvalidRef.current = onDraftInvalidChange; });
  useEffect(() => () => { onDraftInvalidRef.current?.(index, false); }, [index]);
  const b = slotView.building;
  const p = slotView.preview;
  const stats = slotView.stats;
  const isCannon = b?.id === BOMBARD_TOWER_ID;
  const isChurch = b?.id === FORTIFIED_CHURCH_ID;
  const projUnit = isCannon ? '炮弹' : '箭';
  const hasHeroError = slotView.errors.some((e) => Boolean((e as { heroKey?: string }).heroKey));
  const hasStructError = !slotView.available || slotView.errors.some((e) => !(e as { heroKey?: string }).heroKey);
  const isExpanded = expanded || hasStructError;
  const panelId = `mix-${side}-bldg-panel-${index}`;
  const rawGar = slotView.input.garrison ?? [];
  const usedSlots = slotView.garrisonRows.reduce((s, r) => s + r.count, 0);
  const capacity = p?.capacity ?? stats?.gar ?? b?.gar ?? 0;
  const remainingSlots = Math.max(0, capacity - usedSlots);
  const overCap = usedSlots > capacity;
  const hasDeadzoneBadge = Boolean(p && !p.murderHolesActive && p.minRange > 0 && p.range > 0);
  const totalProj = p?.totalProjectiles ?? 0;
  const relicCount = p?.relicCount ?? slotView.garrisonRows.filter((r) => r.isRelic).reduce((s, r) => s + r.count, 0);
  const garCompact = usedSlots === 0 ? `空置 0/${capacity}` : relicCount > 0 && usedSlots === relicCount ? `圣物 ${relicCount}/${capacity}` : `驻军 ${usedSlots}/${capacity}`;
  const volleyCompact = totalProj === 0 && (p?.range ?? stats?.rng ?? 0) > 0 ? `0 ${projUnit}（需驻军）` : `齐射 ${totalProj} ${projUnit}`;
  const rngVal = p?.range ?? stats?.rng ?? b?.rng ?? 0;

  const onPlacementKeyDown = (e: KeyboardEvent<HTMLButtonElement>, curIdx: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const nextPos = PLACEMENT_ORDER[(curIdx + (e.key === 'ArrowRight' ? 1 : -1) + PLACEMENT_ORDER.length) % PLACEMENT_ORDER.length]!;
    onChange({ ...slotView.input, pos: nextPos });
    requestAnimationFrame(() => document.getElementById(`mix-${side}-bldg-${index}-pos-${nextPos}`)?.focus());
  };

  const updateGarrison = (nextGar: MixedBuildingGarrisonInput[]) => {
    const clean = nextGar.filter((g) => g.uid);
    onChange({ bid: slotView.input.bid, pos: slotView.input.pos, ...(clean.length ? { garrison: clean } : {}) });
  };

  const takenUids = new Set(slotView.garrisonRows.map((r) => r.canonicalId));
  const addableCand = slotView.candidates.find((c) => !takenUids.has(c.id) && (c.isRelic || !isHeroExhaustedElsewhere(core, sideInput, core.unitById[c.id])));
  const canAddGar = slotView.available && remainingSlots > 0 && rawGar.length < MAX_GARRISON_ROWS_PER_BUILDING && Boolean(addableCand);
function buildVolleyHintView(params: {
  readonly slotView: MixedResolvedBuildingSlot;
  readonly isCannon: boolean;
  readonly isChurch: boolean;
  readonly projUnit: string;
  readonly usedSlots: number;
  readonly overCap: boolean;
  readonly relicCount: number;
}): { readonly tone: 'warn' | 'ok' | 'neutral'; readonly lines: readonly string[] } | null {
  const { slotView, isCannon, isChurch, projUnit, usedSlots, overCap, relicCount } = params;
  const p = slotView.preview;
  if (!p || usedSlots <= 0 || overCap || p.range <= 0) return null;

  const lines: string[] = [];
  let tone: 'warn' | 'ok' | 'neutral';
  const combatRows = slotView.garrisonRows.filter((r) => !r.isRelic && r.count > 0);
  const combatCount = combatRows.reduce((s, r) => s + r.count, 0);

  // 强化教堂圣物单列（不称伏兵、不占战斗实体）
  if (isChurch && relicCount > 0) {
    lines.push(`每存 1 圣物 +1 箭（上限 5 箭，倒塌不弹出）。当前存放 ${relicCount} 圣物。`);
  }

  if (combatCount <= 0) {
    return lines.length > 0 ? { tone: 'ok', lines } : null;
  }

  const maxProj = p.maxProjectiles;
  const baseProj = p.baseProjectiles;
  const extraProj = p.extraProjectiles;
  const totalProj = p.totalProjectiles;
  const shotWord = isCannon ? '发' : '箭';

  if (p.projectileDataUnknown) {
    tone = 'warn';
    lines.push('驻军增弹数据暂未知，请以建筑说明或调整驻军核对。');
    return { tone, lines };
  }

  // 互斥 4 态：锁定先于已达上限
  if (maxProj <= baseProj) {
    tone = 'warn';
    lines.push(`齐射上限为 ${maxProj}，驻军不增弹，倒塌后满血出战作伏兵。`);
  } else if (totalProj >= maxProj) {
    tone = 'ok';
    lines.push(`已达齐射上限，每轮 ${totalProj} ${shotWord}。倒塌后作伏兵。`);
  } else if (extraProj === 0) {
    tone = 'warn';
    const power = p.garrisonPower ?? 0;
    const singleRow = combatRows.length === 1 && p.singleUnitId !== null ? combatRows[0] : undefined;
    if (power <= 0 && !combatRows.some((r) => r.candidate?.addsProjectile)) {
      lines.push(`不贡献火力，+0 ${projUnit}，倒塌后作伏兵。`);
    } else if (singleRow && p.nextAt !== null && p.nextAt > combatCount) {
      lines.push(`未达增弹阈值，当前 +0，${singleRow.candidate?.zh ?? '该兵种'}需达 ${p.nextAt} 人起增弹。倒塌后作伏兵。`);
    } else if (p.maxAtCapacity !== null && p.maxAtCapacity <= totalProj) {
      lines.push(`未达增弹阈值，当前 +0。按当前兵种，驻满也不会再增弹。倒塌后作伏兵。`);
    } else {
      lines.push(`未达增弹阈值，当前 +0 ${projUnit}。倒塌后作伏兵。`);
    }
  } else {
    tone = 'ok';
    const singleRow = combatRows.length === 1 && p.singleUnitId !== null ? combatRows[0] : undefined;
    const nextCapHint =
      singleRow && p.nextAt === null && usedSlots < p.capacity
        ? `换成 ${p.capacity} 名${singleRow.candidate?.zh ?? '该兵种'}仍为每轮 ${totalProj} ${shotWord}。`
        : '';
    lines.push(`已增弹，每轮 +${extraProj} ${projUnit}。${nextCapHint}倒塌后作伏兵。`);
  }
  return { tone, lines };
}
  const featurePills = buildFeaturePills(slotView, civ, new Set(selectedTechIds.map(Number)));
  const volleyHint = buildVolleyHintView({ slotView, isCannon, isChurch, projUnit, usedSlots, overCap, relicCount });
  const pickerOptions: UnitOptionItem[] = slotView.candidates.map((c) => ({
    value: String(c.id), unitId: c.isRelic ? undefined : c.id, zh: c.zh, en: c.en, pic: c.pic,
    fallbackIcon: c.fallbackIcon, siteBadge: c.siteBadge, optionMeta: c.optionMeta, py: c.py, pyi: c.pyi,
  }));

  return (
    <div className={`mix-bldg-slot${isExpanded ? ' is-open' : ''}${!slotView.available || slotView.errors.length ? ' is-invalid' : ''}`} data-t={`mix-${side}-bldg-slot-${index}`}>
      <div className="mix-bldg-summary-bar">
        <button type="button" className="mix-bldg-summary-btn" aria-expanded={isExpanded} aria-controls={panelId} onClick={onToggleExpand}>
          <BuildingThumb pic={b?.pic} invalid={!slotView.available} />
          <span className="mix-bldg-sum-body">
            <span className="mix-bldg-sum-top ds-row-wrap">
              <strong className="mix-bldg-sum-name">{b?.zh ?? `建筑 ${slotView.input.bid}`}</strong>
              <span className="mix-bldg-pos-pill nw">{BUILDING_PLACEMENT_META[slotView.input.pos].label}</span>
              {!slotView.available && <span className="mix-bldg-bad-pill nw" data-t={`mix-${side}-bldg-unavail-${index}`}>不可建造</span>}
              {hasHeroError && <span className="mix-bldg-bad-pill nw" data-t={`mix-${side}-bldg-hero-over-${index}`}>驻军超限</span>}
              {hasDeadzoneBadge && <span className="mix-bldg-warn-pill num nw" data-t={`mix-${side}-bldg-deadzone-${index}`}>死角 {formatHp(p!.minRange)} 格</span>}
            </span>
            <span className="mix-bldg-sum-sub ds-muted-xs">
              <span className="num nw">{garCompact}</span> · <span className="num nw">{volleyCompact}</span> · 射程 <span className="num nw">{formatHp(rngVal)} 格</span>
            </span>
          </span>
          <Icon name="chevron-down" className={`ic mix-bldg-chevron${isExpanded ? ' is-open' : ''}`} />
        </button>
        <button type="button" className="mix-bldg-del-btn" aria-label={`删除 ${sideLabel}第 ${index + 1} 座防御建筑`} onClick={onDelete}>
          <Icon name="x" /><span className="mix-bldg-del-text">删除</span>
        </button>
      </div>

      {isExpanded && (
        <div id={panelId} className="mix-bldg-body">
          {slotView.errors.length > 0 && (
            <div className="mix-bldg-errors" role="status">
              {slotView.errors.map((err, ei) => {
                const uniqueId = !/-gar-\d+-qty$/.test(err.field) && slotView.errors.findIndex((x) => x.field === err.field) === ei ? `${err.field}-error` : undefined;
                return <p key={ei} id={uniqueId} className="mix-field-error">{err.message}</p>;
              })}
            </div>
          )}

          <div className="mix-bldg-field">
            <label htmlFor={`mix-${side}-bldg-${index}`}>防御建筑类型</label>
            <BuildingOptionPicker
              id={`mix-${side}-bldg-${index}`}
              value={slotView.input.bid}
              options={availableBuildings}
              fallbackBuilding={b}
              civ={civ}
              trees={trees}
              label={`${sideLabel}第 ${index + 1} 座防御建筑`}
              invalid={!slotView.available}
              describedBy={slotView.errors.some((e) => e.field === `mix-${side}-bldg-${index}`) ? `mix-${side}-bldg-${index}-error` : undefined}
              onChange={(nextBid) => {
                if (nextBid === slotView.input.bid) return;
                updateDrafts({});
                onChange({ bid: nextBid, pos: slotView.input.pos }, `${sideLabel}第 ${index + 1} 座防御建筑已切换为${core.buildingById[Number(nextBid)]?.zh ?? nextBid}`);
              }}
            />
          </div>

          <div className="mix-bldg-field">
            <span className="mix-bldg-label" id={`mix-${side}-bldg-${index}-pos-label`}>战场摆位预设</span>
            <div className="mix-bldg-pos-seg" role="radiogroup" aria-labelledby={`mix-${side}-bldg-${index}-pos-label`}>
              {PLACEMENT_ORDER.map((posKey, pIdx) => {
                const on = slotView.input.pos === posKey;
                return (
                  <button
                    key={posKey}
                    id={`mix-${side}-bldg-${index}-pos-${posKey}`}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on ? 0 : -1}
                    className={on ? 'is-on' : undefined}
                    onClick={() => onChange({ ...slotView.input, pos: posKey })}
                    onKeyDown={(e) => onPlacementKeyDown(e, pIdx)}
                  >
                    {BUILDING_PLACEMENT_META[posKey].label}
                  </button>
                );
              })}
            </div>
            <p className="note mix-bldg-pos-desc">{BUILDING_PLACEMENT_META[slotView.input.pos].desc}</p>
          </div>

          {slotView.available && stats && (
            <div className="mix-bldg-stats-box">
              <div className="mix-bldg-stats-head">
                <p className="mix-bldg-stats-line">
                  生命 <span className="num nw">{formatHp(stats.hp)}</span> · 攻击 <span className="num nw">{formatHp(stats.atk)}{isCannon ? '（穿刺）' : ''}</span> · 护甲 <span className="num nw">{stats.ma}/{stats.pa}</span> · 射程 <span className="num nw">{formatHp(stats.rng)} 格</span>
                </p>
                <button type="button" className="mix-bldg-tech-jump" data-t={`mix-${side}-bldg-tech-jump-${index}`} onClick={() => onJumpTech(index, slotView.hasMurderHolesTech)}>
                  <span>调整建筑科技</span><Icon name="arrow-right" className="ic" />
                </button>
              </div>
              {featurePills.length > 0 && (
                <div className="mix-bldg-pills ds-wrap">
                  {featurePills.map((pill) => <span key={pill.label} className={`mix-bldg-pill is-${pill.tone}`}>{pill.label}</span>)}
                </div>
              )}
            </div>
          )}

          {slotView.available && (
            <div className="mix-bldg-garrison">
              <div className="mix-bldg-preview-grid">
                <div className={`mix-bldg-kpi${overCap ? ' is-bad' : ''}`} id={`mix-${side}-bldg-${index}-cap`} tabIndex={-1}>
                  <span className="mix-bldg-kpi-label">驻军容量</span>
                  <strong className="mix-bldg-kpi-val num nw">{usedSlots} / {capacity}</strong>
                  <span className={`mix-bldg-kpi-sub${overCap ? ' is-bad' : ''}`}>{overCap ? '已超容量上限' : remainingSlots === 0 ? '已满编' : <>还可驻 <span className="num nw">{remainingSlots}</span></>}</span>
                </div>
                <div className="mix-bldg-kpi">
                  <span className="mix-bldg-kpi-label">每轮齐射火力</span>
                  <strong className="mix-bldg-kpi-val num nw">{totalProj} {projUnit}</strong>
                  <span className="mix-bldg-kpi-sub">
                    {p && p.baseProjectiles === 0 && totalProj === 0 && p.range > 0
                      ? '空置无主箭，驻入后开火'
                      : <>基础 <span className="num nw">{p?.baseProjectiles ?? 0}</span> + 驻军 <span className="num nw">{p?.extraProjectiles ?? 0}</span>（上限 <span className="num nw">{slotView.maxProjectiles}</span>）</>}
                  </span>
                </div>
              </div>
              {volleyHint && (
                <div
                  className={`mix-bldg-volley-hint${volleyHint.tone === 'warn' ? ' is-warn' : volleyHint.tone === 'ok' ? ' is-ok' : ''}`}
                  data-t={`mix-${side}-bldg-volley-hint-${index}`}
                  role="note"
                >
                  {volleyHint.lines.map((line, li) => (
                    <p key={li} className="mix-bldg-volley-hint-line">{line}</p>
                  ))}
                </div>
              )}

              {rawGar.length > 0 && (
                <div className="mix-bldg-gar-list">
                  {rawGar.map((g, j) => {
                    const gr = slotView.garrisonRows[j];
                    const rowQty = gr?.count ?? (Number(g.qty) || 1);
                    const rowMax = Math.max(1, capacity - (usedSlots - rowQty));
                    const garUnit = gr?.unit ?? core.unitById[Number(g.uid)];
                    const heroLim = getMixedHeroTrainLimit(garUnit);
                    const remQuota = heroLim !== null ? remainingMixedHeroQuota(core, sideInput, garUnit, { kind: 'bldg', slotIndex: index, garIndex: j }) : null;
                    const effMax = heroLim !== null && remQuota !== null ? Math.min(rowMax, remQuota) : rowMax;
                    const fillGain = heroLim !== null && remQuota !== null ? Math.min(remainingSlots, Math.max(0, remQuota - rowQty)) : remainingSlots;
                    const rowHeroErrs = slotView.errors.filter((e) => e.field === `mix-${side}-bldg-${index}-gar-${j}-qty`);
                    const draftKey = `${j}:${g.uid}`;
                    const draft = qtyDrafts[draftKey];
                    const shownQty = draft ? draft.value : g.qty;
                    const qtyInputId = `mix-${side}-bldg-${index}-gar-${j}-qty`;
                    const errId = `${qtyInputId}-error`;
                    const clearDraft = () => {
                      if (!draft) return;
                      const next = { ...qtyDrafts };
                      delete next[draftKey];
                      updateDrafts(next);
                    };
                    const rowPickerOptions = pickerOptions.filter((opt) => {
                      if (opt.value === String(gr?.canonicalId ?? g.uid)) return true;
                      if (takenUids.has(Number(opt.value))) return false;
                      return !isHeroExhaustedElsewhere(core, sideInput, core.unitById[Number(opt.value)], { kind: 'bldg', slotIndex: index, garIndex: j });
                    });
                    const fallbackUnit = core.unitById[Number(g.uid)];
                    const isRelicRow = gr?.isRelic || g.uid === String(RELIC_GARRISON_ID);
                    const setRowQty = (qty: string) => updateGarrison(rawGar.map((item, k) => (k === j ? { ...item, qty } : item)));
                    const heroCapDone = heroLim !== null && remQuota !== null && rowQty >= remQuota && rowHeroErrs.length === 0 && remainingSlots > 0;
                    const decDisabled = rowQty <= 1 && !draft;
                    const incDisabled = remainingSlots <= 0 || (heroLim !== null && (remQuota === null || rowQty >= remQuota));
                    return (
                      <div key={`${j}-${g.uid}`} className="mix-bldg-gar-row">
                        <div className="mix-bldg-gar-main">
                          <UnitOptionPicker
                            id={`mix-${side}-bldg-${index}-gar-${j}`}
                            value={String(gr?.canonicalId ?? g.uid)}
                            options={rowPickerOptions}
                            label={`${sideLabel}第 ${index + 1} 座建筑第 ${j + 1} 组驻军`}
                            invalid={!gr?.valid}
                            triggerDensity="compact"
                            fallback={fallbackUnit ? { zh: fallbackUnit.zh, en: fallbackUnit.en, pic: fallbackUnit.pic, statusText: '当前不可用' } : { zh: isRelicRow ? '圣物' : `单位 ${g.uid}`, fallbackIcon: isRelicRow ? 'church' : undefined, unknown: !isRelicRow, statusText: '当前不可用' }}
                            onChange={(nextVal) => {
                              clearDraft();
                              const nextCand = slotView.candidates.find((c) => String(c.id) === nextVal);
                              const nextUnit = nextCand && !nextCand.isRelic ? core.unitById[nextCand.id] : undefined;
                              const nextLim = getMixedHeroTrainLimit(nextUnit);
                              const nextQty = nextLim !== null ? String(Math.min(nextLim, Math.max(1, rowQty))) : String(Math.min(rowQty, rowMax));
                              const nextItem: MixedBuildingGarrisonInput = { uid: nextVal, qty: nextQty, ...(nextCand?.isRelic ? { entry: 'deposit' } : nextCand ? { entry: nextCand.defaultEntry } : {}) };
                              updateGarrison(rawGar.map((item, k) => (k === j ? nextItem : item)));
                            }}
                          />
                          <div className="mix-bldg-gar-qty">
                            <button type="button" aria-label="减少驻军人数" disabled={decDisabled} onClick={() => { clearDraft(); setRowQty(String(heroLim !== null && remQuota !== null && rowQty > Math.max(1, remQuota) ? Math.max(1, remQuota) : Math.max(1, rowQty - 1))); }}><Icon name="minus" /></button>
                            <input
                              id={qtyInputId}
                              type="text"
                              inputMode="numeric"
                              className="num"
                              aria-label={`${gr?.candidate?.zh ?? '驻军'}数量`}
                              aria-invalid={draft || rowHeroErrs.length > 0 ? 'true' : undefined}
                              aria-describedby={draft || rowHeroErrs.length > 0 ? errId : undefined}
                              value={shownQty}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape' && draft) { e.preventDefault(); clearDraft(); }
                                else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  const delta = e.key === 'ArrowUp' ? 1 : -1;
                                  const cap = Math.max(1, effMax);
                                  const nextN = Math.min(cap, Math.max(1, (draft ? 1 : rowQty) + delta));
                                  clearDraft();
                                  setRowQty(String(nextN));
                                }
                              }}
                              onChange={(e) => {
                                const digits = e.target.value.replace(/[^\d]/g, '');
                                if (!digits || Number(digits) === 0) {
                                  updateDrafts({ ...qtyDrafts, [draftKey]: { value: e.target.value, committed: g.qty } });
                                  return;
                                }
                                clearDraft();
                                setRowQty(String(Math.min(Math.max(1, Number(digits)), Math.max(capacity, 25))));
                              }}
                            />
                            <button type="button" aria-label="增加驻军人数" disabled={incDisabled} onClick={() => { clearDraft(); setRowQty(String(rowQty + 1)); }}><Icon name="plus" /></button>
                            {remainingSlots > 0 && <button type="button" className="mix-bldg-fill-btn" disabled={fillGain <= 0} onClick={() => { clearDraft(); setRowQty(String(rowQty + fillGain)); }}>填满</button>}
                            <button type="button" className="mix-bldg-gar-del" aria-label={`移除第 ${j + 1} 组驻军`} onClick={() => { updateDrafts({}); updateGarrison(rawGar.filter((_, k) => k !== j)); }}><Icon name="x" /></button>
                          </div>
                        </div>
                        {draft && <p id={errId} className="mix-field-error">驻军数量须为正整数。</p>}
                        {!draft && rowHeroErrs.length > 0 && <p id={errId} className="mix-field-error">{rowHeroErrs.map((e) => e.message).join('；')}</p>}
                        {heroCapDone && <p className="note mix-bldg-relic-note">本方{garUnit?.zh ?? '英雄'}限 <span className="num nw">{heroLim} 名</span>，名额已用完。</p>}
                        {isRelicRow && <p className="note mix-bldg-relic-note">圣物仅增加强化教堂箭矢，不计入 120 人上限且建筑倒塌后不弹出战斗单位。</p>}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mix-bldg-gar-foot">
                <button
                  type="button"
                  className="mix-bldg-add-gar-btn"
                  data-t={`mix-${side}-bldg-add-gar-${index}`}
                  disabled={!canAddGar}
                  onClick={() => {
                    if (!addableCand) return;
                    const addLim = getMixedHeroTrainLimit(core.unitById[addableCand.id]);
                    const initQty = String(addLim !== null ? 1 : Math.min(remainingSlots, addableCand.isRelic ? Math.min(4, remainingSlots) : Math.min(5, remainingSlots)));
                    updateGarrison([...rawGar, { uid: String(addableCand.id), qty: initQty, ...(addableCand.isRelic ? { entry: 'deposit' } : { entry: addableCand.defaultEntry }) }]);
                  }}
                >
                  <Icon name="plus" />
                  <span>{remainingSlots <= 0 ? '容量已满' : rawGar.length >= MAX_GARRISON_ROWS_PER_BUILDING ? '已达 4 组上限' : isChurch ? '添加驻军 / 圣物' : '添加驻军单位'}</span>
                </button>
                <p className="note mix-bldg-gar-note">
                  建筑倒塌后，内部可战斗驻军将满血弹出继续接战（驻军计入单侧 <span className="num nw">120 人</span>上限{isChurch ? '；圣物不占人口且不弹出' : ''}）。
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
