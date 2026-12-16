import { useMemo, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, civs, type Core } from '../../../data';
import { ECO } from '../../../data/eco';
import { entityCivLink } from '../../../domain/civRoute';
import { collapse } from '../../../domain/family';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH } from '../../../domain/ratings';
import { unitTrainCount } from '../../../domain/trainBatch';
import type { Trees, Unit } from '../../../domain/types';
import { trainingSites } from '../../../domain/unitTrainingSites';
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
}

export default function UnitPreviewPanel({
  entry,
  activeUnit,
  open,
  isDesktop,
  core,
  trees,
  treesPending,
  treesError,
  filterCiv,
  filterAge,
  panelRef,
  closeRef,
  onClose,
  onSelectTier,
  onOpenDetail,
  onOpenTool,
  onRetryTrees,
}: UnitPreviewPanelProps) {
  const [local, setLocal] = useState<LocalToolOverride>({
    unitId: null,
    civ: '',
    age: '',
    oppId: null,
    oppCiv: '',
  });

  const currentUnitId = activeUnit?.id ?? null;
  const effectiveLocal = useMemo(
    () => (local.unitId === currentUnitId ? local : { unitId: currentUnitId, civ: '', age: '', oppId: null, oppCiv: '' }),
    [local, currentUnitId],
  );

  const allOpponentFamilies = useMemo(() => (core ? collapse(core.units, core.fam) : []), [core]);

  const tools = useMemo(() => {
    if (!activeUnit || !core) return null;
    return evaluateUnitPreviewTools({
      unit: activeUnit,
      core,
      trees,
      treesPending,
      treesError,
      filterCiv,
      filterAge,
      pickedCiv: effectiveLocal.civ,
      pickedAge: effectiveLocal.age,
      pickedOppId: effectiveLocal.oppId,
      pickedOppCiv: effectiveLocal.oppCiv,
    });
  }, [activeUnit, core, trees, treesPending, treesError, filterCiv, filterAge, effectiveLocal]);

  if (!entry || !activeUnit || !core || !tools) {
    return null;
  }

  const detailCiv = filterCiv && activeUnit.civs.includes(filterCiv)
    ? filterCiv
    : activeUnit.civs.length === 1
      ? activeUnit.civs[0]
      : tools.effectiveCiv || undefined;
  const detailHref = entityCivLink('unit', activeUnit.id, detailCiv);
  const displayAge = unitDisplayAge(activeUnit, tools.effectiveCiv || filterCiv);
  const costInfo = unitBatchCostInfo(activeUnit);
  const batch = unitTrainCount(activeUnit);
  const trainSeconds = ECO.units[activeUnit.id]?.trainTime;
  const sites = trainingSites(activeUnit, tools.effectiveCiv || filterCiv);
  const availableCivNames = activeUnit.civs
    .map((en) => civByEn(en)?.zh)
    .filter((zh): zh is string => Boolean(zh));

  const patchLocal = (patch: Partial<Omit<LocalToolOverride, 'unitId'>>) => {
    setLocal({ ...effectiveLocal, unitId: activeUnit.id, ...patch });
  };

  const headContent = (
    <>
      <UnitIcon u={activeUnit} />
      <div className="ec-preview-head-titles">
        <h2 id="unit-preview-title">{activeUnit.zh}</h2>
        <small lang="en">{activeUnit.en}</small>
      </div>
    </>
  );

  const oppUnit = tools.duel.opponentUnit;
  const oppAllowedCivs = oppUnit ? oppUnit.civs : undefined;

  return (
    <EntityPreviewShell
      id="unit-preview"
      titleId="unit-preview-title"
      titleText={`速览 ${activeUnit.zh}`}
      open={open}
      isDesktop={isDesktop}
      scrollKey={activeUnit.id}
      panelRef={panelRef}
      closeRef={closeRef}
      onClose={onClose}
      headContent={headContent}
    >
      <div className="ec-preview-top-row">
        <div className="ec-preview-badges">
          <span className="ec-badge">{UNIT_TYPE_FULL_ZH[activeUnit.type] ?? activeUnit.type}</span>
          <span className="ec-badge nw">{AGE_ZH[displayAge] ?? ''}</span>
          {tools.isFreeSummon && <span className="ec-badge">召唤</span>}
        </div>
        <Link
          className="ec-detail-cta"
          to={detailHref}
          aria-label={`查看详情 ${activeUnit.zh}`}
          onClick={(e) => onOpenDetail(entry.familyId, activeUnit.id, detailHref, e)}
        >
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
                key={tier.unit.id}
                type="button"
                className="ec-tier-btn"
                data-tier-id={tier.unit.id}
                aria-pressed={tier.unit.id === activeUnit.id}
                onClick={() => onSelectTier(tier.unit.id)}
              >
                {tier.label}
              </button>
            ))}
          </div>
          {entry.tiers
            .filter((tier) => !tier.matched)
            .map((tier) => (
              <p key={tier.unit.id} className="ec-preview-muted">
                {`${tier.label}档不符合${tier.excludedReasons.join('、')}`}
              </p>
            ))}
        </div>
      )}

      <div className="ec-preview-section">
        <h3>基础属性与造价</h3>
        <div className="ec-preview-note">
          {costInfo.kind === 'free-summon' ? (
            <span>获取：召唤 · 无训练价</span>
          ) : costInfo.kind === 'missing' ? (
            <span>造价：资料待核</span>
          ) : costInfo.kind === 'zero' ? (
            <span className="num nw">0 资源</span>
          ) : (
            <CostView c={activeUnit.cost} />
          )}
        </div>
        <dl className="ec-stat-grid" aria-label="基础属性">
          <div className="ec-stat-cell">
            <dt>生命</dt>
            <dd className="num nw">{formatHp(activeUnit.hp)}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>攻击</dt>
            <dd className="num nw">{activeUnit.atk}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>近战护甲</dt>
            <dd className="num nw">{formatCatalogStat(activeUnit.ma)}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>穿刺护甲</dt>
            <dd className="num nw">{formatCatalogStat(activeUnit.pa)}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>射程</dt>
            <dd className="num nw">{activeUnit.rng}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>每批 / 训练时间</dt>
            <dd className="ec-stat-wrap">
              <span className="num nw">{`每批 ${batch} 名`}</span>
              <span className="num nw">
                {typeof trainSeconds === 'number' && Number.isFinite(trainSeconds) && trainSeconds > 0
                  ? `训练 ${trainSeconds} 秒`
                  : '资料待核'}
              </span>
            </dd>
          </div>
        </dl>
      </div>

      <div className="ec-preview-section">
        <h3>训练条件与可用文明</h3>
        {sites?.kind === 'available' ? (
          <>
            <p className="ec-preview-note">
              {`训练地点 · ${core.buildingById[sites.primary.building]?.zh ?? activeUnit.bz ?? '资料待核'}`}
            </p>
            {sites.exceptions?.map((exc) => (
              <p key={`${exc.civ}-${exc.building}`} className="ec-preview-muted">
                {`${exc.civ ? (civByEn(exc.civ)?.zh ?? exc.civ) : ''}另可在${core.buildingById[exc.building]?.zh ?? '资料待核'}训练`}
              </p>
            ))}
            {sites.conditional && (
              <p className="ec-preview-muted">
                {`须先研究${core.techById[sites.conditional.tech]?.zh ?? '相应科技'}（${core.buildingById[sites.conditional.building]?.zh ?? '资料待核'}）`}
              </p>
            )}
          </>
        ) : (
          <p className="ec-preview-note">{`训练地点 · ${activeUnit.bz || '资料待核'}`}</p>
        )}
        <p className="ec-preview-muted">目录可用不保证当前时代或前置下立即可训。</p>
        <details key={activeUnit.id} className="ec-civ-disclosure">
          <summary>
            <span>可用文明</span>
            <span className="num nw">{`${availableCivNames.length} / ${civs.length}`}</span>
          </summary>
          <ul className="ec-civ-list">
            {availableCivNames.map((name) => (
              <li key={name}>{name}</li>
            ))}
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
                  id="unit-preview-civ"
                  label="训练文明"
                  none="选择文明"
                  allowed={activeUnit.civs}
                  value={tools.effectiveCiv}
                  fixedPopover={isDesktop}
                  onChange={(nextCiv) => patchLocal({ civ: nextCiv, age: '' })}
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
                  variant="popover"
                  id="unit-preview-age"
                  label="带入时代"
                  value={String(tools.effectiveAge ?? tools.minAge)}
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
            <button type="button" className="ec-retry-btn" onClick={onRetryTrees}>
              重新核对
            </button>
          </div>
        )}

        <div className="ec-tool-cards">
          <div className="ec-tool-card" data-testid="unit-tool-production">
            <div className="ec-tool-card-head">
              <span className="ec-tool-card-title">持续生产与训练总价</span>
            </div>
            {tools.production.ready && tools.production.productionHref && tools.production.trainTotalHref ? (
              <>
                <p className="ec-preview-muted">{tools.production.summary}</p>
                <div className="ec-preview-badges">
                  <Link
                    className="ec-tool-link"
                    to={tools.production.productionHref}
                    onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.production.productionHref!, e)}
                  >
                    持续生产
                  </Link>
                  <Link
                    className="ec-tool-link"
                    to={tools.production.trainTotalHref}
                    onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.production.trainTotalHref!, e)}
                  >
                    训练总价
                  </Link>
                </div>
              </>
            ) : (
              <p className="ec-preview-muted">{tools.production.note}</p>
            )}
          </div>

          <div className="ec-tool-card" data-testid="unit-tool-simulator">
            <div className="ec-tool-card-head">
              <span className="ec-tool-card-title">科技模拟器</span>
            </div>
            {tools.simulator.ready && tools.simulator.href ? (
              <Link
                className="ec-tool-link"
                to={tools.simulator.href}
                onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.simulator.href!, e)}
              >
                科技模拟器
              </Link>
            ) : (
              <p className="ec-preview-muted">{tools.simulator.note}</p>
            )}
          </div>

          <div className="ec-tool-card" data-testid="unit-tool-duel">
            <div className="ec-tool-card-head">
              <span className="ec-tool-card-title">单位 PK</span>
            </div>
            {tools.duel.needsOpponent && (
              <div className="ec-tool-controls">
                <div className="ec-tool-field">
                  <span className="ec-tool-label">对手</span>
                  <UnitPicker
                    id="unit-preview-opp"
                    label="对手"
                    list={allOpponentFamilies}
                    value={oppUnit ?? undefined}
                    onChange={(nextUnit) =>
                      patchLocal({
                        oppId: nextUnit.id,
                        oppCiv: nextUnit.civs.length === 1 ? (nextUnit.civs[0] ?? '') : '',
                      })
                    }
                  />
                </div>
                {oppUnit && (
                  <div className="ec-tool-field">
                    <span className="ec-tool-label">对手文明</span>
                    {oppUnit.civs.length === 1 ? (
                      <span className="ec-tool-locked">{`${civByEn(oppUnit.civs[0] ?? '')?.zh ?? oppUnit.civs[0]} · 专属`}</span>
                    ) : (
                      <CivPicker
                        id="unit-preview-opp-civ"
                        label="对手文明"
                        none="选择对手文明"
                        allowed={oppAllowedCivs}
                        value={tools.duel.opponentCiv}
                        fixedPopover={isDesktop}
                        onChange={(nextCiv) => patchLocal({ oppCiv: nextCiv })}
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
                <Link
                  className="ec-tool-link"
                  to={tools.duel.href}
                  onClick={(e) => onOpenTool(entry.familyId, activeUnit.id, tools.duel.href!, e)}
                >
                  进入单位 PK
                </Link>
              </>
            ) : (
              <p className="ec-preview-muted">{tools.duel.note}</p>
            )}
          </div>
        </div>
      </div>
    </EntityPreviewShell>
  );
}
