/* issue 1779：单位详情右栏吸顶权威造价、快速倍乘与实算入口卡片（零导入 RealCost / SimPanel，守住 headingScope364）。 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { encodeTrainTotal } from '../../../domain/trainTotal';
import { unitTrainCount } from '../../../domain/trainBatch';
import type { Civ, Unit, UnitForm } from '../../../domain/types';
import { canPreviewUnitBatch } from '../../../domain/unitBatchPreview';
import type { discountView } from '../../../domain/unitDetailView';
import { Icon } from '../../../shared/ui/Icon';
import { CatalogCostColumn } from './unitDetailParts';
import { UnitBatchPreview } from './UnitBatchPreview';
import { FormAccess } from './UnitForms';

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
  workspace,
  simTabHref,
  openSim,
  siegeHref,
}: UnitCostSidebarCardProps) {
  const [countState, setCountState] = useState<{ unitId: number; count: number }>({ unitId: u.id, count: 1 });
  const count = countState.unitId === u.id ? countState.count : 1;
  const setCount = (next: number) => setCountState({ unitId: u.id, count: next });

  const tc = unitTrainCount(u);
  const effectiveCost = discount.kind === 'price' ? discount.cost : u.cost;
  const cannotTrainForCiv = Boolean(context && !canTrain);
  const showBatch = canPreviewUnitBatch({ isAlternateForm: Boolean(alternate), cannotTrainForCiv, effectiveCost });

  const trainTotalHref =
    context && canTrain
      ? '/production?' +
        encodeTrainTotal({
          civ: context.en,
          age: Math.max(displayAge, routeAge ?? displayAge),
          ageRaw: null,
          techs: [],
          rows: [{ unit: u.id, qty: String(count * tc) }],
        })
      : '/production?mode=train-total';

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
      {showBatch && <UnitBatchPreview effectiveCost={effectiveCost} trainSeconds={u.tt} trainCount={tc} count={count} onCountChange={setCount} />}
      <div className="ud-aside-ctas">
        {simCta}
        <Link className="ds-cta-secondary" data-t="unit-aside-train-total" to={trainTotalHref}>
          训练总价实算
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
