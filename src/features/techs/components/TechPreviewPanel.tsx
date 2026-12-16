import { useMemo, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, civs, type Core } from '../../../data';
import { AGE_ZH } from '../../../domain/ratings';
import { techTypeMark } from '../../../domain/techDetailView';
import type { Cost, Tech, Trees } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CostView, TechIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { EntityPreviewShell } from '../../../shared/ui/EntityCatalogParts';
import { Icon } from '../../../shared/ui/Icon';
import { NumWrappedText } from '../../../shared/ui/widgets';
import { techReleaseLabel } from './techQuery';
import { evaluateTechPreviewTools } from '../logic/techPreviewTools';

interface TechPreviewPanelProps {
  tech: Tech | null;
  open: boolean;
  isDesktop: boolean;
  core: Core | null;
  trees: Trees | null;
  treesError: boolean;
  panelRef: RefObject<HTMLElement>;
  closeRef: RefObject<HTMLButtonElement>;
  onClose: () => void;
  onOpenDetail: (techId: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onOpenTool: (techId: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>) => void;
  onRetryTrees: () => void;
}

interface LocalTechOverride {
  techId: number | null;
  civ: string;
  age: string;
  checkedPrereqs: number[];
}

function techCostKind(cost: Cost | null | undefined): 'missing' | 'zero' | 'value' {
  if (!cost || typeof cost !== 'object') return 'missing';
  const keys = ['Food', 'Wood', 'Gold', 'Stone'] as const;
  let sum = 0;
  for (const k of keys) {
    if (cost[k] === undefined) continue;
    const v = cost[k]!;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 'missing';
    sum += v;
  }
  return sum === 0 ? 'zero' : 'value';
}

export default function TechPreviewPanel({
  tech,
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
}: TechPreviewPanelProps) {
  const [local, setLocal] = useState<LocalTechOverride>({
    techId: null,
    civ: '',
    age: '',
    checkedPrereqs: [],
  });

  const currentId = tech?.id ?? null;
  const effectiveLocal =
    local.techId === currentId
      ? local
      : { techId: currentId, civ: '', age: '', checkedPrereqs: [] };

  const checkedSet = useMemo(() => new Set(effectiveLocal.checkedPrereqs), [effectiveLocal.checkedPrereqs]);

  const tools = useMemo(() => {
    if (!tech || !core) return null;
    return evaluateTechPreviewTools({
      tech,
      core,
      trees,
      treesError,
      pickedCiv: effectiveLocal.civ,
      pickedAge: effectiveLocal.age,
      checkedPrereqs: checkedSet,
    });
  }, [tech, core, trees, treesError, effectiveLocal.civ, effectiveLocal.age, checkedSet]);

  if (!tech || !core || !tools) return null;

  const mark = techTypeMark(tech.type);
  const release = techReleaseLabel(tech);
  const mainBuildingName = core.buildingById[tech.b]?.zh ?? tech.bz;
  const detailHref = `/tech/${tech.id}`;
  const costKind = techCostKind(tech.cost);
  const validCivNames = [...new Set(tech.civs)]
    .map((en) => civByEn(en)?.zh)
    .filter((zh): zh is string => Boolean(zh));

  const patchLocal = (patch: Partial<Omit<LocalTechOverride, 'techId'>>) => {
    setLocal({ ...effectiveLocal, techId: tech.id, ...patch });
  };

  const togglePrereq = (preId: number, checked: boolean) => {
    const next = new Set(effectiveLocal.checkedPrereqs);
    if (checked) next.add(preId);
    else next.delete(preId);
    patchLocal({ checkedPrereqs: [...next] });
  };

  const headContent = (
    <>
      <TechIcon t={tech} />
      <div className="ec-preview-head-titles">
        <h2 id="tech-preview-title">{tech.zh}</h2>
        <small lang="en">{tech.en}</small>
      </div>
    </>
  );

  return (
    <EntityPreviewShell
      id="tech-preview"
      titleId="tech-preview-title"
      titleText={`速览 ${tech.zh}`}
      open={open}
      isDesktop={isDesktop}
      scrollKey={tech.id}
      panelRef={panelRef}
      closeRef={closeRef}
      onClose={onClose}
      headContent={headContent}
    >
      <div className="ec-preview-top-row">
        <div className="ec-preview-badges">
          <span className="ec-badge">{mark.label}</span>
          <span className="ec-badge nw">{AGE_ZH[tech.age] ?? ''}</span>
          {release && <span className="ec-badge nw">{release}</span>}
          {tools.specialPriceNote && <span className="ec-badge">特殊计价</span>}
        </div>
        <Link
          className="ec-detail-cta"
          to={detailHref}
          aria-label={`查看详情 ${tech.zh}`}
          onClick={(e) => onOpenDetail(String(tech.id), detailHref, e)}
        >
          <span>查看详情</span>
          <Icon name="arrow-right" />
        </Link>
      </div>

      <div className="ec-preview-section">
        <h3>科技效果</h3>
        <p className="ec-preview-note">
          {tech.desc.trim() ? <NumWrappedText text={tech.desc} /> : '暂无结构化效果说明，请查看详情核对。'}
        </p>
        {tools.affectsHref && (
          <Link
            className="ec-preview-sublink"
            to={tools.affectsHref}
            data-testid="tech-preview-affects"
            onClick={(e) => onOpenDetail(String(tech.id), tools.affectsHref!, e)}
          >
            <span>{`查看作用对象（${tools.affectedGroupCount} 组）`}</span>
            <Icon name="arrow-right" />
          </Link>
        )}
      </div>

      <div className="ec-preview-section">
        <h3>目录费用与研究投入</h3>
        <div className="ec-preview-note">
          {costKind === 'missing' ? (
            <span>目录费用：资料待核</span>
          ) : costKind === 'zero' ? (
            <span className="num nw">0 资源</span>
          ) : (
            <CostView c={tech.cost} />
          )}
        </div>
        {tools.specialPriceNote && <p className="ec-preview-muted">{tools.specialPriceNote}</p>}
        <dl className="ec-stat-grid" aria-label="研究基础信息">
          <div className="ec-stat-cell">
            <dt>研究时间</dt>
            <dd className="num nw">
              {typeof tech.rt === 'number' && Number.isFinite(tech.rt) ? `${tech.rt} 秒` : '资料待核'}
            </dd>
          </div>
          <div className="ec-stat-cell">
            <dt>主研究建筑</dt>
            <dd>{mainBuildingName}</dd>
          </div>
        </dl>
        <details key={tech.id} className="ec-civ-disclosure">
          <summary>
            <span>适用文明</span>
            <span className="num nw">{`${validCivNames.length} / ${civs.length}`}</span>
          </summary>
          <ul className="ec-civ-list">
            {validCivNames.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </details>
      </div>

      <div className="ec-preview-section" data-testid="tech-preview-tools">
        <h3>用工具继续</h3>
        {!tools.payoff.supported ? (
          <p className="ec-preview-muted">{tools.payoff.note}</p>
        ) : (
          <>
            <div className="ec-tool-controls">
              <div className="ec-tool-field">
                <span className="ec-tool-label">研究文明</span>
                {tools.payoff.civLocked ? (
                  <span className="ec-tool-locked">{tools.payoff.civBadge}</span>
                ) : (
                  <CivPicker
                    id="tech-preview-civ"
                    label="研究文明"
                    none="默认试算（拜占庭）"
                    allowed={tech.civs}
                    value={effectiveLocal.civ}
                    fixedPopover={isDesktop}
                    onChange={(nextCiv) => patchLocal({ civ: nextCiv, checkedPrereqs: [] })}
                  />
                )}
              </div>
              <div className="ec-tool-field">
                <span className="ec-tool-label">带入时代</span>
                <AgePicker
                  variant="popover"
                  id="tech-preview-age"
                  label="带入时代"
                  value={String(tools.payoff.effectiveAge)}
                  options={buildAgeOptions([1, 2, 3, 4])}
                  onChange={(nextAge) => patchLocal({ age: nextAge, checkedPrereqs: [] })}
                />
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

            <div className="ec-tool-card" data-testid="tech-tool-payoff">
              <div className="ec-tool-card-head">
                <span className="ec-tool-card-title">经济科技收益</span>
              </div>
              {tools.payoff.summary && <p className="ec-preview-note">{tools.payoff.summary}</p>}
              {tools.payoff.prereqs
                .filter((item) => !item.isFree)
                .map((item) => (
                  <label key={item.id} className="ec-check-row">
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => togglePrereq(item.id, e.target.checked)}
                    />
                    <span>{`已研究${item.zh}`}</span>
                  </label>
                ))}
              {tools.payoff.ready && tools.payoff.href ? (
                <Link
                  className="ec-tool-link"
                  to={tools.payoff.href}
                  onClick={(e) => onOpenTool(String(tech.id), tools.payoff.href!, e)}
                >
                  经济科技收益
                </Link>
              ) : (
                <p className="ec-preview-muted">{tools.payoff.note}</p>
              )}
            </div>
          </>
        )}
      </div>
    </EntityPreviewShell>
  );
}
