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
  className = 'sc-check',
  iconSlot,
  label,
  onChange,
}: {
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly className?: string;
  readonly iconSlot?: ReactNode;
  readonly label?: ReactNode;
  readonly onChange: (next: boolean) => void;
}) {
  return (
    <label className={className}>
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {iconSlot}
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
  fullResLabels,
  renderFullIcon,
  fullMulText,
  onChangeAura,
}: {
  readonly variant: 'compact' | 'full';
  readonly aura: readonly GatherRes[];
  readonly disabled?: boolean;
  readonly headerSlot?: ReactNode;
  readonly footerSlot?: ReactNode;
  readonly fullResLabels?: Readonly<Record<string, string>>;
  readonly renderFullIcon?: (res: GatherRes) => ReactNode;
  readonly fullMulText?: string;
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
        <div className="church-aura-grid ds-grid-2" role="group" aria-label="强化教堂光环覆盖资源">
          {LEDGER_RESOURCE_ORDER.map((res) => {
            const checked = aura.includes(res);
            const name = fullResLabels?.[res] ?? CHURCH_OPTIONS.find((o) => o.res === res)?.label ?? res;
            return (
              <label key={res} className={`ds-subcard ds-row church-aura-tile${checked ? ' is-checked' : ''}`}>
                <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggleRes(res)} />
                {renderFullIcon?.(res)}
                <span className="church-aura-tile-body ds-stack-md">
                  <strong>{name}村民</strong>
                  <small>
                    {checked && fullMulText ? (
                      <>
                        已覆盖 · <span className="num nw">×{fullMulText}</span>
                      </>
                    ) : checked ? (
                      '已覆盖'
                    ) : (
                      '未覆盖 · 基础速率'
                    )}
                  </small>
                </span>
              </label>
            );
          })}
        </div>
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
  variant = 'compact',
  groupLabel,
  checked,
  label,
  testId,
  className,
  disabled = false,
  onChange,
}: {
  readonly variant?: 'compact' | 'full';
  readonly groupLabel?: string;
  readonly checked: boolean;
  readonly label: ReactNode;
  readonly testId?: string;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly onChange: (next: boolean) => void;
}) {
  const control = (
    <label className={className ?? (variant === 'full' ? 'production-checkbox supply-civ-tech' : 'sc-check')}>
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
  if (variant === 'full') return control;
  return (
    <div className="fm-supply-group">
      {groupLabel && <span className="fm-supply-label">{groupLabel}</span>}
      {control}
    </div>
  );
}

export function SupplyFeitoriaControl({
  variant,
  value,
  unitPop,
  adjustNotice,
  rawValue,
  invalid = false,
  errorText,
  disabled = false,
  onChange,
  onRawChange,
  onDraftErrorChange,
  headerSlot,
  noteBoxSlot,
  ratesSlot,
  footerSlot,
}: {
  readonly variant: 'compact' | 'full';
  readonly value: number;
  readonly unitPop?: number | null;
  readonly adjustNotice?: string | null;
  readonly rawValue?: string;
  readonly invalid?: boolean;
  readonly errorText?: string;
  readonly disabled?: boolean;
  readonly onChange: (next: number) => void;
  readonly onRawChange?: (next: string) => void;
  readonly onDraftErrorChange?: (key: string, hasError: boolean) => void;
  readonly headerSlot?: ReactNode;
  readonly noteBoxSlot?: ReactNode;
  readonly ratesSlot?: ReactNode;
  readonly footerSlot?: ReactNode;
}) {
  if (variant === 'full') {
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        {headerSlot}
        <div className="supply-grid-2 ds-grid-2">
          <SupplyBoundedStepper
            variant="full"
            id="production-supply-feitoria"
            label={<>大商站座数（<span className="num nw">0–{SUPPLY_FEITORIA_MAX}</span>）</>}
            value={value}
            rawValue={rawValue}
            max={SUPPLY_FEITORIA_MAX}
            inputAria="大商站座数"
            decAria="大商站座数减 1"
            incAria="大商站座数加 1"
            disabled={disabled}
            invalid={invalid}
            errorText={errorText}
            onCommit={onChange}
            onRawChange={onRawChange}
          />
          {noteBoxSlot}
        </div>
        {ratesSlot}
        {footerSlot}
      </section>
    );
  }
  const hasUnitPop = typeof unitPop === 'number' && Number.isFinite(unitPop) && unitPop > 0;
  return (
    <div className="fm-supply-group">
      <span className="fm-supply-label">
        {hasUnitPop ? (
          <>大商站（每座占 <span className="num nw">{unitPop} 人口</span>，已占 <span className="num nw">{value * unitPop} 人口</span>。）</>
        ) : unitPop === null ? (
          '大商站（每座人口数据暂缺。）'
        ) : (
          '大商站'
        )}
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
      {adjustNotice && (
        <p className="fm-steady-feit-adjust" role="status" aria-live="polite" aria-atomic="true" data-testid="fm-steady-feit-adjust">
          {adjustNotice}
        </p>
      )}
    </div>
  );
}

export function SupplyTuntianControl({
  variant,
  checked,
  soldiers,
  rawSoldiers,
  soldiersInvalid = false,
  soldiersErrorText,
  disabled = false,
  onToggle,
  onChangeSoldiers,
  onRawSoldiersChange,
  onDraftErrorChange,
  extraAction,
  headerSlot,
  toggleLabel,
  noteBoxSlot,
  footerSlot,
}: {
  readonly variant: 'compact' | 'full';
  readonly checked: boolean;
  readonly soldiers: number;
  readonly rawSoldiers?: string;
  readonly soldiersInvalid?: boolean;
  readonly soldiersErrorText?: string;
  readonly disabled?: boolean;
  readonly onToggle: (next: boolean) => void;
  readonly onChangeSoldiers: (next: number) => void;
  readonly onRawSoldiersChange?: (next: string) => void;
  readonly onDraftErrorChange?: (key: string, hasError: boolean) => void;
  readonly extraAction?: ReactNode;
  readonly headerSlot?: ReactNode;
  readonly toggleLabel?: ReactNode;
  readonly noteBoxSlot?: ReactNode;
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
        {checked && (
          <div className="supply-grid-2 ds-grid-2">
            <SupplyBoundedStepper
              variant="full"
              id="production-supply-tuntian-soldiers"
              label={<>场上合资格陆军存量（<span className="num nw">0–{SUPPLY_TUNTIAN_MAX}</span>）</>}
              value={soldiers}
              rawValue={rawSoldiers}
              max={SUPPLY_TUNTIAN_MAX}
              inputAria="场上合资格陆军存量"
              decAria="合资格陆军存量减 1"
              incAria="合资格陆军存量加 1"
              disabled={disabled}
              invalid={soldiersInvalid}
              errorText={soldiersErrorText}
              onCommit={onChangeSoldiers}
              onRawChange={onRawSoldiersChange}
            />
            {noteBoxSlot}
          </div>
        )}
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
  rawSheep,
  rawCows,
  sheepLabel,
  cowsLabel,
  sheepInvalid = false,
  cowsInvalid = false,
  sheepErrorText,
  cowsErrorText,
  disabled = false,
  onChangeSheep,
  onChangeCows,
  onRawSheepChange,
  onRawCowsChange,
  onDraftErrorChange,
  headerSlot,
  footerSlot,
}: {
  readonly variant: 'compact' | 'full';
  readonly sheep: number;
  readonly cows: number;
  readonly rawSheep?: string;
  readonly rawCows?: string;
  readonly sheepLabel?: ReactNode;
  readonly cowsLabel?: ReactNode;
  readonly sheepInvalid?: boolean;
  readonly cowsInvalid?: boolean;
  readonly sheepErrorText?: string;
  readonly cowsErrorText?: string;
  readonly disabled?: boolean;
  readonly onChangeSheep: (next: number) => void;
  readonly onChangeCows: (next: number) => void;
  readonly onRawSheepChange?: (next: string) => void;
  readonly onRawCowsChange?: (next: string) => void;
  readonly onDraftErrorChange?: (key: string, hasError: boolean) => void;
  readonly headerSlot?: ReactNode;
  readonly footerSlot?: ReactNode;
}) {
  if (variant === 'full') {
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        {headerSlot}
        <div className="supply-grid-2 ds-grid-2">
          <SupplyBoundedStepper
            variant="full"
            id="production-supply-mill-sheep"
            label={sheepLabel ?? <>绵羊类（<span className="num nw">0–{SUPPLY_LIVESTOCK_MAX}</span>）</>}
            value={sheep}
            rawValue={rawSheep}
            max={SUPPLY_LIVESTOCK_MAX}
            inputAria="绵羊类数量"
            decAria="绵羊类数量减 1"
            incAria="绵羊类数量加 1"
            disabled={disabled}
            invalid={sheepInvalid}
            errorText={sheepErrorText}
            onCommit={onChangeSheep}
            onRawChange={onRawSheepChange}
          />
          <SupplyBoundedStepper
            variant="full"
            id="production-supply-mill-cows"
            label={cowsLabel ?? <>牛类（<span className="num nw">0–{SUPPLY_LIVESTOCK_MAX}</span>）</>}
            value={cows}
            rawValue={rawCows}
            max={SUPPLY_LIVESTOCK_MAX}
            inputAria="牛类数量"
            decAria="牛类数量减 1"
            incAria="牛类数量加 1"
            disabled={disabled}
            invalid={cowsInvalid}
            errorText={cowsErrorText}
            onCommit={onChangeCows}
            onRawChange={onRawCowsChange}
          />
        </div>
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
