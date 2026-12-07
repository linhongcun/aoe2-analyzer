import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { RES_ZH } from '../../../domain/ratings';
import { UNIT_COST_RESOURCES } from '../../../domain/unitCost';
import type { UnitCoreDeltaPart, UnitCoreExtendedChange, UnitCorePreviewResult } from '../../../domain/unitCorePreview';
import { fmtTrim2 } from '../../../domain/unitCorePreview';
import { RK, StatIcon, TechIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { CoreDeltaParts } from './unitCoreDeltaParts';

const AGE_SHORT: Record<number, string> = { 1: '黑暗时代', 2: '封建时代', 3: '城堡时代', 4: '帝王时代' };
const sign = (n: number) => `${n > 0 ? '+' : ''}${fmtTrim2(n)}`;
const toneClass = (tone: 'good' | 'bad') => `ud-core-delta num nw is-${tone}`;

function DeltaLine({
  label,
  base,
  value,
  parts,
  suffix = '',
}: {
  label: string;
  base: number;
  value: number;
  parts: readonly UnitCoreDeltaPart[];
  suffix?: string;
}) {
  return (
    <li className="ud-core-ext-row ds-row-wrap">
      <span className="ud-core-ext-label">{label}</span>{' '}
      <span className="ud-core-ext-val num nw">
        {fmtTrim2(value)}
        {suffix}
      </span>{' '}
      <CoreDeltaParts parts={parts} inline />{' '}
      <span className="ud-core-base-ref">
        基础{' '}
        <span className="num nw">
          {fmtTrim2(base)}
          {suffix}
        </span>
      </span>
    </li>
  );
}

function ExtendedRow({ row }: { row: UnitCoreExtendedChange }) {
  if (row.kind === 'minr') return <DeltaLine label="最小射程" base={row.base} value={row.value} parts={row.parts} />;
  if (row.kind === 'acc') return <DeltaLine label="准确度" base={row.base} value={row.value} parts={row.parts} suffix="%" />;
  if (row.kind === 'bonus') return <DeltaLine label={`对${row.vs}额外伤害`} base={row.base} value={row.value} parts={row.parts} />;
  if (row.kind === 'armc') return <DeltaLine label={`护甲类别「${row.cls}」`} base={row.base} value={row.value} parts={row.parts} />;
  if (row.kind === 'ignore-armor') {
    return (
      <li>
        <span>无视护甲</span> <span className="ud-core-delta num nw is-good">已生效</span>
      </li>
    );
  }
  if (row.kind === 'bdr') {
    return (
      <li>
        受到额外伤害减免 <span className="num nw">{row.labelText}</span>
      </li>
    );
  }
  if (row.kind === 'gar') return <DeltaLine label="运输载量" base={row.base} value={row.value} parts={row.parts} />;
  if (row.kind === 'bt') return <DeltaLine label="训练时间" base={row.base} value={row.value} parts={row.parts} suffix=" 秒" />;
  const deltaByRes = new Map(row.deltas.map((d) => [d.res, d]));
  const keys = UNIT_COST_RESOURCES.filter((res) => (row.cost[res] ?? 0) > 0 || (row.base[res] ?? 0) > 0);
  return (
    <li>
      {row.trainCount > 1 ? (
        <>
          每对有效训练价（每批 <span className="num nw">{row.trainCount} 只</span>）
        </>
      ) : (
        '单兵有效训练价'
      )}{' '}
      {keys.map((res, index) => {
        const amount = row.cost[res] ?? 0;
        const delta = deltaByRes.get(res);
        return (
          <Fragment key={res}>
            {index > 0 ? ' · ' : null}
            <span className="ud-core-cost-item ds-inline-sm">
              {RK[res] ? <StatIcon k={RK[res]} t="" /> : null}
              <span className="num nw">
                {fmtTrim2(amount)} {RES_ZH[res] ?? res}
              </span>
              {delta ? <span className={toneClass(delta.delta < 0 ? 'good' : 'bad')}>{sign(delta.delta)}</span> : null}
            </span>
          </Fragment>
        );
      })}
    </li>
  );
}

function Notice({ preview }: { preview: UnitCorePreviewResult }) {
  if (preview.mode !== 'civ-bonus') return null;
  const age = AGE_SHORT[preview.activeAge] ?? `${preview.activeAge} 时代`;
  if (preview.isZeroChangeEmpty) {
    return (
      <p className="ud-core-empty ds-row ds-text2-sm" data-t="unit-core-empty">
        <Icon name="info" />
        <span>
          {preview.civZh}在{age}对本单位无已建模的被动属性或造价加成，面板维持基础值。可切换「帝王满科技」查看满配上限。
          {preview.hasHigherAgeCivPassive ? '或在「交互配置」切换「帝王」查看高时代被动。' : ''}
        </span>
      </p>
    );
  }
  if (preview.isAgeAutoOnlyEmpty) {
    return (
      <p className="ud-core-empty ds-row ds-text2-sm" data-t="unit-core-age-auto-note">
        <Icon name="info" />
        <span>
          {preview.civZh}在{age}对本单位无额外文明被动或造价加成（以上仅含全文明通用升时代自动变化）。
          {preview.hasHigherAgeCivPassive
            ? '可在「交互配置」切换「帝王」查看高时代被动，或切换「帝王满科技」查看满配上限。'
            : '可切换「帝王满科技」查看满配上限。'}
        </span>
      </p>
    );
  }
  return null;
}

export function UnitCoreFooter({ preview, multiCiv, onOpenSim }: { preview: UnitCorePreviewResult; multiCiv: boolean; onOpenSim: () => void }) {
  const { sources } = preview;
  const hasSources = sources.civPassives.length > 0 || sources.ownTeam.length > 0 || sources.ageAuto.length > 0 || sources.appliedTechs.length > 0;
  return (
    <div className="ud-core-footer" data-t="unit-core-footer">
      <Notice preview={preview} />
      {hasSources && (
        <div className="ud-core-sources ds-grid-sm" data-t="unit-core-sources">
          {sources.civPassives.length > 0 && (
            <div className="ud-core-source-row is-civ">
              <strong>文明被动</strong>
              <ul>
                {sources.civPassives.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </div>
          )}
          {sources.ownTeam.length > 0 && (
            <div className="ud-core-source-row is-team">
              <strong>本方团队加成</strong>
              <ul>
                {sources.ownTeam.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </div>
          )}
          {sources.ageAuto.length > 0 && (
            <div className="ud-core-source-row is-auto">
              <strong>升时代自动变化</strong>
              <ul>
                {sources.ageAuto.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </div>
          )}
          {sources.appliedTechs.length > 0 && (
            <div className="ud-core-source-row is-tech">
              <strong>
                已计入科技（<span className="num nw">{sources.appliedTechs.length} 项</span>）
              </strong>
              <div className="ud-core-techs ds-wrap">
                {sources.appliedTechs.map((tech) => (
                  <Link className="ud-core-tech-chip" key={tech.id} to={`/tech/${tech.id}`} title={`${tech.zh}（${tech.en}）`}>
                    <TechIcon t={tech} />
                    <span>{tech.zh}</span>
                    {tech.kind !== 'stat' && <small>{tech.kind === 'both' ? '属性+造价' : '造价'}</small>}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {preview.extendedChanges.length > 0 && (
        <section className="ud-core-extended" aria-label="延伸属性与单兵成本变化">
          <h3>延伸属性与单兵成本变化</h3>
          <ul>
            {preview.extendedChanges.map((row, index) => (
              <ExtendedRow key={`${row.kind}-${index}`} row={row} />
            ))}
          </ul>
          {preview.hasCostOrTrainTimeChange && <p className="ud-kicker">口径：单兵有效训练价，不含一次性研究费；训练时间不含征招与建筑加速。</p>}
        </section>
      )}
      {preview.unmodeled.length > 0 && (
        <section className="ud-core-unmodeled" aria-label="未计入本面板的实战机制">
          <h3>
            <Icon name="triangle-alert" />
            未计入本面板的实战机制
          </h3>
          <div className="ud-core-unmodeled-list ds-wrap">
            {preview.unmodeled.map((item) => (
              <span className="ud-core-warn-pill ds-tone-warn" key={item.pill} title={item.detail}>
                {item.pill}
              </span>
            ))}
          </div>
        </section>
      )}
      <div className="ud-core-footer-end ds-row-between">
        <p>
          {preview.mode === 'custom'
            ? '当前已选配置与下方完整科技模拟器实时同步；累计研究费、跨文明满科技对照与圣物调节见下方。'
            : preview.mode === 'civ-bonus'
              ? '造价卡维持目录与文明被动基准；累计研究费、跨文明满科技对照与圣物调节见下方模拟器。'
              : multiCiv
                ? '已同步顶部文明上下文；造价卡维持目录与文明被动基准，累计研究费与完整对照请前往下方模拟器。'
                : '仅计入实际改变属性或造价的科技，不含弹道学/征招等无面板数值科技；造价卡维持目录与文明被动基准。'}
        </p>
        <button type="button" className="ud-btn ud-core-open-sim" data-t="unit-core-open-sim" onClick={onOpenSim}>
          在下方科技模拟器展开完整分析
          <Icon name="arrow-right" />
        </button>
      </div>
    </div>
  );
}
