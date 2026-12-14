/** 驻军回血的编号条件表单面板（01 驻留条件 / 02 恢复区间 / 03 相关科技）。 */
import { civByEn } from '../../data';
import { getGarrisonBuildingAge, type GarrisonCandidate, type GarrisonEntry } from '../../domain/garrisonGeneral';
import { availableHealingTechs, toggleHealingTech, type HealingConfig, type HealingContext, type HealingResult } from '../../domain/garrisonHealing';
import type { Building, Tech } from '../../domain/types';
import { AgePicker, buildAgeOptions } from '../../shared/ui/AgePicker';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { renderNumText } from '../../shared/ui/ToolShell';
import { UnitOptionPicker, type UnitOptionFallback, type UnitOptionItem } from '../../shared/ui/UnitOptionPicker';
import { formatHealingNumber } from './healingDisplay';

export const ENTRY_LABEL: Record<GarrisonEntry, string> = {
  enter: '从外部进入',
  created: '生产后留驻',
  deposit: '存放圣物',
};

export const candidateEntries = (c: GarrisonCandidate | undefined): GarrisonEntry[] => [
  ...(c?.canEnter ? ['enter' as const] : []),
  ...(c?.canCreate ? ['created' as const] : []),
  ...(c?.canDeposit ? ['deposit' as const] : []),
];

interface HealingConfigPanelProps {
  ctx: HealingContext;
  config: HealingConfig;
  result: HealingResult;
  buildings: readonly Building[];
  candidates: readonly GarrisonCandidate[];
  candidate: GarrisonCandidate | undefined;
  entryOptions: readonly GarrisonEntry[];
  availableTechs: readonly Tech[];
  freeTechs: ReadonlySet<number>;
  selectedTechs: ReadonlySet<number>;
  unitOptions: UnitOptionItem[];
  unitFallback?: UnitOptionFallback;
  locked: boolean;
  currentHpError?: string;
  targetHpError?: string;
  autoChangeNotice: string;
  isCompactLayout: boolean;
  onUpdate: (next: HealingConfig) => void;
  onChangeContext: (patch: Partial<HealingConfig>) => void;
  onFieldTouch: (fieldId: string) => void;
  onJumpToResult: () => void;
  onCollapseConditions: () => void;
}

export function HealingConfigPanel({
  ctx,
  config,
  result,
  buildings,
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
  isCompactLayout,
  onUpdate,
  onChangeContext,
  onFieldTouch,
  onJumpToResult,
  onCollapseConditions,
}: HealingConfigPanelProps) {
  const hasManualTechs = config.techs.some((id) => !freeTechs.has(id));

  return (
    <div id="healing-conditions-drawer" className="healing-inputs" data-testid="healing-conditions-form">
      {isCompactLayout && (
        <div className="healing-drawer-bar ds-row-wrap-between">
          <span className="healing-drawer-title">编辑回血条件</span>
          <div className="ds-row-sm">
            <button type="button" className="healing-action-btn" onClick={onJumpToResult}>
              <Icon name="arrow-up" />
              <span>看结果</span>
            </button>
            <button type="button" className="healing-action-btn" data-testid="healing-conditions-collapse" onClick={onCollapseConditions}>
              <Icon name="chevron-up" />
              <span>收起条件</span>
            </button>
          </div>
        </div>
      )}

      <section className="healing-card ds-panel" aria-labelledby="healing-step-1">
        <div className="healing-panel-head">
          <span className="healing-step-num num" aria-hidden="true">
            01
          </span>
          <h2 id="healing-step-1">驻留条件</h2>
        </div>

        <fieldset disabled={locked} className="healing-fields" aria-label="驻留条件">
          <div className="healing-field-grid">
            <div className="healing-field">
              <label htmlFor="healing-civ">文明</label>
              <CivPicker
                id="healing-civ"
                label="回血文明"
                value={config.civ}
                compactTrigger
                disabled={locked}
                emptyText={config.civ && !civByEn(config.civ) ? `无效文明：${config.civ}` : undefined}
                invalid={Boolean(config.civ) && !civByEn(config.civ)}
                onChange={(civ) => {
                  onFieldTouch('healing-civ');
                  onChangeContext({ civ });
                }}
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
                onChange={(v) => {
                  onFieldTouch('healing-age');
                  onChangeContext({ age: Number(v) });
                }}
              />
            </div>
          </div>

          <div className="healing-field">
            <label htmlFor="healing-building">建筑</label>
            <select
              id="healing-building"
              aria-label="回血建筑"
              value={config.buildingId}
              onFocus={() => onFieldTouch('healing-building')}
              onChange={(e) => {
                onFieldTouch('healing-building');
                onChangeContext({ buildingId: Number(e.target.value) });
              }}
            >
              {!buildings.some((b) => b.id === config.buildingId) && <option value={config.buildingId}>不可用建筑</option>}
              {buildings.map((b) => (
                <option value={b.id} key={b.id} disabled={!b.civs.includes(config.civ) || getGarrisonBuildingAge(b, config.civ, ctx.trees) > config.age}>
                  {b.zh}
                </option>
              ))}
            </select>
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
              emptyText="当前建筑没有可用驻留单位"
              onChange={(nextVal) => {
                onFieldTouch('healing-unit');
                const unitId = Number(nextVal);
                const nextEntries = candidateEntries(candidates.find((unit) => unit.id === unitId));
                const next = { ...config, unitId, entry: nextEntries.includes(config.entry) ? config.entry : (nextEntries[0] ?? 'enter') };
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
              onFocus={() => onFieldTouch('healing-entry')}
              onChange={(e) => {
                onFieldTouch('healing-entry');
                onUpdate({ ...config, entry: e.target.value as GarrisonEntry });
              }}
            >
              {!entryOptions.includes(config.entry) && <option value={config.entry}>{ENTRY_LABEL[config.entry]}（不适用）</option>}
              {entryOptions.map((entry) => (
                <option value={entry} key={entry}>
                  {ENTRY_LABEL[entry]}
                </option>
              ))}
            </select>
          </div>
        </fieldset>

        {autoChangeNotice && (
          <p className="healing-auto-note" role="status" data-testid="healing-auto-notice">
            {autoChangeNotice}
          </p>
        )}
        {candidates.length === 0 && <p className="healing-warning">当前建筑没有可用驻留单位，请更换建筑。</p>}
        {candidate?.reason && <p className="healing-note">{candidate.reason}</p>}
        {config.entry === 'created' && (
          <p className="healing-warning" data-testid="healing-created-warning">
            仅限生产后留驻，离开后不能从外部重新进入。
          </p>
        )}
        {config.entry === 'deposit' && <p className="healing-warning">圣物可存放，但没有治疗资格。</p>}
      </section>

      <section className="healing-card ds-panel" aria-labelledby="healing-step-2">
        <div className="healing-panel-head">
          <span className="healing-step-num num" aria-hidden="true">
            02
          </span>
          <h2 id="healing-step-2">恢复区间</h2>
        </div>

        <fieldset disabled={locked} className="healing-fields" aria-label="恢复区间">
          <div className="healing-field-grid">
            <div className="healing-field">
              <label htmlFor="healing-current-hp">当前 HP</label>
              <input
                id="healing-current-hp"
                className="num"
                type="text"
                inputMode="decimal"
                aria-label="当前 HP"
                aria-invalid={currentHpError ? true : undefined}
                aria-describedby={currentHpError ? 'healing-error-current-hp' : undefined}
                value={config.currentHp}
                onFocus={() => onFieldTouch('healing-current-hp')}
                onChange={(e) => {
                  onFieldTouch('healing-current-hp');
                  onUpdate({ ...config, currentHp: e.target.value });
                }}
              />
              {currentHpError && (
                <p id="healing-error-current-hp" className="healing-field-error ds-row">
                  <Icon name="triangle-alert" />
                  <span>{renderNumText(currentHpError)}</span>
                </p>
              )}
            </div>

            <div className="healing-field">
              <label htmlFor="healing-target-hp">目标 HP</label>
              <input
                id="healing-target-hp"
                className="num"
                type="text"
                inputMode="decimal"
                aria-label="目标 HP"
                aria-invalid={targetHpError ? true : undefined}
                aria-describedby={targetHpError ? 'healing-error-target-hp' : undefined}
                value={config.targetHp}
                onFocus={() => onFieldTouch('healing-target-hp')}
                onChange={(e) => {
                  onFieldTouch('healing-target-hp');
                  onUpdate({ ...config, targetHp: e.target.value });
                }}
              />
              {targetHpError && (
                <p id="healing-error-target-hp" className="healing-field-error ds-row">
                  <Icon name="triangle-alert" />
                  <span>{renderNumText(targetHpError)}</span>
                </p>
              )}
            </div>
          </div>
        </fieldset>

        <p className="healing-note" data-testid="healing-max-hp">
          所选单位最大 HP：{result.maxHp === null ? '待核实' : <strong className="num nw">{formatHealingNumber(result.maxHp)} HP</strong>}。
          两端输入原样保留，不自动截到上限；0 HP 不复活。
        </p>
      </section>

      <section className="healing-card ds-panel" aria-labelledby="healing-step-3">
        <div className="healing-panel-head">
          <span className="healing-step-num num" aria-hidden="true">
            03
          </span>
          <h2 id="healing-step-3">相关科技</h2>
        </div>

        <fieldset disabled={locked} className="healing-techs" aria-label="相关科技">
          <p className="healing-note">切换文明、时代或建筑清空自选科技；切换单位仅保留相关科技。免费与自动科技只计一次。</p>
          {availableTechs.length > 0 ? (
            <div className="healing-tech-grid">
              {availableTechs.map((tech) => {
                const isFree = freeTechs.has(tech.id);
                const checked = selectedTechs.has(tech.id);
                return (
                  <label key={tech.id} className={checked ? 'healing-check is-active' : 'healing-check'}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isFree}
                      onFocus={() => onFieldTouch('healing-step-3')}
                      onChange={() => {
                        onFieldTouch('healing-step-3');
                        onUpdate({ ...config, techs: toggleHealingTech(ctx, config, tech.id) });
                      }}
                    />
                    <span>{tech.zh}</span>
                    {isFree && <span className="healing-tech-tag nw">{tech.id === 441 ? '草药免费生效（已锁定）' : '免费，自动生效'}</span>}
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="healing-note">当前组合没有可选择的相关科技。</p>
          )}
          <button
            type="button"
            className="healing-action-btn"
            disabled={locked || !hasManualTechs}
            onClick={() => onUpdate({ ...config, techs: [] })}
          >
            清空自选科技
          </button>
        </fieldset>
      </section>

      {isCompactLayout && (
        <div className="healing-drawer-foot ds-row-wrap-between">
          <button type="button" className="healing-action-btn is-primary" onClick={onJumpToResult}>
            <Icon name="arrow-up" />
            <span>看结果</span>
          </button>
          <button type="button" className="healing-action-btn" onClick={onCollapseConditions}>
            <Icon name="chevron-up" />
            <span>收起条件</span>
          </button>
        </div>
      )}
    </div>
  );
}
