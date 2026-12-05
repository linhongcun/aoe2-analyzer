import { Fragment, type ReactNode } from 'react';

const EXTRA_DETAIL_RE = /(（该加成另含[^）]+）)/g;
const EXTRA_PREFIX = '（该加成另含';
const NUM_UNIT_RE =
  /(\d+(?:\.\d+)?(?:\s*[×=]\s*\d+(?:\.\d+)?)+(?:\s*(?:木|食物|食|金|石|格|人|艘|座|件|人口|倍率|%))?|[+−-]?\d+(?:\.\d+)?\s*(?:木|食物|食|金|石|格|人|艘|座|件|人口|倍率|%))/g;

function renderDefaultPlain(segment: string): ReactNode {
  const parts = segment.split(NUM_UNIT_RE);
  if (parts.length === 1) return segment;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span className="num nw" key={idx}>
        {part}
      </span>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  );
}

/** 持续生产告警中的「（该加成另含…）」与数值单位分段套 .num.nw，避免窄屏拆行。 */
export function ProductionWarningText({ text, renderPlain }: { text: string; renderPlain?: (segment: string) => ReactNode }) {
  const parts = text.split(EXTRA_DETAIL_RE);
  return (
    <>
      {parts.map((part, idx) => {
        if (idx % 2 === 1 && part.startsWith(EXTRA_PREFIX) && part.endsWith('）')) {
          const labels = part.slice(EXTRA_PREFIX.length, -1).split('、');
          return (
            <Fragment key={idx}>
              {EXTRA_PREFIX}
              {labels.map((label, labelIdx) => (
                <Fragment key={labelIdx}>
                  {labelIdx > 0 && '、'}
                  <span className="num nw">{label}</span>
                </Fragment>
              ))}
              ）
            </Fragment>
          );
        }
        return <Fragment key={idx}>{renderPlain ? renderPlain(part) : renderDefaultPlain(part)}</Fragment>;
      })}
    </>
  );
}
