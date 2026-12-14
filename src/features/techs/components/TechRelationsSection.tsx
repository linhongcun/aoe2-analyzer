import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { Tech } from '../../../domain/types';
import { BuildingIcon, TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { buildSiblingTechHref } from '../logic/techDetailQuery';
import type { TechRelationsModel } from '../logic/techResearchEngine';

export interface TechRelationsSectionProps {
  readonly tech: Tech;
  readonly selectedCiv: string;
  readonly selectedAge: number | null;
  readonly relations: TechRelationsModel | null;
  readonly pending: boolean;
  readonly error: boolean;
  readonly onRetry: () => void;
}

export function TechRelationsSection({ tech, selectedCiv, selectedAge, relations, pending, error, onRetry }: TechRelationsSectionProps) {
  const civZh = selectedCiv ? (civByEn(selectedCiv)?.zh ?? selectedCiv) : null;

  return (
    <section className="td-section ds-panel" id="tech-links" aria-label="研究关系">
      <div className="td-section-head">
        <h2 tabIndex={-1}>研究关系</h2>
        {civZh && <span className="td-kicker">{`已按 ${civZh} 过滤分支`}</span>}
      </div>

      {pending ? (
        <p className="td-kicker" role="status">
          正在读取研究条件…
        </p>
      ) : error ? (
        <div className="td-state-box ds-subcard" role="alert">
          <p>研究条件加载失败，无法解析研究关系。</p>
          <button type="button" className="ds-cta-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      ) : !relations || !relations.hasNode ? (
        <p className="td-kicker" data-t="relations-unverified">
          资料待核
        </p>
      ) : (
        <div className="td-rel-grid">
          <div className="td-rel-col ds-subcard" data-t="relations-prereqs">
            <h3>直接条件</h3>
            {relations.isMultiChoice && (
              <p className="td-kicker">
                {'以下 '}
                <span className="num nw">{`${relations.directPrereqs.length} 项`}</span>
                {'满足 '}
                <span className="num nw">{`${relations.directNeededCount} 项`}</span>
              </p>
            )}
            {relations.directPrereqs.length === 0 ? (
              <p className="td-kicker">无额外前置研究</p>
            ) : (
              <ul className="td-rel-list">
                {relations.directPrereqs.map((item) => (
                  <li key={`${item.kind}-${item.id}`} className="td-rel-item">
                    {item.tech ? (
                      <Link className="td-rel-tech-link" to={buildSiblingTechHref(item.tech.id, selectedCiv, selectedAge)}>
                        <TechIcon t={item.tech} />
                        <span>{item.label}</span>
                        {item.kind === 'age' && <span className="td-badge">时代</span>}
                      </Link>
                    ) : (
                      <div className="td-rel-auto">
                        <span className="td-rel-auto-title">{item.label}</span>
                        {item.detail && <span className="td-kicker">{item.detail}</span>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="td-rel-places">
              <h4>研究地点</h4>
              <div className="td-rel-place-list">
                {relations.primaryBuilding ? (
                  <Link
                    className="td-rel-building-link"
                    to={
                      selectedCiv && relations.primaryBuilding.civs.includes(selectedCiv)
                        ? `/building/${relations.primaryBuilding.id}?civ=${encodeURIComponent(selectedCiv)}`
                        : `/building/${relations.primaryBuilding.id}`
                    }
                  >
                    <BuildingIcon b={relations.primaryBuilding} />
                    <span>{relations.primaryBuilding.zh}</span>
                  </Link>
                ) : (
                  <span className="td-kicker">{tech.bz}</span>
                )}
                {relations.civBuildings.map((alt) => (
                  <Link key={alt.id} className="td-rel-building-link" to={`/building/${alt.id}?civ=${encodeURIComponent(selectedCiv)}`}>
                    <BuildingIcon b={alt} />
                    <span>{`${civZh ?? ''}研究地点 ${alt.zh}`}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className="td-rel-col ds-subcard" data-t="relations-followups">
            <h3>直接后续</h3>
            {relations.directFollowups.length === 0 ? (
              <p className="td-kicker" data-t="no-direct-followups">
                未列直接后续研究
              </p>
            ) : (
              <ul className="td-rel-list">
                {relations.directFollowups.map((item) => (
                  <li key={item.tech.id} className="td-rel-item">
                    <Link className="td-rel-tech-link" to={buildSiblingTechHref(item.tech.id, selectedCiv, selectedAge)}>
                      <TechIcon t={item.tech} />
                      <span>{item.tech.zh}</span>
                      <span className="td-badge">{item.required ? '必需本项' : '本项为候选条件'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="td-catalog-links ds-subcard" data-t="catalog-links">
        <div className="td-catalog-links-head">
          <h3>目录关联</h3>
          <span className="td-kicker">目录顺序不代表研究要求</span>
        </div>
        <div className="td-catalog-links-body">
          <div className="td-catalog-links-row">
            <span className="td-catalog-links-lab">前一项</span>
            {relations?.catalogPrevious ? (
              <Link className="td-rel-tech-link" to={buildSiblingTechHref(relations.catalogPrevious.id, selectedCiv, selectedAge)}>
                <TechIcon t={relations.catalogPrevious} />
                <span>{relations.catalogPrevious.zh}</span>
              </Link>
            ) : (
              <span className="td-kicker">无目录前项</span>
            )}
          </div>
          <div className="td-catalog-links-row">
            <span className="td-catalog-links-lab">后一项</span>
            {relations && relations.catalogNext.length > 0 ? (
              <div className="td-catalog-next-list">
                {relations.catalogNext.map((item) => (
                  <Link key={item.id} className="td-rel-tech-link" to={buildSiblingTechHref(item.id, selectedCiv, selectedAge)}>
                    <TechIcon t={item} />
                    <span>{item.zh}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <span className="td-kicker">无目录后项</span>
            )}
          </div>
        </div>
        {relations?.preIsCatalogOnly && relations.catalogPrevious && (
          <p className="td-kicker td-pre-mismatch" data-t="catalog-pre-not-req">
            <Icon name="info" />
            <span>{`${relations.catalogPrevious.zh}是目录前一项，研究${tech.zh}不要求先研究${relations.catalogPrevious.zh}。`}</span>
          </p>
        )}
      </div>
    </section>
  );
}
