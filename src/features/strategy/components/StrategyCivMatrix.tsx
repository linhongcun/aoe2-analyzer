/** 通用 56 国三栏机制矩阵、筛选、双方对照与逐国核对表（issue 2644）。 */
import { useMemo, useRef, useState } from 'react';
import { civByEn } from '../../../data';
import type { StrategyCivHighlight, StrategyColumnMeta } from '../../../data/mapStrategies';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { StrategyColumnKey, StrategyMatrixCivRow, StrategyPairSummaryRow } from '../strategyWorkbenchContract';

export interface StrategyCivMatrixProps {
  readonly columns: readonly [StrategyColumnMeta, StrategyColumnMeta, StrategyColumnMeta];
  readonly highlights: readonly StrategyCivHighlight[];
  readonly rows56: readonly StrategyMatrixCivRow[];
  readonly pairSummary: readonly StrategyPairSummaryRow[];
  readonly selfCiv: string;
  readonly oppCiv: string;
  readonly roleLabels?: { readonly self: string; readonly opp: string };
  readonly onAssignCiv: (role: 'self' | 'opp', civEn: string) => void;
  readonly onBackToWorkbench: () => void;
}

type ColFilter = 'all' | StrategyColumnKey;

const PARTICIPATES_LABEL: Readonly<Record<string, string>> = {
  calculated: '已计入',
  'reference-only': '仅参考',
  unverified: '未核实，未计入',
};

const UNIT_NUM_RE = /(\d+(?:\.\d+)?\s*(?:HP|格\/秒|格|秒|木|金|肉|石|发|点|%))(?![A-Za-z0-9])/gu;

function renderEvidenceBasis(text: string) {
  const parts = text.split(UNIT_NUM_RE);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={idx} className="num nw">{part}</span>
    ) : (
      part
    ),
  );
}

export function StrategyCivMatrix({
  columns,
  highlights,
  rows56,
  pairSummary,
  selfCiv,
  oppCiv,
  roleLabels = { self: '己方', opp: '对手' },
  onAssignCiv,
  onBackToWorkbench,
}: StrategyCivMatrixProps) {
  const [filter, setFilter] = useState<ColFilter>('all');
  const [query, setQuery] = useState('');
  const [expandedCols, setExpandedCols] = useState<Record<StrategyColumnKey, boolean>>({ A: false, B: false, C: false });
  const [openEvidenceKey, setOpenEvidenceKey] = useState<string | null>(null);
  const [openRowEvidenceCiv, setOpenRowEvidenceCiv] = useState<string | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [announce, setAnnounce] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const normalizedQ = query.trim().toLowerCase();

  const filteredByCol = useMemo(() => {
    const out: Record<StrategyColumnKey, StrategyCivHighlight[]> = { A: [], B: [], C: [] };
    for (const h of highlights) {
      if (filter !== 'all' && h.column !== filter) continue;
      if (normalizedQ) {
        const c = civByEn(h.civ);
        const hay = `${c?.zh ?? ''} ${c?.en ?? h.civ} ${c?.py ?? ''} ${c?.pyi ?? ''} ${h.summary} ${h.condition} ${h.evidenceRef.sourceLabel}`.toLowerCase();
        if (!hay.includes(normalizedQ)) continue;
      }
      out[h.column].push(h);
    }
    return out;
  }, [highlights, filter, normalizedQ]);

  const matchedCivCount = useMemo(() => {
    const set = new Set<string>();
    for (const k of ['A', 'B', 'C'] as const) for (const h of filteredByCol[k]) set.add(h.civ);
    return set.size;
  }, [filteredByCol]);

  const assign = (role: 'self' | 'opp', civEn: string) => {
    const zh = civByEn(civEn)?.zh ?? civEn;
    onAssignCiv(role, civEn);
    setAnnounce(`已将${zh}设为${role === 'self' ? roleLabels.self : roleLabels.opp}，结果已更新。`);
  };

  const clearFilters = () => {
    setFilter('all');
    setQuery('');
    searchInputRef.current?.focus();
  };

  const visibleCols = filter === 'all' ? columns : columns.filter((c) => c.key === filter);
  const selfZh = civByEn(selfCiv)?.zh ?? selfCiv;
  const oppZh = civByEn(oppCiv)?.zh ?? oppCiv;

  return (
    <section id="strategy-civ-matrix" className="st-card st-matrix" aria-labelledby="st-matrix-heading">
      <div className="st-section-head">
        <div>
          <h2 id="st-matrix-heading" tabIndex={-1}>文明机制</h2>
          <p className="st-muted">
            <span className="num nw">56 国</span> · 按机制对照。同一文明可出现在多栏，没有专项加成也能选入对照，未核实的效果不参与计算。
          </p>
        </div>
        <button type="button" className="st-btn st-btn-ghost" onClick={onBackToWorkbench}>
          <Icon name="arrow-up" className="ic" />
          <span>回到推演台</span>
        </button>
      </div>

      <div className="st-matrix-toolbar">
        <div className="st-filter-group" role="group" aria-label="按机制筛选">
          <button type="button" className="st-chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            全部
          </button>
          {columns.map((col) => (
            <button key={col.key} type="button" className="st-chip" aria-pressed={filter === col.key} onClick={() => setFilter(col.key)}>
              {col.key} {col.title}
            </button>
          ))}
        </div>

        <label className="st-search-wrap">
          <Icon name="search" className="ic" />
          <input
            ref={searchInputRef}
            type="search"
            className="st-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索文明或机制"
            aria-label="搜索文明或机制"
          />
          {query && (
            <button type="button" className="st-search-clear" aria-label="清空搜索" onClick={() => { setQuery(''); searchInputRef.current?.focus(); }}>
              <Icon name="x" className="ic" />
            </button>
          )}
        </label>
      </div>

      <div className="st-matrix-status" role="status" aria-live="polite">
        找到 <span className="num nw">{matchedCivCount}</span> 个文明{announce ? ` · ${announce}` : ''}
      </div>

      {matchedCivCount === 0 ? (
        <div className="st-empty-box">
          <p>没有匹配的文明机制。</p>
          <button type="button" className="st-btn st-btn-secondary" onClick={clearFilters}>清除筛选</button>
        </div>
      ) : (
        <div className={`st-cols-grid${visibleCols.length === 1 ? ' is-single' : ''}`}>
          {visibleCols.map((col) => {
            const list = filteredByCol[col.key];
            const isExpanded = filter !== 'all' || Boolean(normalizedQ) || expandedCols[col.key];
            const repSet = new Set(col.representativeCivs);
            const ordered = [...list].sort((a, b) => Number(repSet.has(b.civ)) - Number(repSet.has(a.civ)));
            const shown = isExpanded ? ordered : ordered.slice(0, 2);
            const hiddenCount = Math.max(0, ordered.length - shown.length);
            return (
              <div key={col.key} className="st-col-bucket">
                <div className="st-col-head">
                  <div>
                    <h3>
                      <span className="st-col-key">{col.key}</span> {col.title}
                      {col.exactCivSet && <span className="st-col-badge num nw">{col.exactCivSet.length} 国</span>}
                    </h3>
                    <p className="st-muted-xs">{col.subtitle}</p>
                  </div>
                </div>

                <div className="st-col-cards">
                  {shown.map((item) => {
                    const civ = civByEn(item.civ);
                    const zh = civ?.zh ?? item.civ;
                    const cardKey = `${col.key}:${item.civ}`;
                    const evOpen = openEvidenceKey === cardKey;
                    const isSelf = item.civ === selfCiv;
                    const isOpp = item.civ === oppCiv;
                    return (
                      <article key={cardKey} className={`st-civ-card${isSelf ? ' is-self' : ''}${isOpp ? ' is-opp' : ''}`}>
                        <div className="st-civ-card-head">
                          <span className="st-civ-id">
                            {civ && <CivIcon c={civ} />}
                            <strong>{zh}</strong>
                          </span>
                          <span className="st-civ-tags">
                            {isSelf && <span className="st-role-tag is-self">{roleLabels.self}</span>}
                            {isOpp && <span className="st-role-tag is-opp">{roleLabels.opp}</span>}
                          </span>
                        </div>
                        <p className="st-civ-summary">{item.summary}</p>
                        <p className="st-civ-cond">{item.condition}</p>
                        <div className="st-civ-actions">
                          <button type="button" className="st-mini-btn" aria-pressed={isSelf} aria-label={`将${zh}设为${roleLabels.self}`} onClick={() => assign('self', item.civ)}>
                            设为{roleLabels.self}
                          </button>
                          <button type="button" className="st-mini-btn" aria-pressed={isOpp} aria-label={`将${zh}设为${roleLabels.opp}`} onClick={() => assign('opp', item.civ)}>
                            设为{roleLabels.opp}
                          </button>
                          <button
                            type="button"
                            className="st-mini-btn"
                            aria-expanded={evOpen}
                            aria-label={`查看${zh}依据`}
                            onClick={() => setOpenEvidenceKey(evOpen ? null : cardKey)}
                          >
                            依据
                          </button>
                        </div>
                        {evOpen && (() => {
                          const rowHit = rows56.find((r) => r.civEn === item.civ);
                          const evDetail = rowHit?.evidenceItems.find((e) => e.id === cardKey);
                          return (
                            <dl className="st-evidence-dl">
                              {evDetail ? (
                                <>
                                  <div><dt>对象</dt><dd>{evDetail.subject}</dd></div>
                                  <div><dt>适用条件</dt><dd>{evDetail.condition}</dd></div>
                                  <div><dt>实际数值</dt><dd>{renderEvidenceBasis(evDetail.dataBasis)}</dd></div>
                                  <div><dt>数据来源</dt><dd>{evDetail.sourceLabel}（{evDetail.version}）</dd></div>
                                  <div>
                                    <dt>是否计入</dt>
                                    <dd>
                                      {PARTICIPATES_LABEL[evDetail.participates]}
                                      {evDetail.uncalculatedReason ? ` · ${evDetail.uncalculatedReason}` : ''}
                                    </dd>
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div><dt>适用条件</dt><dd>{item.condition}</dd></div>
                                  <div><dt>数据依据</dt><dd>{item.evidenceRef.sourceLabel}（DE 188329）</dd></div>
                                  <div>
                                    <dt>是否计入</dt>
                                    <dd>
                                      {PARTICIPATES_LABEL[item.participates]}
                                      {item.uncalculatedReason ? ` · ${item.uncalculatedReason}` : ''}
                                    </dd>
                                  </div>
                                </>
                              )}
                            </dl>
                          );
                        })()}
                      </article>
                    );
                  })}
                </div>

                {filter === 'all' && !normalizedQ && ordered.length > 2 && (
                  <button
                    type="button"
                    className="st-expand-btn"
                    aria-expanded={expandedCols[col.key]}
                    onClick={() => setExpandedCols((prev) => ({ ...prev, [col.key]: !prev[col.key] }))}
                  >
                    {expandedCols[col.key] ? '收起本栏' : `展开本栏（其余 ${hiddenCount} 项）`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="st-pair-compare" aria-label="当前双方对照">
        <h3>双方对照：{selfZh} 与 {oppZh}</h3>
        <div className="st-pair-grid">
          {pairSummary.map((row) => (
            <div key={row.label} className="st-pair-row">
              <span className="st-pair-label">{row.label}</span>
              <span className="st-pair-val"><strong>{selfZh}：</strong>{row.selfValue}</span>
              <span className="st-pair-val"><strong>{oppZh}：</strong>{row.oppValue}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="st-56-wrap">
        <button
          type="button"
          className="st-expand-btn"
          aria-expanded={tableOpen}
          aria-controls="strategy-56-table"
          onClick={() => setTableOpen((v) => !v)}
        >
          <span>逐国核对 · 56 国</span>
          <Icon name={tableOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>

        {tableOpen && (
          <div id="strategy-56-table" className="st-56-grid-wrap">
            <p className="st-muted-xs">按文明核对当前时代的准入和基础值，具体修正见依据。</p>
            <div className="st-56-grid">
              {rows56.map((row) => {
                const isSelf = row.civEn === selfCiv;
                const isOpp = row.civEn === oppCiv;
                return (
                  <article key={row.civEn} className={`st-56-card${isSelf ? ' is-self' : ''}${isOpp ? ' is-opp' : ''}`}>
                    <div className="st-civ-card-head">
                      <span className="st-civ-id">
                        <CivIcon c={{ en: row.civEn }} />
                        <strong>{row.civZh}</strong>
                      </span>
                      <span className="st-civ-tags">
                        {isSelf && <span className="st-role-tag is-self">{roleLabels.self}</span>}
                        {isOpp && <span className="st-role-tag is-opp">{roleLabels.opp}</span>}
                      </span>
                    </div>
                    <ul className="st-56-lines">
                      <li><span className="st-col-key">{columns[0].key}</span> {row.cols[0]}</li>
                      <li><span className="st-col-key">{columns[1].key}</span> {row.cols[1]}</li>
                      <li><span className="st-col-key">{columns[2].key}</span> {row.cols[2]}</li>
                    </ul>
                    <div className="st-civ-actions">
                      <button type="button" className="st-mini-btn" aria-pressed={isSelf} aria-label={`将${row.civZh}设为${roleLabels.self}`} onClick={() => assign('self', row.civEn)}>设为{roleLabels.self}</button>
                      <button type="button" className="st-mini-btn" aria-pressed={isOpp} aria-label={`将${row.civZh}设为${roleLabels.opp}`} onClick={() => assign('opp', row.civEn)}>设为{roleLabels.opp}</button>
                      {row.evidenceItems.length > 0 && (
                        <button
                          type="button"
                          className="st-mini-btn"
                          aria-expanded={openRowEvidenceCiv === row.civEn}
                          aria-label={`查看${row.civZh}依据`}
                          onClick={() => setOpenRowEvidenceCiv(openRowEvidenceCiv === row.civEn ? null : row.civEn)}
                        >
                          依据
                        </button>
                      )}
                    </div>
                    {openRowEvidenceCiv === row.civEn && row.evidenceItems.length > 0 && (
                      <div className="st-56-evidence">
                        {row.evidenceItems.map((evDetail) => (
                          <dl key={evDetail.id} className="st-evidence-dl">
                            <div><dt>对象</dt><dd>{evDetail.subject}</dd></div>
                            <div><dt>适用条件</dt><dd>{evDetail.condition}</dd></div>
                            <div><dt>实际数值</dt><dd>{renderEvidenceBasis(evDetail.dataBasis)}</dd></div>
                            <div><dt>数据来源</dt><dd>{evDetail.sourceLabel}（{evDetail.version}）</dd></div>
                            <div>
                              <dt>是否计入</dt>
                              <dd>
                                {PARTICIPATES_LABEL[evDetail.participates]}
                                {evDetail.uncalculatedReason ? ` · ${evDetail.uncalculatedReason}` : ''}
                              </dd>
                            </div>
                          </dl>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
