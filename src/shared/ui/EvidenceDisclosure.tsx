import type { ReactNode, Ref, SyntheticEvent } from 'react';
import { Icon, type IconName } from './Icon';
import { NumWrappedText } from './widgets';

/** Splits text by a capturing regex; odd capture tokens render in `.num.nw`, even segments via `NumWrappedText`. */
export function RegexNumText({ text, pattern }: { text: string; pattern: RegExp }) {
  return (
    <>
      {text.split(pattern).map((part, index) =>
        index % 2 === 1 ? (
          <span className="num nw" key={index}>
            {part}
          </span>
        ) : (
          <NumWrappedText key={index} text={part} />
        ),
      )}
    </>
  );
}

/** Generic `<details>` disclosure shell for provenance, evidence, and methodology drawers. */
export function EvidenceDisclosure({
  id,
  detailsRef,
  className,
  summaryClassName,
  summary,
  testId,
  open,
  onToggle,
  children,
}: {
  id?: string;
  detailsRef?: Ref<HTMLDetailsElement>;
  className?: string;
  summaryClassName?: string;
  summary: ReactNode;
  testId?: string;
  open?: boolean;
  onToggle?: (event: SyntheticEvent<HTMLDetailsElement>) => void;
  children: ReactNode;
}) {
  return (
    <details id={id} ref={detailsRef} className={className} data-testid={testId} open={open} onToggle={onToggle}>
      <summary className={summaryClassName}>{summary}</summary>
      {children}
    </details>
  );
}

/** Data-driven list of notes or evidence strings wrapped in `NumWrappedText`, with optional empty-state copy. */
export function NotesList({
  items,
  className = 'ev-list',
  emptyText,
  emptyClassName = 'ev-neutral-note',
}: {
  items: readonly (string | ReactNode)[];
  className?: string;
  emptyText?: ReactNode;
  emptyClassName?: string;
}) {
  if (!items.length) return emptyText ? <p className={emptyClassName}>{emptyText}</p> : null;
  return (
    <ul className={className}>
      {items.map((item, i) => (
        <li key={typeof item === 'string' ? item : i}>{typeof item === 'string' ? <NumWrappedText text={item} /> : item}</li>
      ))}
    </ul>
  );
}

/** Titled evidence block with optional gap tone, custom content, or auto-wrapped string list. */
export function EvidenceBlock({
  title,
  items,
  isGap = false,
  emptyText,
  children,
}: {
  title: ReactNode;
  items?: readonly (string | ReactNode)[];
  isGap?: boolean;
  emptyText?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="ev-block">
      <h4 className={isGap ? 'ev-block-title is-gap' : 'ev-block-title'}>{title}</h4>
      {items !== undefined ? <NotesList items={items} emptyText={emptyText} /> : null}
      {children}
    </div>
  );
}

/** Standardized info box for locked / unavailable evaluation axes. */
export function EvidenceEmptyBox({ reason }: { reason: string }) {
  return (
    <div className="ev-empty-box">
      <Icon name="info" className="ic" />
      <p>
        <NumWrappedText text={reason} />
      </p>
    </div>
  );
}

/** Standardized disclosure box for active mechanics not factored into numeric scores. */
export function EvidenceUnmodeledBox({ items, title, testId }: { items: readonly string[]; title: string; testId?: string }) {
  if (!items.length) return null;
  return (
    <div className="ev-unmodeled" data-testid={testId}>
      <div className="ev-unmodeled-head">
        <span className="ev-unmodeled-pill">
          <Icon name="info" className="ic" />
          已生效 · 未折算入分值
        </span>
        <span className="ev-section-label">{title}</span>
      </div>
      <NotesList items={items} />
    </div>
  );
}

/** Reusable inline status notice bar with leading icon (never uses `.note`). */
export function StatusNoticeBar({
  visible = true,
  className = 'eval-invalid-note ds-surface ds-row',
  icon = 'info',
  testId,
  children,
}: {
  visible?: boolean;
  className?: string;
  icon?: IconName;
  testId?: string;
  children: ReactNode;
}) {
  if (!visible) return null;
  return (
    <p className={className} role="status" aria-live="polite" data-testid={testId}>
      <Icon name={icon} className="ic" />
      <span>{children}</span>
    </p>
  );
}

/** Data-driven scrollable provenance/basis table with keyboard-focusable container (`tabIndex={0}`). */
export function ProvenanceTable({
  ariaLabel,
  tableClassName = 'map-wb-prov-table',
  testId,
  headers,
  rows,
}: {
  ariaLabel: string;
  tableClassName?: string;
  testId?: string;
  headers: readonly string[];
  rows: readonly { key: string; dataAttr?: Record<string, string | undefined>; cells: readonly { content: ReactNode; className?: string }[] }[];
}) {
  return (
    <div className="map-wb-table-wrap" tabIndex={0} aria-label={ariaLabel}>
      <table className={tableClassName} data-testid={testId}>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} {...row.dataAttr}>
              {row.cells.map((cell, i) => (
                <td key={i} className={cell.className}>
                  {cell.content}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
