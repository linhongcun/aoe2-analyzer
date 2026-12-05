/* issue 1881：单位详情右栏吸顶权威造价、单建筑持续出兵所需村民与持续生产直达卡片（零导入 RealCost / SimPanel，守住 headingScope364）。 */
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import type { Civ, Trees, Unit, UnitForm } from '../../../domain/types';
import type { discountView } from '../../../domain/unitDetailView';
import { computeUnitSustainedPreview } from '../../../domain/unitSustainedPreview';
import { Icon } from '../../../shared/ui/Icon';
import { CatalogCostColumn } from './unitDetailParts';
import { FormAccess } from './UnitForms';
import { UnitSustainedPreview } from './UnitSustainedPreview';
import './unit-sustained-preview.css';

interface UnitCostSidebarCardProps {
  readonly u: Unit;
  readonly owner: Unit;
  readonly alternate: UnitForm | undefined;
  readonly isE: boolean;
  readonly formHref: (id: number) => string;
  readonly discount: ReturnType<typeof discountView>;
  readonly displayAge: number;
  readonly routeAge?: number;
  readonly buildingLabel: string;
  readonly context: Civ | undefined;
  readonly canTrain: boolean;
  readonly core: Core;
  readonly trees: Trees | null;
  readonly treesPending: boolean;
  readonly workspace: boolean;
  readonly simTabHref: string;
  readonly openSim: () => void;
  readonly siegeHref: string | null;
}

export function UnitCostSidebarCard({
  u,
  owner,
  alternate,
  isE,
  formHref,
  discount,
  displayAge,
  routeAge,
  buildingLabel,
  context,
  canTrain,
  core,
  trees,
  treesPending,
  workspace,
  simTabHref,
  openSim,
  siegeHref,
}: UnitCostSidebarCardProps) {
  const sustainedPreview = computeUnitSustainedPreview({
    u,
    core,
    trees,
    treesPending,
    context,
    canTrain,
    isAlternateForm: Boolean(alternate),
    routeAge,
  });

  const productionHref = sustainedPreview?.kind === 'ready' ? sustainedPreview.productionHref : '/production';

  const simCta = (
    <Link
      className="ds-cta-primary"
      data-t="unit-aside-sim"
      to={simTabHref}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        if (workspace) document.getElementById('unit-sim')?.scrollIntoView({ block: 'start' });
        else openSim();
      }}
    >
      打开科技模拟器
    </Link>
  );

  if (alternate) {
    return (
      <div className="ds-card" data-t="unit-aside">
        <FormAccess href={formHref} owner={owner} form={alternate} elite={isE} />
        <div className="ud-aside-ctas">{simCta}</div>
      </div>
    );
  }

  return (
    <div className="ud-cost-col ds-card" data-t="unit-aside">
      <CatalogCostColumn u={u} discount={discount} displayAge={displayAge} buildingLabel={buildingLabel} />
      {sustainedPreview && <UnitSustainedPreview preview={sustainedPreview} />}
      <div className="ud-aside-ctas">
        {simCta}
        <Link className="ds-cta-secondary" data-t="unit-aside-production" to={productionHref}>
          持续生产计算
        </Link>
        {u.id !== 1942 && Boolean(siegeHref) && (
          <nav className="ud-tools" aria-label="本页相关工具">
            <Link className="ud-btn ds-cta-secondary" to={siegeHref!} data-testid="unit-siege-entry">
              <Icon name="hammer" /> 算拆建筑
            </Link>
          </nav>
        )}
      </div>
    </div>
  );
}
