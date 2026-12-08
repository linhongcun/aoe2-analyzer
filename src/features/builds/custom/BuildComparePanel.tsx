/** 双方案精简 6-8 行关键指标对照表：桌面语义表 + <=600px 移动堆叠对照卡（issue 2005）。 */
import type { ReactNode } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import type { CompactComparisonReport } from './buildCompare';
import type { CompareTone } from './buildCompareSlots';
import { formatExactClockSec } from './sandboxHorizonCodec';

const toneClass = (tone: CompareTone) => (tone === 'good' ? 'is-good' : tone === 'warn' ? 'is-warn' : 'is-neutral');

const NUM_UNIT_TOKEN_RE =
  /(B\s*[+-][\d,]+(?:\.\d+)?(?:\s*(?:村民秒|人口|民|兵|手|人|食|木|金|石))?|B\s*[早晚多少]\s*(?:\d+:\d{2}(?:\.\d)?|[\d,]+(?:\.\d+)?\s*(?:村民秒|人口|民|兵|手|人))|约\s*\d+:\d{2}(?:\.\d)?|>\d+:\d{2}|第\s*\d+\s*步|费率\s*\d+%|×[\d,]+|\d+:\d{2}(?:\.\d)?|[+-]?[\d,]+(?:\.\d+)?\s*(?:TC|村民秒|食|木|金|石|手|人口|民|兵|人|处|格|羊|牛|猪|浆果|鹿|座|个|套|分钟|秒|条|%)|(?<![:\d.,])[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?|^[+-]?\d+(?:\.\d+)?(?=$|（))/g;

/** 为所有「数字+单位 / 时刻 / 费率 / B 差值词元」包上 .num.nw，确保 360px 窄屏仅在词间换行、数字与单位绝不跨行拆断。 */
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

export function BuildComparePanel({
  report,
  labelA,
  labelB,
}: {
  report: CompactComparisonReport | null;
  labelA: string;
  labelB: string;
}) {
  return (
    <section className="sbx-cmp-panel ds-card ds-grid-sm" aria-labelledby="sbx-cmp-heading">
      <header className="sbx-cmp-head ds-row-wrap">
        <div className="sbx-cmp-head-title ds-row-sm">
          <Icon name="scale" />
          <h3 id="sbx-cmp-heading">关键指标对照</h3>
          {report && report.syncClockSec !== null && (
            <span className="sbx-pill is-link num nw" data-testid="sbx-cmp-sync-clock">
              同步时刻 约 {formatExactClockSec(report.syncClockSec)}
            </span>
          )}
        </div>
        <span className="note">按当前固定数据实时重算 · 差值方向为 B − A</span>
      </header>

      {!report ? (
        <p className="note">请先选择两套可对比的方案。</p>
      ) : (
        <>
          {report.basisMismatch && (
            <p className="sbx-cmp-basis-bar ds-row" role="status" data-testid="sbx-cmp-basis-bar">
              <Icon name="info" />
              <span>方案 A 与 B 推演口径不同（经典步骤实算 vs 自由推演求解），分民配比按各自口径分列、不强行相减。</span>
            </p>
          )}

          <div className="sbx-cmp-table-wrap">
            <table className="sbx-cmp-table" data-testid="sbx-compare-table">
              <thead>
                <tr>
                  <th scope="col">指标</th>
                  <th scope="col">
                    <span className="sbx-cmp-th-side is-a">方案 A · {labelA}</span>
                    <small className="sbx-cmp-th-basis">{report.slotA.calcBasisLabel}</small>
                  </th>
                  <th scope="col">
                    <span className="sbx-cmp-th-side is-b">方案 B · {labelB}</span>
                    <small className="sbx-cmp-th-basis">{report.slotB.calcBasisLabel}</small>
                  </th>
                  <th scope="col">差值（B − A）</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.id} data-cmp-row={row.id}>
                    <th scope="row">{row.label}</th>
                    <td>{renderNumUnitText(row.valueA)}</td>
                    <td>{renderNumUnitText(row.valueB)}</td>
                    <td>
                      <span className={`sbx-cmp-diff ${toneClass(row.tone)}`}>{renderNumUnitText(row.diff)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="sbx-cmp-cards" data-testid="sbx-compare-cards" aria-label="关键指标移动对照卡">
            <div className="sbx-cmp-cards-legend">
              <div className="sbx-cmp-legend-side is-a">
                <span className="sbx-dot is-a" aria-hidden="true" />
                <div>
                  <strong>方案 A · {labelA}</strong>
                  <small>{report.slotA.calcBasisLabel}</small>
                </div>
              </div>
              <div className="sbx-cmp-legend-side is-b">
                <span className="sbx-dot is-b" aria-hidden="true" />
                <div>
                  <strong>方案 B · {labelB}</strong>
                  <small>{report.slotB.calcBasisLabel}</small>
                </div>
              </div>
            </div>

            <dl className="sbx-cmp-card-rows">
              {report.rows.map((row) => (
                <div className="sbx-cmp-card-row" key={row.id} data-cmp-card-row={row.id}>
                  <dt>
                    <span className="sbx-cmp-card-label">{row.label}</span>
                    <span className={`sbx-cmp-diff ${toneClass(row.tone)}`}>{renderNumUnitText(row.diff)}</span>
                  </dt>
                  <dd>
                    <div className="sbx-cmp-ab">
                      <div className="sbx-cmp-ab-cell is-a">
                        <small>方案 A</small>
                        <div>{renderNumUnitText(row.valueA)}</div>
                      </div>
                      <div className="sbx-cmp-ab-cell is-b">
                        <small>方案 B</small>
                        <div>{renderNumUnitText(row.valueB)}</div>
                      </div>
                    </div>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </>
      )}
    </section>
  );
}
