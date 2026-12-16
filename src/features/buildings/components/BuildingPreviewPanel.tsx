import { useMemo, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, civs, type Core } from '../../../data';
import { buildingHasAttack, buildingIdentityMark } from '../../../domain/buildingDetailView';
import { BUILDING_TYPE_ZH } from '../../../domain/buildings';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH } from '../../../domain/ratings';
import type { Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { BuildingIcon, CostView } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { EntityPreviewShell } from '../../../shared/ui/EntityCatalogParts';
import { Icon } from '../../../shared/ui/Icon';
import type { BuildingCatalogEntry } from '../logic/buildingCatalog';
import { evaluateBuildingPreviewTools, type TownCenterChoice } from '../logic/buildingPreviewTools';

interface BuildingPreviewPanelProps {
  entry: BuildingCatalogEntry | null;
  open: boolean;
  isDesktop: boolean;
  core: Core | null;
  trees: Trees | null;
  treesError: boolean;
  panelRef: RefObject<HTMLElement>;
  closeRef: RefObject<HTMLButtonElement>;
  onClose: () => void;
  onOpenDetail: (buildingId: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onOpenTool: (buildingId: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onRetryTrees: () => void;
}

interface LocalBuildingOverride {
  buildingId: number | null;
  civ: string;
  age: string;
  tcChoice: TownCenterChoice;
}

export default function BuildingPreviewPanel({
  entry,
  open,
  isDesktop,
  core,
  trees,
  treesError,
  panelRef,
  closeRef,
  onClose,
  onOpenDetail,
  onOpenTool,
  onRetryTrees,
}: BuildingPreviewPanelProps) {
  const [local, setLocal] = useState<LocalBuildingOverride>({
    buildingId: null,
    civ: '',
    age: '',
    tcChoice: null,
  });

  const currentId = entry?.b.id ?? null;
  const effectiveLocal = useMemo(
    () => (local.buildingId === currentId ? local : { buildingId: currentId, civ: '', age: '', tcChoice: null }),
    [local, currentId],
  );

  const tools = useMemo(() => {
    if (!entry || !core) return null;
    return evaluateBuildingPreviewTools({
      entry,
      core,
      trees,
      treesError,
      pickedCiv: effectiveLocal.civ,
      pickedAge: effectiveLocal.age,
      tcChoice: effectiveLocal.tcChoice,
    });
  }, [entry, core, trees, treesError, effectiveLocal]);

  if (!entry || !core || !tools) return null;

  const { b } = entry;
  const mark = buildingIdentityMark(b.id);
  const detailHref = tools.effectiveCiv
    ? `/building/${b.id}?civ=${encodeURIComponent(tools.effectiveCiv)}`
    : `/building/${b.id}`;
  const hasAtk = buildingHasAttack(b);
  const buildableCivNames = b.civs.map((en) => civByEn(en)?.zh).filter((zh): zh is string => Boolean(zh));

  const patchLocal = (patch: Partial<Omit<LocalBuildingOverride, 'buildingId'>>) => {
    setLocal({ ...effectiveLocal, buildingId: b.id, ...patch });
  };

  const headContent = (
    <>
      <BuildingIcon b={b} />
      <div className="ec-preview-head-titles">
        <h2 id="building-preview-title">{b.zh}</h2>
        <small lang="en">{b.en}</small>
      </div>
    </>
  );

  return (
    <EntityPreviewShell
      id="building-preview"
      titleId="building-preview-title"
      titleText={`速览 ${b.zh}`}
      open={open}
      isDesktop={isDesktop}
      scrollKey={b.id}
      panelRef={panelRef}
      closeRef={closeRef}
      onClose={onClose}
      headContent={headContent}
    >
      <div className="ec-preview-top-row">
        <div className="ec-preview-badges">
          <span className="ec-badge">{BUILDING_TYPE_ZH[b.type]}</span>
          <span className="ec-badge nw">{AGE_ZH[b.age] ?? ''}</span>
          {mark && <span className="ec-badge">{mark}</span>}
        </div>
        <Link
          className="ec-detail-cta"
          to={detailHref}
          aria-label={`查看详情 ${b.zh}`}
          onClick={(e) => onOpenDetail(entry.id, detailHref, e)}
        >
          <span>查看详情</span>
          <Icon name="arrow-right" />
        </Link>
      </div>

      <div className="ec-preview-section">
        <h3>基础造价与属性</h3>
        <div className="ec-preview-note">
          <CostView c={b.cost} />
        </div>
        <dl className="ec-stat-grid" aria-label="建筑基础属性">
          <div className="ec-stat-cell">
            <dt>面板工期</dt>
            <dd className="num nw">{`${b.bt} 秒`}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>生命</dt>
            <dd className="num nw">{formatHp(b.hp)}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>近战护甲</dt>
            <dd className="num nw">{b.ma}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>穿刺护甲</dt>
            <dd className="num nw">{b.pa}</dd>
          </div>
          <div className="ec-stat-cell">
            <dt>驻扎</dt>
            <dd className="num nw">{b.gar}</dd>
          </div>
          {hasAtk && (
            <div className="ec-stat-cell">
              <dt>攻击 / 射程</dt>
              <dd className="num nw">{`${b.atk} / ${b.rng}`}</dd>
            </div>
          )}
        </dl>
        <details key={b.id} className="ec-civ-disclosure">
          <summary>
            <span>可建文明</span>
            <span className="num nw">{`${buildableCivNames.length} / ${civs.length}`}</span>
          </summary>
          <ul className="ec-civ-list">
            {buildableCivNames.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </details>
      </div>

      <div className="ec-preview-section" data-testid="building-preview-rosters">
        <h3>可生产与研究</h3>
        <div className="ec-tool-card">
          <div className="ec-tool-card-head">
            <span className="ec-tool-card-title">{tools.productionRoster.title}</span>
            {tools.productionRoster.allHref && (
              <Link
                className="ec-preview-sublink"
                to={tools.productionRoster.allHref}
                onClick={(e) => onOpenDetail(entry.id, tools.productionRoster.allHref!, e)}
              >
                全部生产
              </Link>
            )}
          </div>
          <p className="ec-preview-muted">
            {tools.productionRoster.namesText || tools.productionRoster.emptyText}
          </p>
        </div>
        <div className="ec-tool-card">
          <div className="ec-tool-card-head">
            <span className="ec-tool-card-title">{tools.researchRoster.title}</span>
            {tools.researchRoster.allHref && (
              <Link
                className="ec-preview-sublink"
                to={tools.researchRoster.allHref}
                onClick={(e) => onOpenDetail(entry.id, tools.researchRoster.allHref!, e)}
              >
                全部研究
              </Link>
            )}
          </div>
          <p className="ec-preview-muted">
            {tools.researchRoster.namesText || tools.researchRoster.emptyText}
          </p>
        </div>
        {tools.productionRoster.showUncheckedNote && (
          <p className="ec-preview-muted">名单未判定时代和前置条件。</p>
        )}
      </div>

      <div className="ec-preview-section" data-testid="building-preview-tools">
        <h3>用工具继续</h3>
        {tools.guidanceNote && <p className="ec-preview-note">{tools.guidanceNote}</p>}

        <div className="ec-tool-controls">
          <div className="ec-tool-field">
            <span className="ec-tool-label">建造文明</span>
            {tools.civLocked ? (
              <span className="ec-tool-locked">{tools.civBadge}</span>
            ) : (
              <CivPicker
                id="building-preview-civ"
                label="建造文明"
                none="选择文明"
                allowed={b.civs}
                value={tools.effectiveCiv}
                fixedPopover={isDesktop}
                onChange={(nextCiv) => patchLocal({ civ: nextCiv, age: '', tcChoice: null })}
              />
            )}
          </div>
          <div className="ec-tool-field">
            <span className="ec-tool-label">带入时代</span>
            {!tools.effectiveCiv ? (
              <span className="ec-tool-locked">待选文明</span>
            ) : (
              <AgePicker
                variant="popover"
                id="building-preview-age"
                label="带入时代"
                value={String(tools.effectiveAge)}
                options={buildAgeOptions([1, 2, 3, 4])}
                onChange={(nextAge) => patchLocal({ age: nextAge })}
              />
            )}
          </div>
        </div>

        {treesError && (
          <div className="ec-tool-card" role="alert">
            <p className="ec-preview-note">暂时无法核对工具条件。</p>
            <button type="button" className="ec-retry-btn" onClick={onRetryTrees}>
              重新核对
            </button>
          </div>
        )}

        <div className="ec-tool-cards">
          <div className="ec-tool-card" data-testid="building-tool-construction">
            <div className="ec-tool-card-head">
              <span className="ec-tool-card-title">比较多人施工</span>
            </div>
            {tools.construction.needsTcChoice && (
              <div className="ec-tc-choice" role="group" aria-label="城镇中心建造类型">
                <button
                  type="button"
                  aria-pressed={effectiveLocal.tcChoice === 'first'}
                  onClick={() => patchLocal({ tcChoice: 'first' })}
                >
                  首座
                </button>
                <button
                  type="button"
                  aria-pressed={effectiveLocal.tcChoice === 'extra'}
                  onClick={() => patchLocal({ tcChoice: 'extra' })}
                >
                  额外一座
                </button>
              </div>
            )}
            {tools.construction.ready && tools.construction.href ? (
              <>
                <p className="ec-preview-muted">{tools.construction.summary}</p>
                <Link
                  className="ec-tool-link"
                  to={tools.construction.href}
                  onClick={(e) => onOpenTool(entry.id, tools.construction.href!, e)}
                >
                  比较多人施工
                </Link>
              </>
            ) : (
              <p className="ec-preview-muted">{tools.construction.note}</p>
            )}
          </div>

          <div className="ec-tool-card" data-testid="building-tool-simulator">
            <div className="ec-tool-card-head">
              <span className="ec-tool-card-title">建筑模拟器</span>
            </div>
            <Link
              className="ec-tool-link"
              to={tools.simulatorHref}
              onClick={(e) => onOpenTool(entry.id, tools.simulatorHref, e)}
            >
              建筑模拟器
            </Link>
          </div>

          {tools.siege.supported && tools.siege.href && (
            <div className="ec-tool-card" data-testid="building-tool-siege">
              <div className="ec-tool-card-head">
                <span className="ec-tool-card-title">攻城拆建筑</span>
              </div>
              <p className="ec-preview-muted">{tools.siege.summary}</p>
              <Link
                className="ec-tool-link"
                to={tools.siege.href}
                onClick={(e) => onOpenTool(entry.id, tools.siege.href!, e)}
              >
                攻城拆建筑
              </Link>
            </div>
          )}

          {tools.healing.supported && (
            <div className="ec-tool-card" data-testid="building-tool-healing">
              <div className="ec-tool-card-head">
                <span className="ec-tool-card-title">计算驻军回血</span>
              </div>
              {tools.healing.ready && tools.healing.href ? (
                <>
                  <p className="ec-preview-muted">{tools.healing.summary}</p>
                  <Link
                    className="ec-tool-link"
                    to={tools.healing.href}
                    onClick={(e) => onOpenTool(entry.id, tools.healing.href!, e)}
                  >
                    计算驻军回血
                  </Link>
                </>
              ) : (
                <p className="ec-preview-muted">{tools.healing.note}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </EntityPreviewShell>
  );
}
