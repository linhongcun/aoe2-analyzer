/**
 * 原语 4 Layer 1：来源表与含 min–max 极值的 5 列距离口径对照表（Issue 1995）。
 * 桌面端 (>720px) 渲染语义 <table>；移动端 (<=720px) 自动转为语义 <ul> 堆叠卡，实测 0px 横滑。
 */
import type { ReactNode } from 'react';
import { useMediaQuery } from '../../../shared/ui/ToolShell';
import type { ProvenanceBasisRow } from '../mapProvenanceRows';
import { getDistanceBasisMeta } from '../mapWorkbenchFormat';

export interface ProvenanceSourceRowItem {
  readonly key: string;
  readonly item: ReactNode;
  readonly badgeTone: string;
  readonly badgeLabel: string;
  readonly desc: ReactNode;
}

export interface MapProvenanceBasisTableProps {
  readonly sourceRows: readonly ProvenanceSourceRowItem[];
  readonly basisRows: readonly ProvenanceBasisRow[];
  readonly basisTitle: string;
  readonly tierHeader: string;
}

export function MapProvenanceBasisTable({ sourceRows, basisRows, basisTitle, tierHeader }: MapProvenanceBasisTableProps) {
  const isNarrow = useMediaQuery('(max-width: 720px)', false);

  return (
    <div className="map-prov-tables ds-stack-md">
      {isNarrow ? (
        <ul className="map-prov-stack-list ds-list-reset" aria-label="物理模型来源与口径说明">
          {sourceRows.map((row) => (
            <li key={row.key} className="map-prov-stack-card ds-subcard">
              <div className="map-prov-stack-head ds-row-wrap-between">
                <strong className="map-prov-stack-title">{row.item}</strong>
                <span className={`map-wb-pill map-wb-pill-${row.badgeTone} nw`}>{row.badgeLabel}</span>
              </div>
              <p className="map-prov-stack-desc">{row.desc}</p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="map-wb-table-wrap" tabIndex={0} aria-label="物理模型来源与口径说明表">
          <table className="map-wb-prov-table">
            <thead>
              <tr>
                <th>数据项</th>
                <th>口径分类</th>
                <th>固定来源与边界说明</th>
              </tr>
            </thead>
            <tbody>
              {sourceRows.map((row) => (
                <tr key={row.key}>
                  <td>{row.item}</td>
                  <td>
                    <span className={`map-wb-pill map-wb-pill-${row.badgeTone} nw`}>{row.badgeLabel}</span>
                  </td>
                  <td>{row.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4 className="map-wb-dist-table-head ds-title-sm">{basisTitle}</h4>

      {isNarrow ? (
        <ul className="map-prov-stack-list ds-list-reset" data-testid="map-distance-basis-table" aria-label={basisTitle}>
          {basisRows.map((row) => {
            const b = getDistanceBasisMeta(row.basis);
            return (
              <li key={row.id} className="map-prov-stack-card ds-subcard" data-dist-row={row.id}>
                <div className="map-prov-stack-head ds-row-wrap-between">
                  <strong className="map-prov-stack-title">{row.label}</strong>
                  <span className={`map-wb-pill map-wb-pill-${b.tone} nw`}>{b.label}</span>
                </div>
                <dl className="map-prov-stack-kv">
                  <div>
                    <dt>{tierHeader}</dt>
                    <dd className="num nw">{row.tierText}</dd>
                  </div>
                  <div>
                    <dt>实测极值 min–max</dt>
                    <dd className="num nw">{row.extremeText}</dd>
                  </div>
                </dl>
                <p className="map-prov-stack-desc">{row.note}</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="map-wb-table-wrap" tabIndex={0} aria-label={basisTitle}>
          <table className="map-wb-prov-table" data-testid="map-distance-basis-table">
            <thead>
              <tr>
                <th>路段 / 指标</th>
                <th>口径</th>
                <th>{tierHeader}</th>
                <th>实测极值 min–max</th>
                <th>直线下界与口径说明</th>
              </tr>
            </thead>
            <tbody>
              {basisRows.map((row) => {
                const b = getDistanceBasisMeta(row.basis);
                return (
                  <tr key={row.id} data-dist-row={row.id}>
                    <td>{row.label}</td>
                    <td>
                      <span className={`map-wb-pill map-wb-pill-${b.tone} nw`}>{b.label}</span>
                    </td>
                    <td className="num nw">{row.tierText}</td>
                    <td className="num nw">{row.extremeText}</td>
                    <td>{row.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
