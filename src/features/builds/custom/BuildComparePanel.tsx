/** 双方案 7 组指标并排对照面板：桌面语义表 + 600px 以下 7 张移动对照小卡（issue 1846）。 */
import type { ReactNode } from 'react';
import { buildOrders } from '../../../data/buildOrders';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import type { BuildComparisonReport, CompareSlotSource, CompareTone } from './buildCompare';
import type { CompareMilestoneBadgeKind } from './buildCompareSlots';
import type { SavedCustomBuild } from './savedBuildsStore';

function encodeSlotValue(source: CompareSlotSource): string {
  if (source.kind === 'current') return 'current';
  if (source.kind === 'saved') return `saved:${source.id}`;
  if (source.kind === 'sandbox_custom') return source.savedId ? `saved:${source.savedId}` : 'sandbox_custom';
  return `template:${source.boId}`;
}

function decodeSlotValue(raw: string, fallbackCiv: string): CompareSlotSource {
  if (raw === 'current') return { kind: 'current' };
  if (raw.startsWith('saved:')) return { kind: 'saved', id: raw.slice(6) };
  return { kind: 'template', boId: raw.slice(9), civ: fallbackCiv };
}

const toneClass = (tone: CompareTone) => (tone === 'good' ? 'is-good' : tone === 'warn' ? 'is-warn' : 'is-neutral');

const NUM_UNIT_TOKEN_RE =
  /(约\s*\d+:\d{2}(?:\.\d)?|>\d+:\d{2}|第\s*\d+\s*步|费率\s*\d+%|B\s*[+-][\d,]+(?:\.\d+)?|[+-]?[\d,]+(?:\.\d+)?\s*(?:村民秒|食|木|金|石|手|民|人口|人|处|格|羊|牛|猪|浆果|鹿|座|个|套|分钟|秒|条|%))/g;

/** 为所有「数字+单位 / 时刻 / 费率 / 步号」词元包上 .num.nw，确保 360px 窄屏仅在分隔符处换行、数字与单位绝不跨行拆断。 */
function renderNumUnitText(text: string): ReactNode {
  const parts = text.split(NUM_UNIT_TOKEN_RE);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={idx} className="num nw">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function renderCompareCell(text: string, badge?: CompareMilestoneBadgeKind): ReactNode {
  const inner = renderNumUnitText(text);
  if (!badge) return inner;
  return <span className={`ds-pill sbx-tri-badge is-${badge.replaceAll('_', '-')}`}>{inner}</span>;
}

export function BuildComparePanel({
  hideSlotPickers = false,
  hasCurrent,
  currentLabel,
  savedItems,
  slotA,
  slotB,
  report,
  defaultCivForTemplate,
  onChangeSlotA,
  onChangeSlotB,
  onSwap,
}: {
  hideSlotPickers?: boolean;
  hasCurrent: boolean;
  currentLabel: string;
  savedItems: readonly SavedCustomBuild[];
  slotA: CompareSlotSource;
  slotB: CompareSlotSource;
  report: BuildComparisonReport | null;
  defaultCivForTemplate: string;
  onChangeSlotA: (next: CompareSlotSource) => void;
  onChangeSlotB: (next: CompareSlotSource) => void;
  onSwap: () => void;
}) {
  const renderSlotSelect = (id: string, label: string, value: CompareSlotSource, onChange: (next: CompareSlotSource) => void, fallbackCiv: string) => (
    <div className="cbo-cmp-slot">
      <label htmlFor={id} className="cbo-label ds-muted-xs">
        {label}
      </label>
      <select
        id={id}
        value={encodeSlotValue(value)}
        onChange={(e) => {
          if (e.target.value === 'sandbox_custom') return;
          onChange(decodeSlotValue(e.target.value, fallbackCiv));
        }}
      >
        {value.kind === 'sandbox_custom' && !value.savedId && <option value="sandbox_custom">{value.label ?? '当前沙盘自由推演方案'}</option>}
        {hasCurrent && <option value="current">{currentLabel}</option>}
        {savedItems.length > 0 && (
          <optgroup label="本地收藏方案">
            {savedItems.map((item) => (
              <option key={item.id} value={`saved:${item.id}`}>
                {item.name}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="社区经典模板（8 套）">
          {buildOrders.map((bo) => (
            <option key={bo.id} value={`template:${bo.id}`}>
              模板：{bo.name.zh}
            </option>
          ))}
        </optgroup>
      </select>
      {value.kind === 'template' && (
        <div className="cbo-cmp-tpl-civ">
          <label htmlFor={`${id}-civ`} className="cbo-label ds-muted-xs">
            模板文明
          </label>
          <CivPicker
            id={`${id}-civ`}
            label={`${label}模板文明`}
            value={value.civ === 'Generic' ? '' : value.civ}
            none="通用文明"
            compactTrigger
            onChange={(en) => onChange({ ...value, civ: en || 'Generic' })}
          />
        </div>
      )}
    </div>
  );

  return (
    <section className="cbo-cmp-panel ds-card ds-grid" aria-labelledby="cbo-cmp-heading">
      <div className="cbo-section-head ds-row-wrap">
        <Icon name="scale" />
        <h3 id="cbo-cmp-heading">双方案对照（B − A）</h3>
        <span className="note">均按当前版本与固定数据实时重算，不改动原模板</span>
      </div>

      {!hideSlotPickers && (
        <div className="cbo-cmp-slots ds-grid-2">
          {renderSlotSelect('cbo-cmp-slot-a', 'A 基准方案', slotA, onChangeSlotA, defaultCivForTemplate)}
          <button type="button" className="cbo-cmp-swap" onClick={onSwap}>
            <Icon name="arrow-left-right" /> 交换 A/B
          </button>
          {renderSlotSelect('cbo-cmp-slot-b', 'B 对照方案', slotB, onChangeSlotB, report?.slotA.conditions.civ ?? defaultCivForTemplate)}
        </div>
      )}

      {!report ? (
        <p className="note">请先选择两套可对比的方案（自定义方案或社区经典模板）。</p>
      ) : (
        <>
          <div className={`ds-surface-2 ds-row cbo-cmp-cond${report.hasConditionDiff ? ' is-warn' : ''}`} role="status">
            <Icon name={report.hasConditionDiff ? 'triangle-alert' : 'info'} />
            <div>
              <strong>{report.hasConditionDiff ? '可比条件摘要（存在策略差异）' : '可比条件摘要'}</strong>
              <p>
                A：{report.slotA.conditions.civZh} · {report.slotA.conditions.mapLabel} · 走距{' '}
                <span className="num nw">{report.slotA.conditions.walkTiles} 格</span> · {renderNumUnitText(report.slotA.conditions.naturalFood)} · 自动补房
                {report.slotA.conditions.autoHouses ? '开' : '关'} · {report.slotA.conditions.marketStrategy}
              </p>
              <p>
                B：{report.slotB.conditions.civZh} · {report.slotB.conditions.mapLabel} · 走距{' '}
                <span className="num nw">{report.slotB.conditions.walkTiles} 格</span> · {renderNumUnitText(report.slotB.conditions.naturalFood)} · 自动补房
                {report.slotB.conditions.autoHouses ? '开' : '关'} · {report.slotB.conditions.marketStrategy}
              </p>
              {report.hasConditionDiff && <p className="cbo-cmp-cond-diff">差异项：{renderNumUnitText(report.conditionDiffs.join('；'))}。</p>}
            </div>
          </div>

          <div className="cbo-cmp-table-wrap">
            <table className="cbo-cmp-table">
              <thead>
                <tr>
                  <th scope="col">指标</th>
                  <th scope="col">
                    方案 A · {report.slotA.label}
                    {report.slotA.calcBasisLabel && <small className="cbo-cmp-th-basis ds-field-label">{report.slotA.calcBasisLabel}</small>}
                  </th>
                  <th scope="col">
                    方案 B · {report.slotB.label}
                    {report.slotB.calcBasisLabel && <small className="cbo-cmp-th-basis ds-field-label">{report.slotB.calcBasisLabel}</small>}
                  </th>
                  <th scope="col">差值（B − A）</th>
                </tr>
              </thead>
              {report.groups.map((grp) => (
                <tbody key={grp.id}>
                  <tr className="cbo-cmp-grp-row">
                    <th colSpan={3} scope="colgroup">
                      {grp.title}
                      {grp.basisNote && <span className="cbo-cmp-basis-note ds-field-label">{renderNumUnitText(grp.basisNote)}</span>}
                    </th>
                    <td>
                      <span className={`cbo-pill num nw ${toneClass(grp.summaryTone)}`}>{grp.summaryDiff}</span>
                    </td>
                  </tr>
                  {grp.rows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{renderNumUnitText(row.label)}</th>
                      <td className="num">{renderCompareCell(row.valueA, row.badgeA)}</td>
                      <td className="num">{renderCompareCell(row.valueB, row.badgeB)}</td>
                      <td>
                        <span className={`cbo-cmp-diff num${row.diff.includes('（') ? '' : ' nw'} ${toneClass(row.tone)}`}>{renderNumUnitText(row.diff)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>

          <div className="cbo-cmp-cards" aria-label={`双方案 ${report.groups.length} 组移动对照卡片`}>
            {report.groups.map((grp) => (
              <article className="cbo-cmp-card ds-subcard ds-grid-sm" key={grp.id}>
                <header className="cbo-cmp-card-head ds-row-wrap-between">
                  <h4>{grp.title}</h4>
                  <span className={`cbo-pill num nw ${toneClass(grp.summaryTone)}`}>{grp.summaryDiff}</span>
                </header>
                {grp.basisNote && <p className="note cbo-cmp-card-note">{renderNumUnitText(grp.basisNote)}</p>}
                <dl className="cbo-cmp-card-rows ds-grid-sm">
                  {grp.rows.map((row) => (
                    <div className="cbo-cmp-card-row" key={row.id}>
                      <dt>
                        <span>{renderNumUnitText(row.label)}</span>
                        <span className={`cbo-cmp-diff num${row.diff.includes('（') ? '' : ' nw'} ${toneClass(row.tone)}`}>{renderNumUnitText(row.diff)}</span>
                      </dt>
                      <dd>
                        <div className="cbo-cmp-ab">
                          <span>
                            <small>A</small> <strong className="num">{renderCompareCell(row.valueA, row.badgeA)}</strong>
                          </span>
                          <span>
                            <small>B</small> <strong className="num">{renderCompareCell(row.valueB, row.badgeB)}</strong>
                          </span>
                        </div>
                      </dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
