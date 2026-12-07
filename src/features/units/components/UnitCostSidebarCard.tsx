/* issue 1881：单位详情右栏吸顶权威造价、单建筑持续出兵所需村民与持续生产直达卡片（零导入 RealCost / SimPanel，守住 headingScope364）。 */
import { Link } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import type { Civ, Trees, Unit, UnitForm } from '../../../domain/types';
import type { discountView } from '../../../domain/unitDetailView';
import { computeUnitSustainedPreview } from '../../../domain/unitSustainedPreview';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { focusUnitElementAfterRender, openUnitCivFrom } from '../unitCivGuide';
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
  readonly setCiv: (en: string) => void;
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
  setCiv,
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
  const defaultProductionCiv = sustainedPreview?.kind === 'ready' && sustainedPreview.mode === 'generic' ? sustainedPreview.defaultProductionCiv : null;
  const blocked = Boolean(context && !canTrain);
  const isSingleCiv = u.civs.length === 1;
  const ownerCiv = isSingleCiv ? u.civs[0] : undefined;
  const ownerCivZh = ownerCiv ? (civByEn(ownerCiv)?.zh ?? '归属文明') : '归属文明';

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
        <div className="ud-aside-ctas ds-stack-md">{simCta}</div>
      </div>
    );
  }

  return (
    <div className="ud-cost-col ds-card" data-t="unit-aside">
      <CatalogCostColumn u={u} discount={discount} displayAge={displayAge} buildingLabel={buildingLabel} />
      {sustainedPreview && <UnitSustainedPreview preview={sustainedPreview} />}
      <div className="ud-aside-ctas ds-stack-md">
        {simCta}
        {blocked && context ? (
          <div className="ud-prod-blocked ds-subcard ds-grid-sm" data-t="unit-aside-production-blocked">
            <p className="ud-prod-blocked-text ds-row">
              <Icon name="triangle-alert" />
              <span>
                {context.zh}无法训练{u.zh}，<span className="nw">无法带入持续生产。</span>
              </span>
            </p>
            <button
              type="button"
              className="ud-btn"
              data-t="unit-aside-production-fix"
              onClick={(event) => {
                if (isSingleCiv) {
                  if (ownerCiv) {
                    setCiv(ownerCiv);
                    focusUnitElementAfterRender('unit-aside-production');
                  }
                } else {
                  openUnitCivFrom('unit-aside-production', event.currentTarget);
                }
              }}
            >
              {isSingleCiv ? `切回${ownerCivZh}` : '切换可用文明'}
            </button>
            <Link className="ud-prod-bare" data-t="unit-aside-production-bare" to="/production">
              不带单位，直接打开持续生产
            </Link>
          </div>
        ) : (
          <>
            <Link
              id="unit-aside-production"
              className="ds-cta-secondary"
              data-t="unit-aside-production"
              aria-describedby={defaultProductionCiv ? 'unit-aside-production-default' : undefined}
              to={productionHref}
            >
              持续生产计算
            </Link>
            {defaultProductionCiv && (
              <p id="unit-aside-production-default" className="ud-prod-default ds-text2-xs" data-t="unit-aside-production-default">
                未选文明，
                <span className="nw">
                  默认按
                  <span className="ud-prod-default-civ ds-inline-sm">
                    <CivIcon c={defaultProductionCiv} alt="" />
                    {defaultProductionCiv.zh}
                  </span>
                  带入；
                </span>
                <span className="nw">进入后可改选。</span>
              </p>
            )}
          </>
        )}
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
