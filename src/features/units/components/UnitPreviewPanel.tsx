import { useEffect, useId, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, civs, type Core } from '../../../data';
import { ECO } from '../../../data/eco';
import { entityCivLink } from '../../../domain/civRoute';
import { collapse } from '../../../domain/family';
import { formatProductionNumber } from '../../../domain/formatTime';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH } from '../../../domain/ratings';
import { unitTrainCount } from '../../../domain/trainBatch';
import type { Trees, Unit } from '../../../domain/types';
import { cleanBuildingName } from '../../../domain/unitOrder';
import { MAPUCHE_CIV, SETTLEMENT, trainingSites } from '../../../domain/unitTrainingSites';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CostView, UnitIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { EntityPreviewShell } from '../../../shared/ui/EntityCatalogParts';
import { Icon } from '../../../shared/ui/Icon';
import { UnitPicker } from '../../../shared/ui/UnitPicker';
import { formatCatalogStat } from '../catalogStat';
import { unitDisplayAge } from '../displayAge';
import { UNIT_TYPE_FULL_ZH, unitBatchCostInfo, type UnitCatalogEntry } from '../logic/unitCatalog';
import { evaluateUnitPreviewTools } from '../logic/unitPreviewTools';

const MONASTERY = 104;
const KREPOST = 1251;
const validPos = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);

interface UnitPreviewPanelProps {
  entry: UnitCatalogEntry | null;
  activeUnit: Unit | null;
  open: boolean;
  isDesktop: boolean;
  core: Core | null;
  trees: Trees | null;
  treesPending: boolean;
  treesError: boolean;
  filterCiv: string;
  filterAge: string;
  panelRef: RefObject<HTMLElement>;
  closeRef: RefObject<HTMLButtonElement>;
  onClose: () => void;
  onSelectTier: (unitId: number) => void;
  onOpenDetail: (familyId: string, actualUnitId: number, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onOpenTool: (familyId: string, actualUnitId: number, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onRetryTrees: () => void;
}

interface LocalToolOverride {
  unitId: number | null;
  civ: string;
  age: string;
  oppId: number | null;
  oppCiv: string;
  buildingId: number | null;
}

const EMPTY_LOCAL: LocalToolOverride = { unitId: null, civ: '', age: '', oppId: null, oppCiv: '', buildingId: null };

export default function UnitPreviewPanel({
  entry, activeUnit, open, isDesktop, core, trees, treesPending, treesError,
  filterCiv, filterAge, panelRef, closeRef, onClose, onSelectTier, onOpenDetail, onOpenTool, onRetryTrees,
}: UnitPreviewPanelProps) {
  const radioName = useId();
  const retryFocusRef = useRef(false);
  const [local, setLocal] = useState<LocalToolOverride>(EMPTY_LOCAL);
  const [liveState, setLiveState] = useState<{ sig: string | null; msg: string }>({ sig: null, msg: '' });
  const currentUnitId = activeUnit?.id ?? null;
  const effectiveLocal = useMemo(
    () => (local.unitId === currentUnitId ? local : { ...EMPTY_LOCAL, unitId: currentUnitId }),
    [local, currentUnitId],
  );
  const allOpponentFamilies = useMemo(() => (core ? collapse(core.units, core.fam) : []), [core]);
  const tools = useMemo(
    () =>
      activeUnit && core
        ? evaluateUnitPreviewTools({
            unit: activeUnit, core, trees, treesPending, treesError, filterCiv, filterAge,
            pickedCiv: effectiveLocal.civ, pickedAge: effectiveLocal.age, pickedOppId: effectiveLocal.oppId,
            pickedOppCiv: effectiveLocal.oppCiv, pickedBuildingId: effectiveLocal.buildingId,
          })
        : null,
    [activeUnit, core, trees, treesPending, treesError, filterCiv, filterAge, effectiveLocal],
  );

  const prodReady = Boolean(tools?.production.ready);
  useEffect(() => {
    if (!retryFocusRef.current || !prodReady || treesError) return;
    retryFocusRef.current = false;
    const root = panelRef.current;
    const target = root?.querySelector<HTMLElement>('.usp-site-input:checked') ?? root?.querySelector<HTMLElement>('.ec-tool-link');
    target?.focus();
  }, [prodReady, treesError, panelRef]);

  const prodSig =
    activeUnit && tools?.production.ready && tools.production.seconds !== null && tools.production.totalVillagers !== null
      ? `${activeUnit.id}:${tools.effectiveCiv}:${tools.effectiveAge ?? ''}:${tools.production.buildingId ?? ''}:${formatProductionNumber(tools.production.seconds)}:${tools.production.totalVillagers}`
      : null;
  if (tools?.production.ready && prodSig !== null && liveState.sig !== prodSig && tools.production.seconds !== null && tools.production.totalVillagers !== null) {
    const msg = liveState.sig === null
      ? ''
      : `${tools.production.buildingName}，每批 ${formatProductionNumber(tools.production.seconds)} 秒，共 ${tools.production.totalVillagers} 名村民`;
    setLiveState({ sig: prodSig, msg });
  }

  if (!entry || !activeUnit || !core || !tools) return null;

  const detailCiv = filterCiv && activeUnit.civs.includes(filterCiv) ? filterCiv : activeUnit.civs.length === 1 ? activeUnit.civs[0] : tools.effectiveCiv || undefined;
  const detailHref = entityCivLink('unit', activeUnit.id, detailCiv);
  const displayAge = unitDisplayAge(activeUnit, tools.effectiveCiv || filterCiv);
  const costInfo = unitBatchCostInfo(activeUnit);
  const batch = unitTrainCount(activeUnit);
  const ecoUnit = ECO.units[activeUnit.id];
  const siteCiv = tools.effectiveCiv || filterCiv || (activeUnit.civs.length === 1 ? activeUnit.civs[0] ?? '' : '');
  const sites = trainingSites(activeUnit, siteCiv || undefined);
  const primaryBldgId = sites?.kind === 'available' ? sites.primary.building : activeUnit.b;
  const primaryBldgName = core.buildingById[primaryBldgId]?.zh ?? (cleanBuildingName(activeUnit.bz) || '资料待核');
  const activeAdditional = sites?.kind === 'available' ? (sites.additional ?? []).filter((a) => !siteCiv || a.civ === siteCiv) : [];
  const hasDistinctOrVariableSite = activeAdditional.some((a) => (a.building === MONASTERY && a.building !== primaryBldgId) || a.building === SETTLEMENT);
  const hasSameSpeedAdditional = !hasDistinctOrVariableSite && activeAdditional.length > 0;
  const primarySeconds = validPos(ecoUnit?.timeAt?.[primaryBldgId] ?? ecoUnit?.trainTime);
  const trainTimeLabel = primarySeconds === null
    ? '资料待核'
    : hasDistinctOrVariableSite
      ? `${primaryBldgName} ${formatProductionNumber(primarySeconds)} 秒`
      : hasSameSpeedAdditional
        ? `基础 ${formatProductionNumber(primarySeconds)} 秒`
        : `训练 ${formatProductionNumber(primarySeconds)} 秒`;

  const availableCivNames = activeUnit.civs.map((en) => civByEn(en)?.zh).filter((zh): zh is string => Boolean(zh));
  const patchLocal = (patch: Partial<Omit<LocalToolOverride, 'unitId'>>) => setLocal({ ...effectiveLocal, unitId: activeUnit.id, ...patch });
  const handleClose = () => {
    setLocal(EMPTY_LOCAL);
    onClose();
  };
  const handleRetryTrees = () => {
    retryFocusRef.current = true;
    onRetryTrees();
  };
  const oppUnit = tools.duel.opponentUnit;
  const stats = [
    ['生命', formatHp(activeUnit.hp)],
    ['攻击', activeUnit.atk],
    ['近战护甲', formatCatalogStat(activeUnit.ma)],
    ['穿刺护甲', formatCatalogStat(activeUnit.pa)],
    ['射程', activeUnit.rng],
  ] as const;

  return (
    <EntityPreviewShell
      id="unit-preview" titleId="unit-preview-title" titleText={`速览 ${activeUnit.zh}`}
      open={open} isDesktop={isDesktop} scrollKey={activeUnit.id} panelRef={panelRef} closeRef={closeRef} onClose={handleClose}
      headContent={
        <>
          <UnitIcon u={activeUnit} />
          <div className="ec-preview-head-titles">
            <h2 id="unit-preview-title">{activeUnit.zh}</h2>
            <small lang="en">{activeUnit.en}</small>
          </div>
        </>
      }
    >
      <div className="ec-preview-top-row">
        <div className="ec-preview-badges">
          <span className="ec-badge">{UNIT_TYPE_FULL_ZH[activeUnit.type] ?? activeUnit.type}</span>
          <span className="ec-badge nw">{AGE_ZH[displayAge] ?? ''}</span>
          {tools.isFreeSummon && <span className="ec-badge">召唤</span>}
        </div>
        <Link className="ec-detail-cta" to={detailHref} aria-label={`查看详情 ${activeUnit.zh}`} onClick={(e) => onOpenDetail(entry.familyId, activeUnit.id, detailHref, e)}>
          <span>查看详情</span>
          <Icon name="arrow-right" />
        </Link>
      </div>

      {entry.tiers.length > 1 && (
        <div className="ec-preview-section" data-testid="unit-preview-tiers">
          <h3>系列兵阶</h3>
          <div className="ec-tier-bar" role="group" aria-label="切换兵阶">
            {entry.matchedTiers.map((tier) => (
              <button
                key={tier.unit.id} type="button" className="ec-tier-btn" data-tier-id={tier.unit.id}
                aria-pressed={tier.unit.id === activeUnit.id} onClick={() => { setLocal(EMPTY_LOCAL); onSelectTier(tier.unit.id); }}
              >
                {tier.label}
              </button>
            ))}
          </div>
          {entry.tiers.filter((t) => !t.matched).map((t) => (
            <p key={t.unit.id} className="ec-preview-muted">{`${t.label}档不符合${t.excludedReasons.join('、')}`}</p>
          ))}
        </div>
      )}

      <div className="ec-preview-section">
        <h3>基础属性与造价</h3>
        <div className="ec-preview-note">
          {costInfo.kind === 'free-summon' ? <span>获取：召唤 · 无训练价</span>
            : costInfo.kind === 'missing' ? <span>造价：资料待核</span>
            : costInfo.kind === 'zero' ? <span className="num nw">0 资源</span>
            : <CostView c={activeUnit.cost} />}
        </div>
        <dl className="ec-stat-grid" aria-label="基础属性">
          {stats.map(([label, val]) => (
            <div key={label} className="ec-stat-cell">
              <dt>{label}</dt>
              <dd className="num nw">{val}</dd>
            </div>
          ))}
          <div className="ec-stat-cell">
            <dt>每批 / 训练时间</dt>
            <dd className="ec-stat-wrap">
              <span className="num nw">{`每批 ${batch} 名`}</span>
              <span className="num nw">{trainTimeLabel}</span>
            </dd>
          </div>
        </dl>
      </div>

      <div className="ec-preview-section">
        <h3>训练条件与可用文明</h3>
        {sites?.kind === 'available' ? (
          <>
            <p className="ec-preview-note">{`训练地点 · ${primaryBldgName}`}</p>
            {sites.exceptions?.map((exc) => (
              <p key={`${exc.civ}-${exc.building}`} className="ec-preview-muted">
                {`${exc.civ ? (civByEn(exc.civ)?.zh ?? exc.civ) : ''}另可在${core.buildingById[exc.building]?.zh ?? '资料待核'}训练`}
              </p>
            ))}
            {sites.conditional && (
              <p className="ec-preview-muted">{`须先研究${core.techById[sites.conditional.tech]?.zh ?? '相应科技'}（${core.buildingById[sites.conditional.building]?.zh ?? '资料待核'}）`}</p>
            )}
            {activeAdditional.map((add) => {
              const ownerZh = civByEn(add.civ)?.zh ?? add.civ;
              if (add.building === MONASTERY && add.building !== primaryBldgId) {
                const addSec = validPos(ecoUnit?.timeAt?.[MONASTERY]);
                return (
                  <p key={`${add.civ}-${add.building}`} className="ec-preview-muted">
                    {addSec !== null
                      ? `修道院基础 ${formatProductionNumber(addSec)} 秒，征招不作用于修道院。`
                      : '修道院基础资料待核，征招不作用于修道院。'}
                  </p>
                );
              }
              if (add.building === KREPOST) {
                return (
                  <p key={`${add.civ}-${add.building}`} className="ec-preview-muted">
                    {`${ownerZh}另可在：${core.buildingById[add.building]?.zh ?? '资料待核'}`}
                  </p>
                );
              }
              if (add.building === SETTLEMENT) {
                return (
                  <p key={`${add.civ}-${add.building}`} className="ec-preview-muted">
                    {siteCiv === MAPUCHE_CIV
                      ? '另可在聚落训练，耗时随时代变化。征招不作用于聚落。'
                      : `${ownerZh}另可在聚落训练，耗时随时代变化。征招不作用于聚落。`}
                  </p>
                );
              }
              return (
                <p key={`${add.civ}-${add.building}`} className="ec-preview-muted">
                  {`${ownerZh}另可在：${core.buildingById[add.building]?.zh ?? '资料待核'}`}
                </p>
              );
            })}
          </>
        ) : (
          <p className="ec-preview-note">{`训练地点 · ${cleanBuildingName(activeUnit.bz) || '资料待核'}`}</p>
        )}
        <p className="ec-preview-muted">目录可用不保证当前时代或前置下立即可训。</p>
        <details key={activeUnit.id} className="ec-civ-disclosure ds-disclosure ds-disclosure--inset">
          <summary>
            <span className="ds-disclosure-title">可用文明</span>
            <span className="ds-disclosure-end">
              <span className="num nw">{`${availableCivNames.length} / ${civs.length}`}</span>
              <Icon name="chevron-down" className="ic ds-disclosure-chevron" />
            </span>
          </summary>
          <ul className="ec-civ-list">
            {availableCivNames.map((name) => <li key={name}>{name}</li>)}
          </ul>
        </details>
      </div>

      <div className="ec-preview-section" data-testid="unit-preview-tools">
        <h3>用工具继续</h3>
        {tools.guidanceNote && <p className="ec-preview-note">{tools.guidanceNote}</p>}

        {!tools.isFreeSummon && (
          <div className="ec-tool-controls">
            <div className="ec-tool-field">
              <span className="ec-tool-label">训练文明</span>
              {tools.civLocked ? (
                <span className="ec-tool-locked">{tools.civBadge}</span>
              ) : (
                <CivPicker
                  id="unit-preview-civ" label="训练文明" none="选择文明" allowed={activeUnit.civs}
                  value={tools.effectiveCiv} fixedPopover={isDesktop} onChange={(nextCiv) => patchLocal({ civ: nextCiv, age: '', buildingId: null })}
                />
              )}
            </div>
            <div className="ec-tool-field">
              <span className="ec-tool-label">带入时代</span>
              {tools.ageLocked && tools.effectiveAge !== null ? (
                <span className="ec-tool-locked">{`${AGE_ZH[tools.effectiveAge] ?? tools.effectiveAge} · 已筛选`}</span>
              ) : !tools.effectiveCiv ? (
                <span className="ec-tool-locked">待选文明</span>
              ) : (
                <AgePicker
                  variant="popover" id="unit-preview-age" label="带入时代" value={String(tools.effectiveAge ?? tools.minAge)}
                  options={buildAgeOptions([1, 2, 3, 4], { isDisabled: (age) => age < tools.minAge, disabledNote: '尚未解锁' })}
                  onChange={(nextAge) => patchLocal({ age: nextAge })}
                />
              )}
            </div>
          </div>
        )}

        {tools.treesError && (
          <div className="ec-tool-card" role="alert">
            <p className="ec-preview-note">暂时无法核对工具条件。</p>
            <button type="button" className="ec-retry-btn" onClick={handleRetryTrees}>重新核对</button>
          </div>
        )}

        <div className="ec-tool-cards">
          <div className="ec-tool-card" data-testid="unit-tool-production">
            <div className="ec-tool-card-head"><span className="ec-tool-card-title">{tools.production.trainLimit ? '单次训练' : '持续生产与训练总价'}</span></div>
            {tools.production.ready && tools.production.trainLimit && tools.production.trainTotalHref ? (
              <>
                <p className="ec-preview-muted">
                  同场限 <span className="num nw">{tools.production.trainLimit} 名</span>，阵亡后可再训练。
                </p>
                <div className="ec-preview-badges">
                  <Link className="ec-tool-link" to={tools.production.trainTotalHref} onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.production.trainTotalHref!, e)}>
                    训练总价（<span className="num nw">{tools.production.trainLimit} 名</span>）
                  </Link>
                </div>
              </>
            ) : tools.production.ready && tools.production.productionHref && tools.production.trainTotalHref ? (
              <>
                {tools.production.siteOptions.length >= 2 && tools.production.seconds !== null && (
                  <div className="usp-site-block" data-t="preview-site-block">
                    <div className="usp-site-head">
                      <span className="usp-site-title">持续生产</span>
                      <span className="usp-site-sec num nw" data-t="preview-site-seconds">
                        每批 {formatProductionNumber(tools.production.seconds)} 秒
                      </span>
                    </div>
                    <div className="usp-site-group" role="radiogroup" aria-label="持续生产训练点">
                      {tools.production.siteOptions.map((opt) => {
                        const checked = opt.buildingId === tools.production.buildingId;
                        return (
                          <label key={opt.buildingId} className={`usp-site-option${checked ? ' is-checked' : ''}`}>
                            <input
                              type="radio"
                              className="usp-site-input"
                              name={`preview-site-${radioName}`}
                              value={opt.buildingId}
                              checked={checked}
                              onChange={() => patchLocal({ buildingId: opt.buildingId })}
                            />
                            <span className="usp-site-face">
                              {checked && <Icon name="check" />}
                              <span>{opt.buildingName}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
                <p className="ec-preview-prod-summary">
                  <span>{`${tools.production.isTrial ? `以${tools.production.civZh}试算` : tools.production.civZh} · ${tools.production.ageLabel}`}</span>
                  <span className="num nw">{`1 座${tools.production.buildingName}`}</span>
                  {batch > 1 && <span className="num nw">{`每批 ${batch} 名`}</span>}
                  <span>
                    共 <strong className="num nw">{tools.production.totalVillagers} 名村民</strong>
                  </span>
                </p>
                <div className="ec-preview-badges">
                  <Link className="ec-tool-link" to={tools.production.productionHref} onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.production.productionHref!, e)}>持续生产</Link>
                  <Link className="ec-tool-link" to={tools.production.trainTotalHref} onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.production.trainTotalHref!, e)}>训练总价</Link>
                </div>
              </>
            ) : <p className="ec-preview-muted">{tools.production.note}</p>}
          </div>

          <div className="ec-tool-card" data-testid="unit-tool-simulator">
            <div className="ec-tool-card-head"><span className="ec-tool-card-title">科技模拟器</span></div>
            {tools.simulator.ready && tools.simulator.href ? (
              <Link className="ec-tool-link" to={tools.simulator.href} onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.simulator.href!, e)}>科技模拟器</Link>
            ) : <p className="ec-preview-muted">{tools.simulator.note}</p>}
          </div>

          <div className="ec-tool-card" data-testid="unit-tool-duel">
            <div className="ec-tool-card-head"><span className="ec-tool-card-title">单位 PK</span></div>
            {tools.duel.needsOpponent && (
              <div className="ec-tool-controls">
                <div className="ec-tool-field">
                  <span className="ec-tool-label">对手</span>
                  <UnitPicker
                    id="unit-preview-opp" label="对手" list={allOpponentFamilies} value={oppUnit ?? undefined}
                    onChange={(nextUnit) => patchLocal({ oppId: nextUnit.id, oppCiv: nextUnit.civs.length === 1 ? (nextUnit.civs[0] ?? '') : '' })}
                  />
                </div>
                {oppUnit && (
                  <div className="ec-tool-field">
                    <span className="ec-tool-label">对手文明</span>
                    {oppUnit.civs.length === 1 ? (
                      <span className="ec-tool-locked">{`${civByEn(oppUnit.civs[0] ?? '')?.zh ?? oppUnit.civs[0]} · 专属`}</span>
                    ) : (
                      <CivPicker
                        id="unit-preview-opp-civ" label="对手文明" none="选择对手文明" allowed={oppUnit.civs}
                        value={tools.duel.opponentCiv} fixedPopover={isDesktop} onChange={(nextCiv) => patchLocal({ oppCiv: nextCiv })}
                      />
                    )}
                  </div>
                )}
              </div>
            )}
            {tools.duel.ready && tools.duel.href ? (
              <>
                <p className="ec-preview-note">{tools.duel.title}</p>
                <p className="ec-preview-muted">{tools.duel.subtitle}</p>
                <Link className="ec-tool-link" to={tools.duel.href} onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.duel.href!, e)}>进入单位 PK</Link>
              </>
            ) : <p className="ec-preview-muted">{tools.duel.note}</p>}
          </div>
        </div>
      </div>
      <span className="sr-only" role="status" aria-live="polite" data-t="preview-live-status">
        {liveState.msg}
      </span>
    </EntityPreviewShell>
  );
}
