import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { entityCivLink } from '../../../domain/civRoute';
import {
  applyCatalogView,
  CATALOG_UNIQUE_COLLAPSE_THRESHOLD,
  catalogGroup,
  catalogQueryMatch,
  rowMembership,
  unitRowAvailability,
  type CatalogGroup,
  type CatalogMembership,
  type CatalogScope,
} from '../../../domain/buildingDetailView';
import type { FamilyEntry } from '../../../domain/family';
import type { Tech, Unit } from '../../../domain/types';
import { trainingAtBuilding } from '../../../domain/unitTrainingSites';
import { Icon } from '../../../shared/ui/Icon';
import { TechLink, UnitLink } from '../../../shared/ui/art';

const GROUP_LABEL: Record<CatalogGroup, string> = { common: '通用', unique: '独特', regional: '区域' };
const FLAG: Record<CatalogMembership, string> = { in: '目录含有', out: '目录不含', unknown: '名单未知' };

interface Line {
  key: string;
  group: CatalogGroup;
  membership: CatalogMembership | null;
  noElite: boolean;
  inScope: boolean;
  match: boolean;
  node: ReactNode;
  owners: string;
  soleOwner: string | null;
}

interface UnitTrainingContext {
  building: number;
  requestedCiv?: string;
  techs: Readonly<Record<number, Tech>>;
}

function ownerText(civs: readonly string[] | undefined): string {
  if (!civs?.length || civs.length > 4) return '';
  return civs.map((name) => civByEn(name)?.zh ?? name).join('、');
}

function soleOwner(civs: readonly string[] | undefined): string | null {
  return civs?.length === 1 ? (civs[0] ?? null) : null;
}

function named(entry: FamilyEntry): Pick<Unit, 'zh' | 'en' | 'py' | 'pyi'>[] {
  return [entry.u, ...(entry.elite ? [entry.elite] : [])];
}

function unitLine(entry: FamilyEntry, civ: string | null, query: string, context?: UnitTrainingContext): Line {
  const { u, elite } = entry;
  const base = {
    key: `u${u.id}`,
    group: catalogGroup(u.type),
    match: catalogQueryMatch(named(entry), query),
    owners: ownerText(u.civs),
    soleOwner: soleOwner(u.civs),
  };
  const training = context && trainingAtBuilding(u, context.building);
  if (!context || !training) {
    const { membership, noElite } = unitRowAvailability(u.civs, elite, civ);
    return {
      ...base,
      membership,
      noElite,
      inScope: true,
      node: noElite ? (
        <span className="bd-row-name ds-row">
          <UnitLink u={u} />
          <span className="bd-flag" data-state="no-elite">
            无精锐
          </span>
        </span>
      ) : (
        <UnitLink u={u} elite={elite} />
      ),
    };
  }

  const selected = context.requestedCiv ?? civ;
  const ownerInScope = selected && training.civs.includes(selected) ? selected : undefined;
  const contexts = ownerInScope ? [ownerInScope] : training.civs.length <= 2 ? training.civs : [undefined];
  const showInScope = !selected || !!ownerInScope || (civ !== null && !training.onlyInOwner);
  const inScope = training.civs.length > 0 && showInScope;
  const tech = training.tech === undefined ? undefined : context.techs[training.tech];
  return {
    ...base,
    inScope,
    match: base.match && inScope,
    membership: rowMembership([training.civs], selected),
    noElite: false,
    owners: ownerText(training.civs),
    soleOwner: soleOwner(training.civs),
    node: (
      <>
        {contexts.map((owner) => {
          const label = !ownerInScope && (selected || contexts.length > 1) && owner ? (civByEn(owner)?.zh ?? owner) : undefined;
          return (
            <div className="bd-training-forms" key={owner ?? 'all'}>
              <UnitLink u={u} civ={owner} civLabel={label} />
              {elite && trainingAtBuilding(elite, context.building)?.civs.some((name) => !owner || name === owner) && (
                <UnitLink u={elite} civ={owner} civLabel={label} />
              )}
            </div>
          );
        })}
        {training.tech !== undefined && (
          <p className="bd-training-condition">
            {tech ? (
              <>
                研究 <Link to={entityCivLink('tech', tech.id, ownerInScope ?? training.civs[0])}>{tech.zh}</Link> 后可训练
              </>
            ) : (
              '需研究相应科技'
            )}
          </p>
        )}
      </>
    ),
  };
}

export function BuildingCatalog({
  id,
  title,
  empty,
  units,
  techs,
  civ,
  unitTraining,
}: {
  id: string;
  title: string;
  empty: string;
  units?: readonly FamilyEntry[];
  techs?: readonly Tech[];
  civ: string | null;
  unitTraining?: UnitTrainingContext;
}) {
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [panel, setPanel] = useState<{ civ: string | null; all: boolean; uniqueOpen: boolean }>({
    civ,
    all: false,
    uniqueOpen: false,
  });
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scopeToggleRef = useRef<HTMLButtonElement>(null);
  if (panel.civ !== civ) {
    setPanel({ civ, all: false, uniqueOpen: false });
  }
  const showAll = panel.civ === civ && panel.all;
  const uniqueOpen = panel.civ === civ && panel.uniqueOpen;

  const isUnits = units !== undefined;
  const civZh = civ ? (civByEn(civ)?.zh ?? civ) : null;
  const requestedCivZh = unitTraining?.requestedCiv ? (civByEn(unitTraining.requestedCiv)?.zh ?? unitTraining.requestedCiv) : null;
  const effectiveQuery = composing ? '' : query;
  const hasQuery = effectiveQuery.trim().length > 0;

  const lines: Line[] = units
    ? units.map((entry) => unitLine(entry, civ, effectiveQuery, unitTraining))
    : (techs ?? []).map((tech) => ({
        key: `t${tech.id}`,
        group: catalogGroup(tech.type),
        membership: rowMembership([tech.civs], civ),
        noElite: false,
        inScope: true,
        match: catalogQueryMatch([tech], effectiveQuery),
        node: <TechLink t={tech} />,
        owners: ownerText(tech.civs),
        soleOwner: soleOwner(tech.civs),
      }));

  const scope: CatalogScope = !civ ? 'union' : showAll ? 'all' : 'civ';

  if (!lines.length) {
    return (
      <section className="bd-section ds-card" id={id} aria-label={title} data-scope={scope}>
        <h2>{title}</h2>
        <p className="note">{empty}</p>
      </section>
    );
  }

  if (!civ && requestedCivZh && lines.every((line) => !line.inScope)) {
    return (
      <section className="bd-section ds-card" id={id} aria-label={title} data-scope="union">
        <h2>{title}</h2>
        <p className="note">{requestedCivZh}没有这座建筑，生产条目不适用。</p>
      </section>
    );
  }

  const view = applyCatalogView(lines, scope);
  const groups = (['common', 'unique', 'regional'] as const)
    .map((group) => {
      const rows = view.shown.filter((row) => row.group === group);
      const collapsible = view.scope === 'union' && !hasQuery && group === 'unique' && rows.length > CATALOG_UNIQUE_COLLAPSE_THRESHOLD;
      return { group, rows, collapsible, collapsed: collapsible && !uniqueOpen };
    })
    .filter((group) => group.rows.length > 0);

  const shownCount = groups.reduce((sum, group) => sum + (group.collapsed ? 0 : group.rows.length), 0);
  const showEmpty = !view.shown.length && !view.unknown.length;
  const showAllMatches = showEmpty && view.scope === 'civ' && hasQuery && view.otherMatches > 0;

  const handleToggleScope = () => {
    setPanel({ civ, all: !showAll, uniqueOpen: false });
  };

  const handleShowAllMatches = () => {
    setPanel({ civ, all: true, uniqueOpen: false });
    scopeToggleRef.current?.focus();
  };

  return (
    <section className="bd-section ds-card" id={id} aria-label={title} data-scope={view.scope}>
      <div className="bd-section-head ds-wrap">
        <h2>{title}</h2>
        <p className="bd-count ds-text2-sm" data-t="catalog-count" data-available={view.available ?? undefined} data-total={view.total} data-shown={shownCount}>
          {civZh ? (
            <>
              {civZh}可用 <span className="num nw">{view.available} 项</span>
              {' · '}全文明共 <span className="num nw">{view.total} 项</span>
            </>
          ) : (
            <>
              全文明共 <span className="num nw">{view.total} 项</span>
            </>
          )}
          {hasQuery && (
            <>
              {' · '}匹配 <span className="num nw">{shownCount} 项</span>
            </>
          )}
        </p>
      </div>
      <div className="bd-find ds-row-wrap">
        <input
          ref={searchInputRef}
          type="search"
          aria-label={`查找${title}的名称或拼音`}
          placeholder="中文、英文或拼音"
          value={query}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={(event) => {
            setComposing(false);
            setQuery(event.currentTarget.value);
          }}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query.length > 0 && (
          <button
            type="button"
            className="bd-btn bd-clear-search"
            data-t="catalog-clear-search"
            onClick={() => {
              setQuery('');
              searchInputRef.current?.focus();
            }}
          >
            清空
          </button>
        )}
        {civZh && (
          <button type="button" ref={scopeToggleRef} className="bd-btn bd-scope-toggle" data-t="catalog-scope-toggle" onClick={handleToggleScope}>
            {showAll ? (
              <span>仅看{civZh}可用</span>
            ) : (
              <span>
                查看全部 <span className="num">{view.total}</span> 项
              </span>
            )}
          </button>
        )}
      </div>
      {showEmpty && (
        <div className="bd-empty ds-row-wrap ds-text2-sm" data-t="catalog-empty">
          <p role="status" aria-live="polite">
            {showAllMatches ? (
              <>
                {civZh}可用条目中没有匹配的名称；全文明目录另有 <span className="num nw">{view.otherMatches} 项</span>匹配。
              </>
            ) : hasQuery ? (
              '没有匹配的名称。'
            ) : civZh ? (
              <>
                {civZh}在这座建筑没有{isUnits ? '可生产的单位' : '可研究的科技'}；全文明目录共 <span className="num nw">{view.total} 项</span>。
              </>
            ) : (
              '没有可显示的条目。'
            )}
          </p>
          {showAllMatches && (
            <button type="button" className="bd-btn bd-scope-toggle" data-t="catalog-all-matches" onClick={handleShowAllMatches}>
              查看全目录匹配项
            </button>
          )}
        </div>
      )}
      {groups.map((group) => (
        <div key={group.group} data-t="catalog-group" data-group={group.group}>
          {group.collapsible ? (
            <div className="bd-group-head ds-row-wrap-between">
              <h3>
                {GROUP_LABEL[group.group]}（<span className="num nw">{group.rows.length}</span>）
              </h3>
              <button
                type="button"
                className="bd-btn bd-group-toggle"
                data-t="catalog-unique-toggle"
                aria-expanded={uniqueOpen}
                onClick={() => setPanel({ civ, all: false, uniqueOpen: !uniqueOpen })}
              >
                {uniqueOpen ? (
                  <>
                    <span>收起</span>
                    <Icon name="chevron-up" />
                  </>
                ) : (
                  <>
                    <span>
                      展开 <span className="num">{group.rows.length}</span> 项
                    </span>
                    <Icon name="chevron-down" />
                  </>
                )}
              </button>
            </div>
          ) : (
            <h3>
              {GROUP_LABEL[group.group]}（<span className="num nw">{group.rows.length}</span>）
            </h3>
          )}
          {group.collapsed ? (
            <p className="bd-kicker bd-group-hint">
              {isUnits
                ? '各文明的独特单位默认收起。在上方选择文明可直接看它的条目，也可以直接搜名称。'
                : '各文明的独特科技默认收起。在上方选择文明可直接看它的条目，也可以直接搜名称。'}
            </p>
          ) : (
            <div className="bd-rows ds-grid-2-sm">
              {group.rows.map((row) => (
                <CatalogLine key={row.key} row={row} scope={view.scope} civ={civ} />
              ))}
            </div>
          )}
        </div>
      ))}
      {!!view.unknown.length && (
        <div data-t="catalog-unknown">
          <p className="bd-kicker">
            另有 <span className="num nw">{view.unknown.length} 项</span>名单未知，未计入{civZh}可用。
          </p>
          <div className="bd-rows ds-grid-2-sm">
            {view.unknown.map((row) => (
              <CatalogLine key={row.key} row={row} scope={view.scope} civ={civ} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function CatalogLine({ row, scope, civ }: { row: Line; scope: CatalogScope; civ: string | null }) {
  const showFlag = row.membership !== null && (scope === 'all' || row.membership === 'unknown');
  const showOwners = row.group !== 'common' && !!row.owners && !(scope === 'civ' && civ !== null && row.soleOwner === civ);
  return (
    <div className="bd-row ds-row-wrap" data-t="catalog-row" data-membership={row.membership ?? 'union'} data-elite={row.noElite ? 'none' : undefined}>
      {row.node}
      {showFlag && row.membership && (
        <span className="bd-flag" data-state={row.membership}>
          {FLAG[row.membership]}
        </span>
      )}
      {showOwners && <small className="bd-owners ds-muted-sm">{row.owners}</small>}
    </div>
  );
}
