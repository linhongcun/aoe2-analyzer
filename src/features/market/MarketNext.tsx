/** 追加下一组试算区（统一置于全部主卡之后，中性弱化层级，不含 data-market-critical，issue 2626）。 */
import { Fragment } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { planLetter, type MarketCompletionPreview, type MarketCompletionTextPart } from './marketView';

function CopyParts({ parts }: { parts: readonly MarketCompletionTextPart[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.numeric ? (
          <span className="num nw" key={`${part.text}-${index}`}>
            {part.text}
          </span>
        ) : (
          <Fragment key={`${part.text}-${index}`}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

export function MarketNextPanel({
  preview,
  planIndex,
  editing = false,
}: {
  preview: MarketCompletionPreview;
  planIndex?: number;
  editing?: boolean;
}) {
  return (
    <div className={`market-next is-${preview.tone}`}>
      {planIndex !== undefined && (
        <p className="market-next-plan">
          <strong>方案 {planLetter(planIndex)}</strong>
          {editing && <span className="market-editing-pill">编辑中</span>}
        </p>
      )}
      <p className="market-next-conclusion">
        <Icon name={preview.tone === 'good' ? 'check' : 'info'} className="ic market-next-icon" />
        <strong>
          <CopyParts parts={preview.copy.conclusionParts} />
        </strong>
      </p>
      <p className="market-next-support">
        <CopyParts parts={preview.copy.supportParts} />
      </p>
    </div>
  );
}

export function MarketNextCompare({
  entries,
  heading,
}: {
  entries: readonly { index: number; preview: MarketCompletionPreview; editing: boolean }[];
  heading: string;
}) {
  return (
    <section className="market-next-compare-wrap" aria-label={heading}>
      <div className="market-next-head">
        <h3>{heading}</h3>
        <p>沿用各案最后一单的方向和资源，试算再做 1 组。不计入本单。</p>
      </div>
      <div className={`market-next-compare${entries.length === 1 ? ' is-single' : ''}`}>
        {entries.map(({ index, preview, editing }) => (
          <MarketNextPanel preview={preview} planIndex={entries.length > 1 ? index : undefined} editing={editing && entries.length > 1} key={index} />
        ))}
      </div>
    </section>
  );
}
