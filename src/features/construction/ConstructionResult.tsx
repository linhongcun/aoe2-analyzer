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

  const displayErrors = locked
    ? decodedErrors
    : [...new Set(result.errors.map((e) => normalizeConstructionError(e, config)))];

  if (hasErrors) {
    return (
      <div className="construction-results is-sticky-error">
        <section
          className="ds-panel construction-card construction-errors"
          role="alert"
          aria-labelledby="construction-result-title"
        >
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
            {displayErrors.map((err, idx) => (
              <li key={`${err}-${idx}`}>{renderNumText(err, NUM_UNIT_RE)}</li>
            ))}
          </ul>
          <div className="con-error-actions ds-wrap">
            {locked ? (
              <button type="button" className="btn btn-primary" onClick={onReset}>
                <Icon name="rotate-ccw" />
                重置为默认方案
              </button>
            ) : (
              <>
                {config.buildingId === 199 && (
                  <button type="button" className="btn btn-primary" onClick={onFocusBuilding}>
                    改选建筑
                  </button>
                )}
                {isTcAgeConflict && (
                  <button type="button" className="btn btn-primary" onClick={onFocusAge}>
                    改选时代
                  </button>
                )}
                {hasMissingShapeTech && (
                  <button type="button" className="btn btn-primary" onClick={onFocusShapeTech}>
                    查看所需科技
                  </button>
                )}
                {firstFieldErrorId && (
                  <button type="button" className="btn btn-primary" onClick={() => onFocusField(firstFieldErrorId)}>
                    修正输入
                  </button>
                )}
                <button type="button" className="btn" onClick={onReset}>
                  重置为默认方案
                </button>
              </>
            )}
          </div>
        </section>

        <div className="con-source-links">
          <a
            href="https://github.com/SFTtech/openage/blob/master/doc/reverse_engineering/game_mechanics/build_speed.md"
            target="_blank"
            rel="noreferrer"
          >
            公开多人施工规则
          </a>
          {building && (
            <>
              <span aria-hidden="true">·</span>
              <Link to={`/building/${config.buildingId}`}>返回建筑详情</Link>
            </>
          )}
        </div>
      </div>
    );
  }

  if (!result.target || !result.baseline || result.single === null) return null;

  const target = result.target;
  const baseline = result.baseline;
  const savedDiff = formatSavedTimeDiff(target.saved);
  const workDiff = formatWorkDiff(target.villagerSeconds - baseline.villagerSeconds);
  const forgoneDiff =
    target.extraForgone !== null && taskLabel ? formatForgoneDiff(target.extraForgone, taskLabel) : null;

  return (
    <div className="construction-results">
      <section className="ds-panel construction-card construction-summary" aria-labelledby="construction-result-title">
        <div className="con-identity">
          <div className="con-identity-main">
            {building && <BuildingIcon b={building} />}
            {civ && <CivIcon c={civ} alt="" />}
            <AgeImg age={config.age} className="con-age-icon" />
            <div className="con-identity-text">
              <p className="con-identity-meta">
                {civ?.zh ?? config.civ} · {AGE_ZH[config.age] ?? ''}
              </p>
              <h2 id="construction-result-title" className="calc-dock-target" tabIndex={-1}>
                {building?.zh ?? '施工建筑'}
              </h2>
            </div>
          </div>
          <span className="ds-pill con-builders-pill num nw">
            <Icon name="hammer" />
            <span>{target.builders} 人施工</span>
          </span>
        </div>

        <div className="con-kpi-primary-grid">
          <div className="con-kpi-tile is-accent">
            <span className="con-kpi-label">理论完工时间</span>
            <strong className="con-kpi-value num nw" data-testid="construction-seconds">
              {fmtMax2(target.seconds)} 秒
            </strong>
          </div>
          <div className="con-kpi-tile">
            <span className="con-kpi-label">总村民工时</span>
            <strong className="con-kpi-value num nw" data-testid="construction-work">
              {fmtMax2(target.villagerSeconds)} 村民秒
            </strong>
          </div>
        </div>

        <div className="con-compare-group ds-inset">
          <div className="con-group-head">
            <h3>
              与 <span className="num nw">{baseline.builders} 人</span>基准相比
            </h3>
            <span className="con-group-sub">
              基准 <span className="num nw">{fmtMax2(baseline.seconds)} 秒</span> ·{' '}
              <span className="num nw">{fmtMax2(baseline.villagerSeconds)} 村民秒</span>
            </span>
          </div>
          <div className="con-diff-grid">
            <div className={`con-diff-item is-${savedDiff.direction}`}>
              <span className="con-diff-label">完工时间差</span>
              <strong className="con-diff-value" data-testid="construction-saved">
                <Icon name={savedDiff.direction === 'better' ? 'arrow-down' : savedDiff.direction === 'worse' ? 'arrow-up' : 'minus'} />
                <span>{renderNumText(savedDiff.text, NUM_UNIT_RE)}</span>
              </strong>
            </div>
            <div className={`con-diff-item is-${workDiff.direction}`}>
              <span className="con-diff-label">村民工时差</span>
              <strong className="con-diff-value" data-testid="construction-work-diff">
                <Icon name={workDiff.direction === 'better' ? 'arrow-down' : workDiff.direction === 'worse' ? 'arrow-up' : 'minus'} />
                <span>{renderNumText(workDiff.text, NUM_UNIT_RE)}</span>
              </strong>
            </div>
          </div>
        </div>

        <div className="con-marginal-group ds-inset" data-testid="construction-marginal">
          <div className="con-group-head">
            <h3>
              {target.marginalSeconds !== null ? (
                <>
                  再派第 <span className="num nw">{target.builders + 1} 人</span>
                </>
              ) : (
                '再派一人'
              )}
            </h3>
            <span className="con-group-sub">边际变化</span>
          </div>
          {target.marginalSeconds === null || target.marginalVillagerSeconds === null ? (
            <p className="con-marginal-cap">已达 200 人上限，无法再加人。</p>
          ) : (
            <div className="con-diff-grid">
              <div className="con-diff-item is-better">
                <span className="con-diff-label">可再提前</span>
                <strong className="con-diff-value">
                  <Icon name="arrow-down" />
                  <span>{renderNumText(formatMarginalTime(target.marginalSeconds), NUM_UNIT_RE)}</span>
                </strong>
              </div>
              <div className="con-diff-item is-worse">
                <span className="con-diff-label">额外工时</span>
                <strong className="con-diff-value">
                  <Icon name="arrow-up" />
                  <span>{renderNumText(formatMarginalWork(target.marginalVillagerSeconds), NUM_UNIT_RE)}</span>
                </strong>
              </div>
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
            <div className="con-applied">
              <span className="con-applied-label">生效来源：</span>
              <ul className="con-applied-list">
                {result.applied.map((label, i) => (
                  <li key={`${label}-${i}`}>{label}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="con-disclaimer">按普通村民同时到场估算，未计往返工地、阻挡、分批到场、战斗或维修。</p>
        </div>
      </section>

      {taskKey && target.forgone !== null && gatherRate !== null && forgoneDiff && (
        <section className="ds-panel construction-card construction-loss-card" data-testid="construction-forgone-card">
          <div className="con-section-head">
            <h2>原任务停采估算</h2>
            <span className="con-section-meta">
              单程 <span className="num nw">{taskDistance} 格</span>，每人每秒约采{' '}
              <span className="num nw">{fmtRate(gatherRate)}</span> {taskLabel}。
            </span>
          </div>
          <div className="con-kpi-primary-grid">
            <div className="con-kpi-tile">
              <span className="con-kpi-label">总少采</span>
              <strong className="con-loss-value num nw" data-testid="construction-forgone-total">
                {fmtMax2(target.forgone)} {taskLabel}
              </strong>
            </div>
            <div className="con-kpi-tile">
              <span className="con-kpi-label">
                较 <span className="num nw">{baseline.builders} 人</span>基准
              </span>
              <strong className="con-loss-value" data-testid="construction-forgone-diff">
                {renderNumText(forgoneDiff.text, NUM_UNIT_RE)}
              </strong>
            </div>
          </div>
          {result.gather && result.gather.applied.length > 0 && (
            <p className="note con-gather-notes">
              采集修正：{result.gather.applied.map((x) => x.label).join('；')}
            </p>
          )}
          <p className="note">停采量独立核对，不折为早完工收益。</p>
        </section>
      )}

      <section className="ds-panel construction-card" aria-labelledby="construction-table-title">
        <div className="con-section-head">
          <h2 id="construction-table-title">人数对照</h2>
          <span className="con-section-meta">横条越短，完工越快</span>
        </div>
        <div className="con-rows" data-testid="construction-rows">
          {result.rows.map((row) => {
            const isCurrent = row.builders === target.builders;
            const isBaseline = row.builders === baseline.builders;
            const rowSaved = formatSavedTimeDiff(row.saved);
            const barWidth = durationBarPercent(row.seconds, result.single!);
            return (
              <article
                key={row.builders}
                data-testid={`construction-row-${row.builders}`}
                className={`con-row${isCurrent ? ' is-current' : ''}${isBaseline ? ' is-baseline' : ''}`}
              >
                <div className="con-row-top">
                  <div className="con-row-title">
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
                  <div>
                    <dt>总工时</dt>
                    <dd className="num nw">{fmtMax2(row.villagerSeconds)} 村民秒</dd>
                  </div>
                  <div>
                    <dt>较基准</dt>
                    <dd>{renderNumText(rowSaved.text, NUM_UNIT_RE)}</dd>
                  </div>
                  {row.forgone !== null && (
                    <div>
                      <dt>停采</dt>
                      <dd className="num nw">
                        {fmtMax2(row.forgone)} {taskLabel}
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            );
          })}
        </div>
        <div className="con-rows-foot">
          <button
            type="button"
            className="btn construction-return-btn"
            data-testid="construction-return-builders"
            onClick={onReturnToBuilders}
          >
            <Icon name="arrow-up" />
            返回施工人数
          </button>
        </div>
      </section>

      <div className="con-source-links">
        <a
          href="https://github.com/SFTtech/openage/blob/master/doc/reverse_engineering/game_mechanics/build_speed.md"
          target="_blank"
          rel="noreferrer"
        >
          公开多人施工规则
        </a>
        <span aria-hidden="true">·</span>
        <Link to={`/building/${config.buildingId}`}>返回建筑详情</Link>
      </div>
    </div>
  );
}
