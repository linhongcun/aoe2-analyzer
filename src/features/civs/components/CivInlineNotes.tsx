/** 文明详情页精准内联轻注（Issue 1649：仅挂载于 5 国 6 处加成或套件挂点，不改动单位侧 InsightSlot） */
import type { CivInsightItem, InsightPart } from '../../../domain/insights';
import { Icon } from '../../../shared/ui/Icon';

function InlineParts({ parts }: { parts: readonly InsightPart[] }) {
  return (
    <>
      {parts.map((part, index) => {
        if (typeof part === 'string') return <span key={index}>{part}</span>;
        if ('num' in part) {
          return (
            <span className="num" key={index}>
              {part.num}
            </span>
          );
        }
        return (
          <span className="nw" key={index}>
            <InlineParts parts={part.nw} />
          </span>
        );
      })}
    </>
  );
}

export function CivInlineNotes({ items, variant }: { items: readonly CivInsightItem[]; variant: 'bonus' | 'kit' }) {
  if (items.length === 0) return null;
  return (
    <div className={`civ-inline-note${variant === 'kit' ? ' is-kit' : ''}`} data-testid="civ-inline-note" data-anchor-kind={variant}>
      <Icon name="lightbulb" className="ic civ-inline-note-ic" />
      <div className="civ-inline-note-body ds-stack-md">
        {items.map((item) => (
          <p key={item.id} className="civ-inline-note-line" data-testid="civ-inline-note-item" data-insight-id={item.id}>
            <InlineParts parts={item.parts} />
          </p>
        ))}
      </div>
    </div>
  );
}
