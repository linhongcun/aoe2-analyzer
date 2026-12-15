/** 把文本中的数字及紧邻单位包成不换行等宽数字，供长句状态文案复用。 */
const NUM_TOKEN_RE = /(\d+(?:\.\d+)?(?:[–-]\d+(?:\.\d+)?)?(?:\s*(?:人|档|秒|件|局|项|个单位|个实体|个|%))?)(?![A-Za-z0-9])/g;

export function NumericText({ text }: { text: string }) {
  return (
    <>
      {text.split(NUM_TOKEN_RE).map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="num nw">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}
