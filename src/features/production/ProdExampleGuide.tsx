import type { ReactNode } from 'react';
import type { ArmyCostConfig } from '../../domain/armyCostConfig';
import type { ArmyCostResult } from '../../domain/armyCost';
import type { ProductionContext } from '../../domain/production';
import type { TrainTotalConfig } from '../../domain/trainTotal';
import { Icon } from '../../shared/ui/Icon';
import './prodExampleGuide.css';

export const TRAIN_TOTAL_EXAMPLE_CONFIG: TrainTotalConfig = {
  civ: 'Franks',
  age: 3,
  ageRaw: null,
  techs: [],
  rows: [
    { unit: 38, qty: '10' },
    { unit: 358, qty: '10' },
  ],
};

export const ARMY_COST_EXAMPLE_CONFIG: ArmyCostConfig = {
  civ: 'Franks',
  age: '4',
  rows: [{ unit: 569, qty: '10' }],
  done: [],
  targets: [],
};

export const TRAIN_TOTAL_EXAMPLE_PROMPT = '还没有训练行。点上方「添加兵种」自建，或先载入常见组合试算：';
export const ARMY_COST_EXAMPLE_PROMPT = '还没有兵种。点下方「添加兵种」自建，或载入含升级账本的示例试算：';

export function canShowArmyCostExample(
  config: ArmyCostConfig,
  context: ProductionContext | null,
  dataChanged: boolean,
  picker: number | null,
  result: ArmyCostResult | null,
): boolean {
  return (
    config.rows.length === 0 && config.targets.length === 0 && Boolean(context) && !dataChanged && picker === null && (!result || result.blocked.length === 0)
  );
}

export function ProdExampleGuide({ prompt, testId, onApply, children }: { prompt: string; testId: string; onApply: () => void; children: ReactNode }) {
  return (
    <div className="prod-example-guide">
      <p className="prod-example-guide-text ds-text2-sm">{prompt}</p>
      <button type="button" className="prod-example-chip ds-surface ds-row" data-testid={testId} onClick={onApply}>
        <Icon name="sparkles" />
        <span>{children}</span>
      </button>
    </div>
  );
}
