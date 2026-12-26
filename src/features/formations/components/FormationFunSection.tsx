import { Link } from 'react-router-dom';
import type { CivFormationRoute, FormationCatalog, FunFormationCollectionItem } from '../../../domain/civFormations';
import type { FunFormationPreview } from '../../../domain/formationFunDuel';
import type { FunCategoryFilter } from '../../../domain/formationRoute';
import { Icon } from '../../../shared/ui/Icon';
import { FormationFunCollection } from './FormationFunCollection';
import { FormationFunDetailCard } from './FormationFunDetailCard';
import { ErrorFormationState, InvalidRouteState, LoadingFormationState } from './FormationStateCards';

interface FormationFunSectionProps {
  readonly viewKind: 'collection' | 'uncollected' | 'detail';
  readonly activeCivEn: string;
  readonly activeCivZh: string;
  readonly funEntries: readonly FunFormationCollectionItem[];
  readonly catalog: FormationCatalog | null;
  readonly activeFilter: FunCategoryFilter;
  readonly filterInvalid: boolean;
  readonly loading: boolean;
  readonly error: boolean;
  readonly retrying: boolean;
  readonly routeInvalid: boolean;
  readonly allCivRoutes: readonly CivFormationRoute[];
  readonly preview: FunFormationPreview | null;
  readonly previewPending?: boolean;
  readonly sameTopicRoute?: CivFormationRoute;
  readonly rawNParam: string | null;
  readonly onRetry: () => void;
  readonly onSelectFilter: (next: FunCategoryFilter) => void;
  readonly onSelectCard: (item: FunFormationCollectionItem, cardDomId: string, href: string) => void;
  readonly onCommitFieldCount: (nextN: number | null) => void;
  readonly onDraftValidityChange?: (valid: boolean) => void;
  readonly onSelectRecoveryRoute: (routeId: string) => void;
  readonly onRecoverAge: (age: 2 | 3 | 4) => void;
}

/** 协调趣味合集、未收录 46 国兜底态与单国趣味阵地详情（issue 2635）。 */
export function FormationFunSection(props: FormationFunSectionProps) {
  const {
    viewKind, activeCivEn, activeCivZh, funEntries, catalog, activeFilter, filterInvalid,
    loading, error, retrying, routeInvalid, allCivRoutes, preview, previewPending = false, sameTopicRoute, rawNParam,
    onRetry, onSelectFilter, onSelectCard, onCommitFieldCount, onDraftValidityChange,
    onSelectRecoveryRoute, onRecoverAge,
  } = props;

  if (error) {
    return (
      <ErrorFormationState
        civEn={activeCivEn || 'Koreans'}
        civZh={activeCivZh || '趣味玩法'}
        ageLabel="趣味玩法"
        retrying={retrying}
        onRetry={onRetry}
      />
    );
  }

  if (loading && !funEntries.length && viewKind !== 'detail') {
    return <LoadingFormationState civZh={activeCivZh || '趣味玩法合集'} ageLabel="趣味版" retrying={retrying} />;
  }

  if (viewKind === 'collection') {
    return (
      <div className="fm-fun-section" data-testid="fm-fun-collection-view">
        <FormationFunCollection
          items={funEntries}
          catalog={catalog}
          activeFilter={activeFilter}
          filterInvalid={filterInvalid}
          onSelectFilter={onSelectFilter}
          onSelectCard={onSelectCard}
        />
      </div>
    );
  }

  // P2-1：显式路线失配必须优先于未收录空态，避免 ?civ=Franks&mode=fun&route=nonsense 吞掉错误恢复提示。
  if (routeInvalid) {
    return <InvalidRouteState civZh={activeCivZh} routes={allCivRoutes} onSelectRoute={onSelectRecoveryRoute} onSelectAge={onRecoverAge} />;
  }

  if (viewKind === 'uncollected') {
    return (
      <div className="fm-fun-section" data-testid="fm-fun-uncollected-view">
        <section className="fm-fun-empty" role="status" data-testid="fm-fun-uncollected-empty">
          <h2>{activeCivZh}暂未收录趣味玩法</h2>
          <p className="fm-fun-meta">首批已收录 10 国。你可以先查看{activeCivZh}常规阵容，或继续浏览下方合集。</p>
          <Link to={`/formations?civ=${encodeURIComponent(activeCivEn)}`} className="fm-fun-inline-link" data-testid="fm-fun-go-standard">
            <span>查看{activeCivZh}常规阵容</span>
            <Icon name="chevron-right" />
          </Link>
        </section>
        <FormationFunCollection
          items={funEntries}
          catalog={catalog}
          activeFilter={activeFilter}
          filterInvalid={filterInvalid}
          heading="趣味玩法合集（10 套）"
          onSelectFilter={onSelectFilter}
          onSelectCard={onSelectCard}
        />
      </div>
    );
  }

  if (!catalog || !preview) {
    return <LoadingFormationState civZh={activeCivZh} ageLabel="趣味版" retrying={retrying} />;
  }

  return (
    <div className="fm-fun-section" data-testid="fm-fun-detail-view">
      <FormationFunDetailCard
        civ={activeCivEn}
        civZh={activeCivZh}
        preview={preview}
        previewPending={previewPending}
        catalog={catalog}
        sameTopicRoute={sameTopicRoute}
        rawNParam={rawNParam}
        onCommitFieldCount={onCommitFieldCount}
        onDraftValidityChange={onDraftValidityChange}
      />
    </div>
  );
}
