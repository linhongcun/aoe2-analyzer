/**
 * issue 2075：单座防御建筑折叠摘要栏 + 展开四段编辑区（建筑选型 / 3 档摆位 / 科技生效摘要与跳焦 / 驻军配置与实时预览）。
 */
import type { KeyboardEvent } from 'react';
import type { Core } from '../../../data';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedBuildingGarrisonInput, MixedBuildingInput, MixedBuildingPlacement } from '../../../domain/mixedDuelParams';
import type { Building, Trees } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { UnitOptionPicker, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import {
  BOMBARD_TOWER_ID,
  BUILDING_PLACEMENT_META,
  FORTIFIED_CHURCH_ID,
  MAX_GARRISON_ROWS_PER_BUILDING,
  RELIC_GARRISON_ID,
  type MixedResolvedBuildingSlot,
} from '../logic/mixedBuildings';
import { BuildingOptionPicker, BuildingThumb } from './BuildingOptionPicker';

const PLACEMENT_ORDER: readonly MixedBuildingPlacement[] = ['front', 'middle', 'rear'];

interface MixedBuildingSlotCardProps {
  readonly side: 'a' | 'b';
  readonly index: number;
  readonly civ: string;
  readonly core: Core;
  readonly trees: Trees;
  readonly selectedTechIds: readonly string[];
  readonly availableBuildings: readonly Building[];
  readonly slotView: MixedResolvedBuildingSlot;
  readonly expanded: boolean;
  readonly onToggleExpand: () => void;
  readonly onChange: (next: MixedBuildingInput, announcement?: string) => void;
  readonly onDelete: () => void;
  readonly onJumpTech: (buildingIndex: number, hasMurderHoles: boolean) => void;
}

function buildFeaturePills(
  slotView: MixedResolvedBuildingSlot,
  civ: string,
  selectedTechSet: ReadonlySet<number>,
): { label: string; tone: 'good' | 'warn' | 'neutral' }[] {
  const pills: { label: string; tone: 'good' | 'warn' | 'neutral' }[] = [];
  const p = slotView.preview;
  const b = slotView.building;
  if (!b || !p) return pills;

  if (p.murderHolesActive) {
    pills.push({ label: '已点近射孔 · 无近身死角', tone: 'good' });
  } else if (p.minRange > 0 && p.range > 0) {
    pills.push({ label: `最小射程 ${formatHp(p.minRange)} 格（未点近射孔，贴脸停火）`, tone: 'warn' });
  } else {
    pills.push({ label: '无最小射程死角', tone: 'neutral' });
  }

  if (p.ballisticsActive) pills.push({ label: '弹道学', tone: 'good' });
  if (p.arquebusActive) pills.push({ label: '火绳枪追踪提速', tone: 'good' });
  if (p.svanTowersActive) pills.push({ label: '斯万箭塔穿透', tone: 'good' });
  if (p.greekFireActive) pills.push({ label: '希腊之火溅射（免友伤）', tone: 'good' });
  if (p.poisonActive) pills.push({ label: '箭毒持续伤害', tone: 'good' });
  if (selectedTechSet.has(11) && b.id === 82) pills.push({ label: '开垛口 +3 射程 · 步兵加箭', tone: 'good' });
  if (selectedTechSet.has(484) && (b.id === 79 || b.id === 234 || b.id === 235)) pills.push({ label: '射箭孔 +2 箭', tone: 'good' });
  if (selectedTechSet.has(608) && (b.id === 79 || b.id === 234 || b.id === 235)) pills.push({ label: '射箭槽增伤', tone: 'good' });
  if (selectedTechSet.has(576) && b.id === 109) pills.push({ label: '蛮王空城自动射箭', tone: 'good' });
  if (selectedTechSet.has(7) && b.id === 82) pills.push({ label: '城塞 -25% 附加伤', tone: 'good' });
  if (civ === 'Teutons' && (b.id === 79 || b.id === 234 || b.id === 235 || b.id === 109)) pills.push({ label: '条顿容量加成', tone: 'neutral' });
  if (p.baseProjectiles === 0 && p.range > 0) pills.push({ label: '靠驻军/圣物开火', tone: 'neutral' });
  return pills;
}

export function MixedBuildingSlotCard({
  side,
  index,
  civ,
  core,
  trees,
  selectedTechIds,
  availableBuildings,
  slotView,
  expanded,
  onToggleExpand,
  onChange,
  onDelete,
  onJumpTech,
}: MixedBuildingSlotCardProps) {
  const sideLabel = `${side.toUpperCase()} 方`;
  const b = slotView.building;
  const p = slotView.preview;
  const stats = slotView.stats;
  const isCannon = b?.id === BOMBARD_TOWER_ID;
  const isChurch = b?.id === FORTIFIED_CHURCH_ID;
  const projUnit = isCannon ? '炮弹' : '箭';
  const isExpanded = expanded || !slotView.available || slotView.errors.length > 0;
  const panelId = `mix-${side}-bldg-panel-${index}`;
  const selectedTechSet = new Set(selectedTechIds.map(Number));
  const rawGar = slotView.input.garrison ?? [];
  const usedSlots = slotView.garrisonRows.reduce((s, r) => s + r.count, 0);
  const capacity = p?.capacity ?? stats?.gar ?? b?.gar ?? 0;
  const remainingSlots = Math.max(0, capacity - usedSlots);
  const overCap = usedSlots > capacity;

  const hasDeadzoneBadge = Boolean(p && !p.murderHolesActive && p.minRange > 0 && p.range > 0);
  const totalProj = p?.totalProjectiles ?? 0;
  const relicCount = p?.relicCount ?? slotView.garrisonRows.filter((r) => r.isRelic).reduce((s, r) => s + r.count, 0);
  const combatGar = usedSlots - relicCount;
  const garCompact =
    usedSlots === 0
      ? `空置 0/${capacity}`
      : relicCount > 0 && combatGar === 0
        ? `圣物 ${relicCount}/${capacity}`
        : `驻军 ${usedSlots}/${capacity}`;
  const volleyCompact =
    totalProj === 0 && (p?.range ?? stats?.rng ?? 0) > 0
      ? `0 ${projUnit}（需驻军）`
      : `齐射 ${totalProj} ${projUnit}`;
  const rngVal = p?.range ?? stats?.rng ?? b?.rng ?? 0;

  const onPlacementKeyDown = (e: KeyboardEvent<HTMLButtonElement>, curIdx: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const nextIdx = (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + PLACEMENT_ORDER.length) % PLACEMENT_ORDER.length;
    const nextPos = PLACEMENT_ORDER[nextIdx]!;
    onChange({ ...slotView.input, pos: nextPos });
    requestAnimationFrame(() => document.getElementById(`mix-${side}-bldg-${index}-pos-${nextPos}`)?.focus());
  };

  const updateGarrison = (nextGar: MixedBuildingGarrisonInput[]) => {
    const clean = nextGar.filter((g) => g.uid);
    onChange({
      bid: slotView.input.bid,
      pos: slotView.input.pos,
      ...(clean.length ? { garrison: clean } : {}),
    });
  };

  const takenUids = new Set(slotView.garrisonRows.map((r) => r.canonicalId));
  const addableCand = slotView.candidates.find((c) => !takenUids.has(c.id));
  const canAddGar = slotView.available && remainingSlots > 0 && rawGar.length < MAX_GARRISON_ROWS_PER_BUILDING && Boolean(addableCand);
  const featurePills = buildFeaturePills(slotView, civ, selectedTechSet);

  const pickerOptions: UnitOptionItem[] = slotView.candidates.map((c) => ({
    value: String(c.id),
    unitId: c.isRelic ? undefined : c.id,
    zh: c.zh,
    en: c.en,
    pic: c.pic,
    fallbackIcon: c.fallbackIcon,
    siteBadge: c.siteBadge,
    optionMeta: c.optionMeta,
    py: c.py,
    pyi: c.pyi,
  }));

  return (
    <div className={`mix-bldg-slot${isExpanded ? ' is-open' : ''}${!slotView.available || slotView.errors.length ? ' is-invalid' : ''}`} data-t={`mix-${side}-bldg-slot-${index}`}>
      <div className="mix-bldg-summary-bar">
        <button
          type="button"
          className="mix-bldg-summary-btn"
          aria-expanded={isExpanded}
          aria-controls={panelId}
          onClick={onToggleExpand}
        >
          <BuildingThumb pic={b?.pic} invalid={!slotView.available} />
          <span className="mix-bldg-sum-body">
            <span className="mix-bldg-sum-top ds-row-wrap">
              <strong className="mix-bldg-sum-name">{b?.zh ?? `建筑 ${slotView.input.bid}`}</strong>
              <span className="mix-bldg-pos-pill nw">{BUILDING_PLACEMENT_META[slotView.input.pos].label}</span>
              {!slotView.available && <span className="mix-bldg-bad-pill nw" data-t={`mix-${side}-bldg-unavail-${index}`}>不可建造</span>}
              {hasDeadzoneBadge && (
                <span className="mix-bldg-warn-pill num nw" data-t={`mix-${side}-bldg-deadzone-${index}`}>
                  死角 {formatHp(p!.minRange)} 格
                </span>
              )}
            </span>
            <span className="mix-bldg-sum-sub ds-muted-xs">
              <span className="num nw">{garCompact}</span> · <span className="num nw">{volleyCompact}</span> · 射程{' '}
              <span className="num nw">{formatHp(rngVal)} 格</span>
            </span>
          </span>
          <Icon name="chevron-down" className={`ic mix-bldg-chevron${isExpanded ? ' is-open' : ''}`} />
        </button>
        <button
          type="button"
          className="mix-bldg-del-btn"
          aria-label={`删除 ${sideLabel}第 ${index + 1} 座防御建筑`}
          onClick={onDelete}
        >
          <Icon name="x" />
          <span className="mix-bldg-del-text">删除</span>
        </button>
      </div>

      {isExpanded && (
        <div id={panelId} className="mix-bldg-body">
          {slotView.errors.length > 0 && (
            <div className="mix-bldg-errors" role="status">
              {slotView.errors.map((err, ei) => (
                <p key={ei} id={`${err.field}-error`} className="mix-field-error">
                  {err.message}
                </p>
              ))}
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
              describedBy={slotView.errors.length ? `mix-${side}-bldg-${index}-error` : undefined}
              onChange={(nextBid) => {
                if (nextBid === slotView.input.bid) return;
                const nextB = core.buildingById[Number(nextBid)];
                onChange({ bid: nextBid, pos: slotView.input.pos }, `${sideLabel}第 ${index + 1} 座防御建筑已切换为${nextB?.zh ?? nextBid}`);
              }}
            />
          </div>

          <div className="mix-bldg-field">
            <span className="mix-bldg-label" id={`mix-${side}-bldg-${index}-pos-label`}>
              战场摆位预设
            </span>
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
                  生命 <span className="num nw">{formatHp(stats.hp)}</span> · 攻击{' '}
                  <span className="num nw">
                    {formatHp(stats.atk)}
                    {isCannon ? '（穿刺）' : ''}
                  </span>{' '}
                  · 护甲 <span className="num nw">{stats.ma}/{stats.pa}</span> · 射程 <span className="num nw">{formatHp(stats.rng)} 格</span>
                </p>
                <button
                  type="button"
                  className="mix-bldg-tech-jump"
                  data-t={`mix-${side}-bldg-tech-jump-${index}`}
                  onClick={() => onJumpTech(index, slotView.hasMurderHolesTech)}
                >
                  <span>调整建筑科技</span>
                  <Icon name="arrow-right" className="ic" />
                </button>
              </div>
              {featurePills.length > 0 && (
                <div className="mix-bldg-pills ds-wrap">
                  {featurePills.map((pill) => (
                    <span key={pill.label} className={`mix-bldg-pill is-${pill.tone}`}>
                      {pill.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {slotView.available && (
            <div className="mix-bldg-garrison">
              <div className="mix-bldg-preview-grid">
                <div className={`mix-bldg-kpi${overCap ? ' is-bad' : ''}`} id={`mix-${side}-bldg-${index}-cap`} tabIndex={-1}>
                  <span className="mix-bldg-kpi-label">驻军容量</span>
                  <strong className="mix-bldg-kpi-val num nw">
                    {usedSlots} / {capacity}
                  </strong>
                  <span className={`mix-bldg-kpi-sub${overCap ? ' is-bad' : ''}`}>
                    {overCap ? '已超容量上限' : remainingSlots === 0 ? '已满编' : <>还可驻 <span className="num nw">{remainingSlots}</span></>}
                  </span>
                </div>
                <div className="mix-bldg-kpi">
                  <span className="mix-bldg-kpi-label">每轮齐射火力</span>
                  <strong className="mix-bldg-kpi-val num nw">
                    {totalProj} {projUnit}
                  </strong>
                  <span className="mix-bldg-kpi-sub">
                    {p && p.baseProjectiles === 0 && totalProj === 0 && p.range > 0 ? (
                      '空置无主箭，驻入后开火'
                    ) : (
                      <>
                        基础 <span className="num nw">{p?.baseProjectiles ?? 0}</span> + 驻军 <span className="num nw">{p?.extraProjectiles ?? 0}</span>（上限{' '}
                        <span className="num nw">{slotView.maxProjectiles}</span>）
                      </>
                    )}
                  </span>
                </div>
              </div>

              {rawGar.length > 0 && (
                <div className="mix-bldg-gar-list">
                  {rawGar.map((g, j) => {
                    const gr = slotView.garrisonRows[j];
                    const rowQty = gr?.count ?? (Number(g.qty) || 1);
                    const rowMax = Math.max(1, capacity - (usedSlots - rowQty));
                    const rowPickerOptions = pickerOptions.filter((opt) => opt.value === String(gr?.canonicalId ?? g.uid) || !takenUids.has(Number(opt.value)));
                    const fallbackUnit = core.unitById[Number(g.uid)];
                    const isRelicRow = gr?.isRelic || g.uid === String(RELIC_GARRISON_ID);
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
                            fallback={
                              fallbackUnit
                                ? { zh: fallbackUnit.zh, en: fallbackUnit.en, pic: fallbackUnit.pic, statusText: '当前不可用' }
                                : { zh: isRelicRow ? '圣物' : `单位 ${g.uid}`, fallbackIcon: isRelicRow ? 'church' : undefined, unknown: !isRelicRow, statusText: '当前不可用' }
                            }
                            onChange={(nextVal) => {
                              const nextCand = slotView.candidates.find((c) => String(c.id) === nextVal);
                              const nextItem: MixedBuildingGarrisonInput = {
                                uid: nextVal,
                                qty: String(Math.min(rowQty, rowMax)),
                                ...(nextCand?.isRelic ? { entry: 'deposit' } : nextCand ? { entry: nextCand.defaultEntry } : {}),
                              };
                              updateGarrison(rawGar.map((item, k) => (k === j ? nextItem : item)));
                            }}
                          />
                          <div className="mix-bldg-gar-qty">
                            <button
                              type="button"
                              aria-label="减少驻军人数"
                              disabled={rowQty <= 1}
                              onClick={() => updateGarrison(rawGar.map((item, k) => (k === j ? { ...item, qty: String(Math.max(1, rowQty - 1)) } : item)))}
                            >
                              <Icon name="minus" />
                            </button>
                            <input
                              type="text"
                              inputMode="numeric"
                              className="num"
                              aria-label={`${gr?.candidate?.zh ?? '驻军'}数量`}
                              value={g.qty}
                              onChange={(e) => {
                                const digits = e.target.value.replace(/[^\d]/g, '');
                                const val = digits ? String(Math.min(Math.max(1, Number(digits)), Math.max(capacity, 25))) : '1';
                                updateGarrison(rawGar.map((item, k) => (k === j ? { ...item, qty: val } : item)));
                              }}
                            />
                            <button
                              type="button"
                              aria-label="增加驻军人数"
                              disabled={remainingSlots <= 0}
                              onClick={() => updateGarrison(rawGar.map((item, k) => (k === j ? { ...item, qty: String(rowQty + 1) } : item)))}
                            >
                              <Icon name="plus" />
                            </button>
                            {remainingSlots > 0 && (
                              <button
                                type="button"
                                className="mix-bldg-fill-btn"
                                onClick={() => updateGarrison(rawGar.map((item, k) => (k === j ? { ...item, qty: String(rowQty + remainingSlots) } : item)))}
                              >
                                填满
                              </button>
                            )}
                            <button
                              type="button"
                              className="mix-bldg-gar-del"
                              aria-label={`移除第 ${j + 1} 组驻军`}
                              onClick={() => updateGarrison(rawGar.filter((_, k) => k !== j))}
                            >
                              <Icon name="x" />
                            </button>
                          </div>
                        </div>
                        {isRelicRow && (
                          <p className="note mix-bldg-relic-note">圣物仅增加强化教堂箭矢，不计入 120 人上限且建筑倒塌后不弹出战斗单位。</p>
                        )}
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
                    const initQty = String(Math.min(remainingSlots, addableCand.isRelic ? Math.min(4, remainingSlots) : Math.min(5, remainingSlots)));
                    const nextItem: MixedBuildingGarrisonInput = {
                      uid: String(addableCand.id),
                      qty: initQty,
                      ...(addableCand.isRelic ? { entry: 'deposit' } : { entry: addableCand.defaultEntry }),
                    };
                    updateGarrison([...rawGar, nextItem]);
                  }}
                >
                  <Icon name="plus" />
                  <span>
                    {remainingSlots <= 0
                      ? '容量已满'
                      : rawGar.length >= MAX_GARRISON_ROWS_PER_BUILDING
                        ? '已达 4 组上限'
                        : isChurch
                          ? '+ 添加驻军 / 圣物'
                          : '+ 添加驻军单位'}
                  </span>
                </button>
                <p className="note mix-bldg-gar-note">
                  建筑倒塌后，内部可战斗驻军将满血弹出继续接战（驻军计入单侧 <span className="num nw">120 人</span>上限
                  {isChurch ? '；圣物不占人口且不弹出' : ''}）。
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
