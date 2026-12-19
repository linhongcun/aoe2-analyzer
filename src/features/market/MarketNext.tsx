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
  critical,
}: {
  preview: MarketCompletionPreview;
  planIndex?: number;
  editing?: boolean;
  critical?: number;
}) {
  return (
    <div className={`market-next is-${preview.tone}`} data-market-critical={critical}>
      {planIndex !== undefined && (
        <p className="market-next-plan">
          <strong>方案 {planLetter(planIndex)}</strong>
          {editing && <span className="market-editing-pill">编辑中</span>}
        </p>
      )}
      <p className="market-next-conclusion">
        <Icon name={preview.tone === 'good' ? 'check' : 'triangle-alert'} className="ic market-next-icon" />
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

export function MarketNextCompare({ entries }: { entries: readonly { index: number; preview: MarketCompletionPreview; editing: boolean }[] }) {
  return (
    <div className="market-next-compare" data-market-critical="next-compare">
      {entries.map(({ index, preview, editing }) => (
        <MarketNextPanel preview={preview} planIndex={index} editing={editing} key={index} />
      ))}
    </div>
  );
}
