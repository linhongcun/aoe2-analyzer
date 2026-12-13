import type { ReactNode, Ref, SyntheticEvent } from 'react';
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
