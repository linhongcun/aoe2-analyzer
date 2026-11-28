import { Fragment } from 'react';

const APPLIED_NUM_RE = /(×\d+(?:\.\d+)?|[+\u2212-]\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)*%)/g;

/** Issue 1531 共享「已计入」标签渲染：对倍率与百分比套用 .num.nw，避免窄屏拆行。 */
export function AppliedText({ items }: { items: readonly string[] }) {
  return (
    <>
      {items.map((item, idx) => (
        <Fragment key={`${idx}-${item}`}>
          {idx > 0 && '；'}
          {item.split(APPLIED_NUM_RE).map((part, partIdx) =>
            partIdx % 2 === 1 ? (
              <span className="num nw" key={partIdx}>
                {part}
              </span>
            ) : (
              part
            ),
          )}
        </Fragment>
      ))}
    </>
  );
}
