import { Link } from 'react-router-dom';
import { civByEn } from '../../data';
import { TOWN_CENTER_ID, townCenterBuildTimes } from '../../domain/buildTimeFacts';
import {
  CONSTRUCTION_TASKS,
  type ConstructionConfig,
  type ConstructionResult as ConstructionResultData,
  type ConstructionTask,
} from '../../domain/construction';
import { AGE_ZH } from '../../domain/ratings';
import type { Building } from '../../domain/types';
import { AgeImg, BuildingIcon, CivIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { renderNumText } from '../../shared/ui/ToolShell';
import {
  durationBarPercent,
  fmtMax2,
  fmtRate,
  formatForgoneDiff,
  formatMarginalTime,
  formatMarginalWork,
  formatSavedTimeDiff,
  formatWorkDiff,
  normalizeConstructionError,
} from './constructionFormat';

const NUM_UNIT_RE = /([+\-\u2212]?\d+(?:\.\d+)?(?:\s*(?:秒|村民秒|格|人))?)/g;
const OPENAGE_BUILD_SPEED_URL = 'https://github.com/SFTtech/openage/blob/master/doc/reverse_engineering/game_mechanics/build_speed.md';
const DIFF_ICON = { better: 'arrow-down', worse: 'arrow-up', even: 'minus' } as const;

export interface ConstructionResultProps {
  config: ConstructionConfig;
  building: Building | undefined;
  result: ConstructionResultData;
  locked: boolean;
  decodedErrors: string[];
  errors: string[];
  isTcAgeConflict: boolean;
  hasMissingShapeTech: boolean;
  firstFieldErrorId: string | null;
  onReset: () => void;
  onFocusBuilding: () => void;
  onFocusAge: () => void;
  onFocusShapeTech: () => void;
  onFocusField: (id: string) => void;
  onReturnToBuilders: () => void;
}

function ConSourceLinks({ buildingId, showBack }: { buildingId: number; showBack: boolean }) {
  return (
    <div className="con-source-links ds-row-wrap ds-muted-sm">
      <a href={OPENAGE_BUILD_SPEED_URL} target="_blank" rel="noreferrer">公开多人施工规则</a>
      {showBack && (
        <>
          <span aria-hidden="true">·</span>
          <Link to={`/building/${buildingId}`}>返回建筑详情</Link>
        </>
      )}
    </div>
  );
}

export function ConstructionResult({
  config,
  building,
  result,
  locked,
  decodedErrors,
  errors,
  isTcAgeConflict,
  hasMissingShapeTech,
  firstFieldErrorId,
  onReset,
  onFocusBuilding,
  onFocusAge,
  onFocusShapeTech,
  onFocusField,
  onReturnToBuilders,
}: ConstructionResultProps) {
  const hasErrors = errors.length > 0;
  const civ = civByEn(config.civ);
  const tcTimes = config.buildingId === TOWN_CENTER_ID ? townCenterBuildTimes() : null;
  const taskKey = config.task !== '' ? (config.task as Exclude<ConstructionTask, ''>) : null;
  const taskLabel = taskKey ? CONSTRUCTION_TASKS[taskKey] : '';
  const taskDistance = taskKey === 'farm' ? config.farm : config.walk;
  const gatherRate = taskKey && result.gather ? result.gather.rate[taskKey] : null;
  const displayErrors = locked ? decodedErrors : [...new Set(result.errors.map((e) => normalizeConstructionError(e, config)))];

  if (hasErrors) {
    return (
      <div className="construction-results is-sticky-error">
        <section className="ds-card-lg construction-card construction-errors" role="alert" aria-labelledby="construction-result-title">
          <div className="con-error-head">
            <Icon name="circle-alert" />
            <div>
              <h2 id="construction-result-title" className="calc-dock-target" tabIndex={-1}>
                {locked ? '方案链接有误' : '当前方案无法计算'}
              </h2>
              {locked && <p className="con-error-sub">已暂停编辑和复制。重置后可重新配置。</p>}
            </div>
          </div>
          <ul className="con-error-list">
            {displayErrors.map((err, idx) => <li key={`${err}-${idx}`}>{renderNumText(err, NUM_UNIT_RE)}</li>)}
          </ul>
          <div className="ds-wrap">
            {locked ? (
              <button type="button" className="btn btn-primary ds-touch-y" onClick={onReset}>
                <Icon name="rotate-ccw" />
                重置为默认方案
              </button>
            ) : (
              <>
                {config.buildingId === 199 && <button type="button" className="btn btn-primary ds-touch-y" onClick={onFocusBuilding}>改选建筑</button>}
                {isTcAgeConflict && <button type="button" className="btn btn-primary ds-touch-y" onClick={onFocusAge}>改选时代</button>}
                {hasMissingShapeTech && <button type="button" className="btn btn-primary ds-touch-y" onClick={onFocusShapeTech}>查看所需科技</button>}
                {firstFieldErrorId && <button type="button" className="btn btn-primary ds-touch-y" onClick={() => onFocusField(firstFieldErrorId)}>修正输入</button>}
                <button type="button" className="btn btn-secondary ds-touch-y" onClick={onReset}>重置为默认方案</button>
              </>
            )}
          </div>
        </section>
        <ConSourceLinks buildingId={config.buildingId} showBack={Boolean(building)} />
      </div>
    );
  }

  if (!result.target || !result.baseline || result.single === null) return null;

  const { target, baseline } = result;
  const savedDiff = formatSavedTimeDiff(target.saved);
  const workDiff = formatWorkDiff(target.villagerSeconds - baseline.villagerSeconds);
  const forgoneDiff = target.extraForgone !== null && taskLabel ? formatForgoneDiff(target.extraForgone, taskLabel) : null;

  return (
    <div className="construction-results">
      <section className="ds-card-lg construction-card construction-summary" aria-labelledby="construction-result-title">
        <div className="con-identity ds-row-wrap-between">
          <div className="con-identity-main ds-row ds-min-0">
            {building && <BuildingIcon b={building} />}
            {civ && <CivIcon c={civ} alt="" />}
            <AgeImg age={config.age} className="con-age-icon" />
            <div className="ds-min-0">
              <p className="con-identity-meta ds-muted-xs">{civ?.zh ?? config.civ} · {AGE_ZH[config.age] ?? ''}</p>
              <h2 id="construction-result-title" className="calc-dock-target" tabIndex={-1}>{building?.zh ?? '施工建筑'}</h2>
            </div>
          </div>
          <span className="ds-pill con-builders-pill num nw">
            <Icon name="hammer" />
            <span>{target.builders} 人施工</span>
          </span>
        </div>

        <div className="con-kpi-primary-grid ds-grid-2">
          <div className="con-kpi-tile ds-kpi ds-kpi-primary is-accent">
            <span className="con-kpi-label">理论完工时间</span>
            <strong className="con-kpi-value num nw" data-testid="construction-seconds">{fmtMax2(target.seconds)} 秒</strong>
          </div>
          <div className="con-kpi-tile ds-kpi">
            <span className="con-kpi-label">总村民工时</span>
            <strong className="con-kpi-value num nw" data-testid="construction-work">{fmtMax2(target.villagerSeconds)} 村民秒</strong>
          </div>
        </div>

        <div className="con-compare-group ds-inset">
          <div className="con-group-head ds-row-wrap-between">
            <h3>与 <span className="num nw">{baseline.builders} 人</span>基准相比</h3>
            <span className="con-group-sub ds-muted-xs">
              基准 <span className="num nw">{fmtMax2(baseline.seconds)} 秒</span> ·{' '}
              <span className="num nw">{fmtMax2(baseline.villagerSeconds)} 村民秒</span>
            </span>
          </div>
          <div className="con-diff-grid ds-grid-2">
            {([
              ['完工时间差', 'construction-saved', savedDiff],
              ['村民工时差', 'construction-work-diff', workDiff],
            ] as const).map(([label, testId, diff]) => (
              <div className={`con-diff-item is-${diff.direction}`} key={testId}>
                <span className="ds-muted-xs">{label}</span>
                <strong className="con-diff-value" data-testid={testId}>
                  <Icon name={DIFF_ICON[diff.direction]} />
                  <span>{renderNumText(diff.text, NUM_UNIT_RE)}</span>
                </strong>
              </div>
            ))}
          </div>
        </div>

        <div className="con-marginal-group ds-inset" data-testid="construction-marginal">
          <div className="con-group-head ds-row-wrap-between">
            <h3>{target.marginalSeconds !== null ? <>再派第 <span className="num nw">{target.builders + 1} 人</span></> : '再派一人'}</h3>
            <span className="con-group-sub ds-muted-xs">边际变化</span>
          </div>
          {target.marginalSeconds === null || target.marginalVillagerSeconds === null ? (
            <p className="con-marginal-cap ds-muted-sm">已达 200 人上限，无法再加人。</p>
          ) : (
            <div className="con-diff-grid ds-grid-2">
              {([
                ['is-better', '可再提前', 'arrow-down', formatMarginalTime(target.marginalSeconds)],
                ['is-worse', '额外工时', 'arrow-up', formatMarginalWork(target.marginalVillagerSeconds)],
              ] as const).map(([tone, label, icon, text]) => (
                <div className={`con-diff-item ${tone}`} key={label}>
                  <span className="ds-muted-xs">{label}</span>
                  <strong className="con-diff-value">
                    <Icon name={icon} />
                    <span>{renderNumText(text, NUM_UNIT_RE)}</span>
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="con-basis-block">
          <p className="con-basis-line" data-testid="construction-single-basis">
            修正后施工形态 <span className="num nw">{fmtMax2(result.baseTime!)} 秒</span> ÷ 建造速率{' '}
            <span className="num nw">{fmtRate(result.builderRate!)}</span>，实际单人{' '}
            <span className="num nw">{fmtMax2(result.single)} 秒</span>。
          </p>
          {tcTimes && tcTimes.construction !== null && tcTimes.opening !== null && (
            <p className="con-tc-note" data-testid="construction-tc-note">
              城镇中心按 <span className="num nw">{tcTimes.construction} 秒</span>的施工基值计入适用修正，目录成品为{' '}
              <span className="num nw">{tcTimes.opening} 秒</span>。
            </p>
          )}
          {result.applied.length > 0 && (
            <div className="con-applied ds-text2-xs">
              <span className="con-applied-label">生效来源：</span>
              <ul className="con-applied-list ds-list-reset ds-wrap">
                {result.applied.map((label, i) => <li key={`${label}-${i}`}>{label}</li>)}
              </ul>
            </div>
          )}
          <p className="con-disclaimer ds-muted-xs">按普通村民同时到场估算，未计往返工地、阻挡、分批到场、战斗或维修。</p>
        </div>
      </section>

      {taskKey && target.forgone !== null && gatherRate !== null && forgoneDiff && (
        <section className="ds-card-lg construction-card construction-loss-card" data-testid="construction-forgone-card">
          <div className="con-section-head">
            <h2>原任务停采估算</h2>
            <span className="con-section-meta ds-muted-xs">
              单程 <span className="num nw">{taskDistance} 格</span>，每人每秒约采{' '}
              <span className="num nw">{fmtRate(gatherRate)}</span> {taskLabel}。
            </span>
          </div>
          <div className="con-kpi-primary-grid ds-grid-2">
            <div className="con-kpi-tile ds-kpi">
              <span className="con-kpi-label">总少采</span>
              <strong className="con-loss-value num nw" data-testid="construction-forgone-total">{fmtMax2(target.forgone)} {taskLabel}</strong>
            </div>
            <div className="con-kpi-tile ds-kpi">
              <span className="con-kpi-label">较 <span className="num nw">{baseline.builders} 人</span>基准</span>
              <strong className="con-loss-value" data-testid="construction-forgone-diff">{renderNumText(forgoneDiff.text, NUM_UNIT_RE)}</strong>
            </div>
          </div>
          {result.gather && result.gather.applied.length > 0 && (
            <p className="note con-gather-notes">采集修正：{result.gather.applied.map((x) => x.label).join('；')}</p>
          )}
          <p className="note">停采量独立核对，不折为早完工收益。</p>
        </section>
      )}

      <section className="ds-card-lg construction-card" aria-labelledby="construction-table-title">
        <div className="con-section-head">
          <h2 id="construction-table-title">人数对照</h2>
          <span className="con-section-meta ds-muted-xs">横条越短，完工越快</span>
        </div>
        <div className="ds-grid-sm" data-testid="construction-rows">
          {result.rows.map((row) => {
            const isCurrent = row.builders === target.builders;
            const isBaseline = row.builders === baseline.builders;
            const rowSaved = formatSavedTimeDiff(row.saved);
            const barWidth = durationBarPercent(row.seconds, result.single!);
            return (
              <article
                key={row.builders}
                data-testid={`construction-row-${row.builders}`}
                className={`con-row ds-surface${isCurrent ? ' is-current' : ''}${isBaseline ? ' is-baseline' : ''}`}
              >
                <div className="ds-row-wrap-between">
                  <div className="con-row-title ds-inline">
                    <strong className="num nw">{row.builders} 人</strong>
                    {isCurrent && <span className="ds-pill con-row-tag is-current">当前</span>}
                    {isBaseline && <span className="ds-pill con-row-tag is-baseline">基准</span>}
                  </div>
                  <strong className="con-row-time num nw">{fmtMax2(row.seconds)} 秒</strong>
                </div>
                <div className="con-duration-bar" aria-hidden="true">
                  <span style={{ width: `${barWidth.toFixed(2)}%` }} />
                </div>
                <dl className="con-row-metrics">
                  <div><dt>总工时</dt><dd className="num nw">{fmtMax2(row.villagerSeconds)} 村民秒</dd></div>
                  <div><dt>较基准</dt><dd>{renderNumText(rowSaved.text, NUM_UNIT_RE)}</dd></div>
                  {row.forgone !== null && <div><dt>停采</dt><dd className="num nw">{fmtMax2(row.forgone)} {taskLabel}</dd></div>}
                </dl>
              </article>
            );
          })}
        </div>
        <div className="con-rows-foot">
          <button type="button" className="btn btn-secondary construction-return-btn ds-touch-y" data-testid="construction-return-builders" onClick={onReturnToBuilders}>
            <Icon name="arrow-up" />
            返回施工人数
          </button>
        </div>
      </section>

      <ConSourceLinks buildingId={config.buildingId} showBack />
    </div>
  );
}
