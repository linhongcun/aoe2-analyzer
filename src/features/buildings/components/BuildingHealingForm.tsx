/** 建筑详情内单目标驻军回血左侧条件表单（issue 2626）：3×2 条件格 + 科技 + 复制/重置。 */
import { civByEn } from '../../../data';
import type { GarrisonCandidate, GarrisonEntry } from '../../../domain/garrisonGeneral';
import { availableHealingTechs, toggleHealingTech, type HealingConfig, type HealingContext, type HealingResult } from '../../../domain/garrisonHealing';
import type { Building, Tech } from '../../../domain/types';
import { AgePicker, buildAgeOptions } from '../../../shared/ui/AgePicker';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { ManualShareLink, renderNumText } from '../../../shared/ui/ToolShell';
import { UnitOptionPicker, type UnitOptionFallback, type UnitOptionItem } from '../../../shared/ui/UnitOptionPicker';
import { formatHealingNumber, type HealingSharePolicy } from '../logic/healingDisplay';

export const HEALING_ENTRY_LABEL: Record<GarrisonEntry, string> = {
  enter: '从外部进入',
  created: '生产后留驻',
  deposit: '存放圣物',
};

export const healingCandidateEntries = (c: GarrisonCandidate | undefined): GarrisonEntry[] => [
  ...(c?.canEnter ? ['enter' as const] : []),
  ...(c?.canCreate ? ['created' as const] : []),
  ...(c?.canDeposit ? ['deposit' as const] : []),
];

interface BuildingHealingFormProps {
  readonly ctx: HealingContext;
  readonly building: Building;
  readonly config: HealingConfig;
  readonly result: HealingResult;
  readonly candidates: readonly GarrisonCandidate[];
  readonly candidate: GarrisonCandidate | undefined;
  readonly entryOptions: readonly GarrisonEntry[];
  readonly availableTechs: readonly Tech[];
  readonly freeTechs: ReadonlySet<number>;
  readonly selectedTechs: ReadonlySet<number>;
  readonly unitOptions: UnitOptionItem[];
  readonly unitFallback?: UnitOptionFallback;
  readonly locked: boolean;
  readonly currentHpError?: string;
  readonly targetHpError?: string;
  readonly autoChangeNotice: string;
  readonly sharePolicy: HealingSharePolicy;
  readonly shareCopied: boolean;
  readonly shareStatus: string;
  readonly shareStatusProps: Record<string, unknown>;
  readonly manualLink: string | null;
  readonly onUpdate: (next: HealingConfig) => void;
  readonly onChangeContext: (patch: Partial<HealingConfig>) => void;
  readonly onCopy: () => void;
  readonly onReset: () => void;
}

export function BuildingHealingForm({
  ctx,
  building,
  config,
  result,
  candidates,
  candidate,
  entryOptions,
  availableTechs,
  freeTechs,
  selectedTechs,
  unitOptions,
  unitFallback,
  locked,
  currentHpError,
  targetHpError,
  autoChangeNotice,
  sharePolicy,
  shareCopied,
  shareStatus,
  shareStatusProps,
  manualLink,
  onUpdate,
  onChangeContext,
  onCopy,
  onReset,
}: BuildingHealingFormProps) {
  const hasManualTechs = config.techs.some((id) => !freeTechs.has(id));
  const civZh = civByEn(config.civ)?.zh ?? config.civ;
  const maxHpLabel = result.maxHp === null ? '待核实' : `${formatHealingNumber(result.maxHp)} HP`;

  return (
    <div className="healing-inputs" data-testid="healing-conditions-form">
      <section className="healing-card ds-card-lg" aria-labelledby="healing-form-title">
        <div className="healing-panel-head">
          <h3 id="healing-form-title">回血条件</h3>
          <p className="healing-note">只测 1 个单位的静态恢复，不带入驻军数量。</p>
        </div>

        <fieldset disabled={locked} className="healing-fields" aria-label="回血条件">
          <div className="healing-grid-3x2">
            <div className="healing-field">
              <label htmlFor="healing-civ">文明</label>
              <CivPicker
                id="healing-civ"
                label="回血文明"
                value={config.civ}
                allowed={building.civs}
                scope={{ kind: 'building', name: building.zh }}
                compactTrigger
                disabled={locked}
                emptyText={config.civ && !civByEn(config.civ) ? `无效文明：${config.civ}` : undefined}
                invalid={Boolean(config.civ) && (!civByEn(config.civ) || !building.civs.includes(config.civ))}
                onChange={(civ) => onChangeContext({ civ })}
              />
            </div>

            <div className="healing-field">
              <label htmlFor="healing-age">时代</label>
              <AgePicker
                variant="popover"
                id="healing-age"
                label="回血时代"
                value={String(config.age)}
                options={buildAgeOptions()}
                disabled={locked}
                onChange={(v) => onChangeContext({ age: Number(v) })}
              />
            </div>

            <div className="healing-field">
              <label htmlFor="healing-unit">单位</label>
              <UnitOptionPicker
                id="healing-unit"
                label="回血单位"
                value={String(config.unitId)}
                options={unitOptions}
                fallback={unitFallback}
                invalid={!candidate}
                disabled={locked}
                searchable
                searchPlaceholder="搜索回血单位（中文、英文或拼音）"
                emptyText="当前没有可回血单位，请更换文明、时代或建筑。"
                onChange={(nextVal) => {
                  const unitId = Number(nextVal);
                  const nextEntries = healingCandidateEntries(candidates.find((unit) => unit.id === unitId));
                  const next = {
                    ...config,
                    unitId,
                    entry: nextEntries.includes(config.entry) ? config.entry : (nextEntries[0] ?? 'enter'),
                  };
                  const related = new Set(availableHealingTechs(ctx, next).map((tech) => tech.id));
                  onUpdate({ ...next, techs: config.techs.filter((id) => related.has(id)) });
                }}
              />
            </div>

            <div className="healing-field">
              <label htmlFor="healing-entry">驻留方式</label>
              <select
                id="healing-entry"
                aria-label="回血驻留方式"
                value={config.entry}
                onChange={(e) => onUpdate({ ...config, entry: e.target.value as GarrisonEntry })}
              >
                {!entryOptions.includes(config.entry) && (
                  <option value={config.entry}>{HEALING_ENTRY_LABEL[config.entry]}（不适用）</option>
                )}
                {entryOptions.map((entry) => (
                  <option value={entry} key={entry}>{HEALING_ENTRY_LABEL[entry]}</option>
                ))}
              </select>
            </div>

            {([
              ['healing-current-hp', '当前 HP', 'healing-error-current-hp', config.currentHp, currentHpError, (v: string) => onUpdate({ ...config, currentHp: v })],
              ['healing-target-hp', '目标 HP', 'healing-error-target-hp', config.targetHp, targetHpError, (v: string) => onUpdate({ ...config, targetHp: v })],
            ] as const).map(([id, label, errId, value, err, onChange]) => (
              <div className="healing-field" key={id}>
                <label htmlFor={id}>{label}</label>
                <input
                  id={id}
                  className="num"
                  type="text"
                  inputMode="decimal"
                  aria-label={label}
                  aria-invalid={err ? true : undefined}
                  aria-describedby={err ? errId : undefined}
                  value={value}
                  onChange={(e) => onChange(e.target.value)}
                />
                {err && (
                  <p id={errId} className="healing-field-error ds-row">
                    <Icon name="triangle-alert" />
                    <span>{renderNumText(err)}</span>
                  </p>
                )}
              </div>
            ))}
          </div>
        </fieldset>

        {autoChangeNotice && (
          <p className="healing-auto-note" role="status" data-testid="healing-auto-notice">
            {autoChangeNotice}
          </p>
        )}
        {candidates.length === 0 && (
          <p className="healing-warning">当前没有可回血单位，请更换文明、时代或建筑。</p>
        )}
        {candidate?.reason && <p className="healing-note">{candidate.reason}</p>}
        {config.entry === 'created' && (
          <p className="healing-warning" data-testid="healing-created-warning">
            仅限生产后留驻，离开后不能从外部重新进入。
          </p>
        )}
        {config.entry === 'deposit' && (
          <p className="healing-warning">圣物只能存放，没有生命值，无法测算回血。</p>
        )}

        <p className="healing-note" data-testid="healing-max-hp">
          所选单位最大 HP：<strong className="num nw">{maxHpLabel}</strong>（{civZh}）。两端输入原样保留，不自动截到上限；0 HP 不复活。
        </p>

        <fieldset disabled={locked} className="healing-techs" aria-label="相关科技">
          <legend>相关科技</legend>
          {availableTechs.length > 0 ? (
            <div className="healing-tech-grid ds-wrap">
              {availableTechs.map((tech) => {
                const isFree = freeTechs.has(tech.id);
                const checked = selectedTechs.has(tech.id);
                return (
                  <label key={tech.id} className={`healing-check ds-touch-y${checked ? ' is-active' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isFree}
                      onChange={() => onUpdate({ ...config, techs: toggleHealingTech(ctx, config, tech.id) })}
                    />
                    <span>{tech.zh}</span>
                    {isFree && (
                      <span className="healing-tech-tag nw">
                        {tech.id === 441 ? '草药免费生效（已锁定）' : '免费，自动生效'}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="healing-note">当前组合没有可选择的相关科技。</p>
          )}
          {hasManualTechs && (
            <button
              type="button"
              className="healing-action-btn"
              disabled={locked}
              onClick={() => onUpdate({ ...config, techs: [] })}
            >
              清空自选科技
            </button>
          )}
        </fieldset>

        <div className="healing-actions-wrap ds-stack-sm">
          <div className="healing-actions ds-row-wrap">
            {sharePolicy.mode !== 'locked' && (
              <button
                type="button"
                className={sharePolicy.mode === 'disabled' ? 'healing-action-btn' : 'healing-action-btn is-primary'}
                disabled={sharePolicy.mode === 'disabled'}
                data-testid="healing-share-btn"
                onClick={onCopy}
              >
                <Icon name={shareCopied ? 'check' : 'copy'} />
                <span>{shareCopied ? '链接已复制' : sharePolicy.buttonLabel}</span>
              </button>
            )}
            <button type="button" className="healing-action-btn" data-testid="healing-reset-btn" onClick={onReset}>
              <Icon name="rotate-ccw" />
              <span>重置回血条件</span>
            </button>
          </div>
          {sharePolicy.hint && (
            <p className="healing-note healing-share-hint" data-testid="healing-share-hint">
              {sharePolicy.hint}
            </p>
          )}
          {shareStatus && (
            <p className="healing-note healing-share-status" data-testid="healing-share-status" {...shareStatusProps}>
              {shareStatus}
            </p>
          )}
          {manualLink && (
            <ManualShareLink label={sharePolicy.manualLabel} value={manualLink} className="healing-manual" />
          )}
        </div>
      </section>
    </div>
  );
}
