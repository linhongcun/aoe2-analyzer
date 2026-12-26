/** 零重依赖其余 7 类共享供给控件与来源徽标（issue 2621）；仅依赖 React、Icon、productionSupplyTypes 与类型。 */
import type { ReactNode } from 'react';
import {
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX,
  SUPPLY_LIVESTOCK_MAX,
  SUPPLY_TUNTIAN_MAX,
} from '../../../domain/productionSupplyTypes';
import type { GatherRes } from '../../../domain/realCost';
import { Icon } from '../Icon';
import { SupplyBoundedStepper } from './SupplyBoundedStepper';
import '../../styles/supply-controls.css';

const FEITORIA_QUICK = [0, 1, 2, 3, 4] as const;
const CHURCH_OPTIONS: ReadonlyArray<{ readonly res: GatherRes; readonly label: string }> = [
  { res: 'Food', label: '食物' },
  { res: 'Wood', label: '木材' },
  { res: 'Gold', label: '黄金' },
  { res: 'Stone', label: '石料' },
];

export function SupplyOriginOnlyBadge({ testId }: { readonly testId?: string }) {
  return (
    <span className="sc-origin-only-badge" data-testid={testId}>
      仅持续生产生效（不带回阵容推荐）
    </span>
  );
}

export function SupplyMahayanaControl({
  checked,
  disabled = false,
  testId = 'fm-steady-maha',
  label,
  onChange,
}: {
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly label?: ReactNode;
  readonly onChange: (next: boolean) => void;
}) {
  return (
    <label className="sc-check">
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label ?? <>大乘佛教 · 每名村民占 <span className="num nw">0.9 人口</span>。</>}</span>
    </label>
  );
}

export function SupplyChurchAuraControl({
  variant,
  aura,
  disabled = false,
  headerSlot,
  footerSlot,
  fullGridSlot,
  onChangeAura,
}: {
  readonly variant: 'compact' | 'full';
  readonly aura: readonly GatherRes[];
  readonly disabled?: boolean;
  readonly headerSlot?: ReactNode;
  readonly footerSlot?: ReactNode;
  readonly fullGridSlot?: ReactNode;
  readonly onChangeAura: (next: readonly GatherRes[]) => void;
}) {
  const toggleRes = (res: GatherRes) => {
    const next = aura.includes(res)
      ? aura.filter((item) => item !== res)
      : LEDGER_RESOURCE_ORDER.filter((item) => item === res || aura.includes(item));
    onChangeAura(next);
  };

  if (variant === 'full') {
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        {headerSlot}
        <div className="supply-civ-actions ds-wrap">
          <button type="button" className="btn" disabled={disabled} onClick={() => onChangeAura([...LEDGER_RESOURCE_ORDER])}>
            全选 4 项
          </button>
          <button type="button" className="btn" disabled={disabled} onClick={() => onChangeAura([])}>
            清空覆盖
          </button>
        </div>
        {fullGridSlot}
        {footerSlot}
      </section>
    );
  }

  return (
    <div className="fm-supply-group">
      <span className="fm-supply-label">强化教堂光环</span>
      <div className="sc-pills">
        {CHURCH_OPTIONS.map((opt) => {
          const pressed = aura.includes(opt.res);
          return (
            <button
              key={opt.res}
              type="button"
              className={`sc-pill${pressed ? ' is-pressed' : ''}`}
              data-testid={`fm-steady-fc-${opt.res.toLowerCase()}`}
              aria-pressed={pressed}
              disabled={disabled}
              onClick={() => toggleRes(opt.res)}
            >
              {pressed && <Icon name="check" />}
              <span>{opt.label}</span>
            </button>
          );
        })}
        <button type="button" className="sc-inline-btn" disabled={disabled} onClick={() => onChangeAura([...LEDGER_RESOURCE_ORDER])}>
          全选
        </button>
        <button type="button" className="sc-inline-btn" disabled={disabled} onClick={() => onChangeAura([])}>
          清空
        </button>
      </div>
    </div>
  );
}

export function SupplySimpleToggleControl({
  groupLabel,
  checked,
  label,
  testId,
  disabled = false,
  onChange,
}: {
  readonly groupLabel: string;
  readonly checked: boolean;
  readonly label: ReactNode;
  readonly testId: string;
  readonly disabled?: boolean;
  readonly onChange: (next: boolean) => void;
}) {
  return (
    <div className="fm-supply-group">
      <span className="fm-supply-label">{groupLabel}</span>
      <label className="sc-check">
        <input
          type="checkbox"
          data-testid={testId}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{label}</span>
      </label>
    </div>
  );
}

export function SupplyFeitoriaControl({
  variant,
  value,
  disabled = false,
  onChange,
  onDraftErrorChange,
  headerSlot,
  fullBodySlot,
  footerSlot,
}: {
  readonly variant: 'compact' | 'full';
  readonly value: number;
  readonly disabled?: boolean;
  readonly onChange: (next: number) => void;
  readonly onDraftErrorChange?: (key: string, hasError: boolean) => void;
  readonly headerSlot?: ReactNode;
  readonly fullBodySlot?: ReactNode;
  readonly footerSlot?: ReactNode;
}) {
  if (variant === 'full') {
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        {headerSlot}
        {fullBodySlot}
        {footerSlot}
      </section>
    );
  }
  return (
    <div className="fm-supply-group">
      <span className="fm-supply-label">
        大商站（每座占 <span className="num nw">20 人口</span>，已占 <span className="num nw">{value * 20} 人口</span>。）
      </span>
      <div className="sc-seg" role="group" aria-label="大商站快捷座数">
        {FEITORIA_QUICK.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            disabled={disabled}
            onClick={() => onChange(n)}
          >
            <span className="num nw">{n}</span>
          </button>
        ))}
      </div>
      <SupplyBoundedStepper
        label="大商站座数"
        testId="fm-steady-feit-input"
        value={value}
        max={SUPPLY_FEITORIA_MAX}
        decAria="减少大商站"
        incAria="增加大商站"
        disabled={disabled}
        onCommit={onChange}
        onDraftErrorChange={onDraftErrorChange}
      />
    </div>
  );
}

export function SupplyTuntianControl({
  variant,
  checked,
  soldiers,
  disabled = false,
  onToggle,
  onChangeSoldiers,
  onDraftErrorChange,
  extraAction,
  headerSlot,
  toggleLabel,
  fullBodySlot,
  footerSlot,
}: {
  readonly variant: 'compact' | 'full';
  readonly checked: boolean;
  readonly soldiers: number;
  readonly disabled?: boolean;
  readonly onToggle: (next: boolean) => void;
  readonly onChangeSoldiers: (next: number) => void;
  readonly onDraftErrorChange?: (key: string, hasError: boolean) => void;
  readonly extraAction?: ReactNode;
  readonly headerSlot?: ReactNode;
  readonly toggleLabel?: ReactNode;
  readonly fullBodySlot?: ReactNode;
  readonly footerSlot?: ReactNode;
}) {
  if (variant === 'full') {
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        {headerSlot}
        <label className="production-checkbox supply-civ-tech">
          <input
            type="checkbox"
            id="production-supply-tuntian-toggle"
            checked={checked}
            disabled={disabled}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <span>{toggleLabel}</span>
        </label>
        {fullBodySlot}
        {footerSlot}
      </section>
    );
  }
  return (
    <div className="fm-supply-group">
      <span className="fm-supply-label">魏 · 屯田</span>
      <label className="sc-check">
        <input
          type="checkbox"
          data-testid="fm-steady-tuntian"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        <span>屯田</span>
      </label>
      <SupplyBoundedStepper
        label="合资格陆军存量"
        testId="fm-steady-tunt-input"
        value={soldiers}
        max={SUPPLY_TUNTIAN_MAX}
        decAria="减少合资格陆军存量"
        incAria="增加合资格陆军存量"
        disabled={disabled || !checked}
        onCommit={onChangeSoldiers}
        onDraftErrorChange={onDraftErrorChange}
      />
      <div className="sc-tunt-meta">
        <span><span className="num nw">0–{SUPPLY_TUNTIAN_MAX}</span> 名，按填写值计算。</span>
        {extraAction}
      </div>
    </div>
  );
}

export function SupplyGurjaraMillControl({
  variant,
  sheep,
  cows,
  disabled = false,
  onChangeSheep,
  onChangeCows,
  onDraftErrorChange,
  headerSlot,
  fullBodySlot,
  footerSlot,
}: {
  readonly variant: 'compact' | 'full';
  readonly sheep: number;
  readonly cows: number;
  readonly disabled?: boolean;
  readonly onChangeSheep: (next: number) => void;
  readonly onChangeCows: (next: number) => void;
  readonly onDraftErrorChange?: (key: string, hasError: boolean) => void;
  readonly headerSlot?: ReactNode;
  readonly fullBodySlot?: ReactNode;
  readonly footerSlot?: ReactNode;
}) {
  if (variant === 'full') {
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        {headerSlot}
        {fullBodySlot}
        {footerSlot}
      </section>
    );
  }
  return (
    <div className="fm-supply-group">
      <span className="fm-supply-label">磨坊驻扎（各可填 <span className="num nw">0–{SUPPLY_LIVESTOCK_MAX}</span> 头。）</span>
      <div className="sc-dual-stepper">
        <SupplyBoundedStepper
          label="绵羊"
          testId="fm-steady-msheep-input"
          value={sheep}
          max={SUPPLY_LIVESTOCK_MAX}
          decAria="减少绵羊"
          incAria="增加绵羊"
          disabled={disabled}
          onCommit={onChangeSheep}
          onDraftErrorChange={onDraftErrorChange}
        />
        <SupplyBoundedStepper
          label="牛"
          testId="fm-steady-mcow-input"
          value={cows}
          max={SUPPLY_LIVESTOCK_MAX}
          decAria="减少牛"
          incAria="增加牛"
          disabled={disabled}
          onCommit={onChangeCows}
          onDraftErrorChange={onDraftErrorChange}
        />
      </div>
    </div>
  );
}
