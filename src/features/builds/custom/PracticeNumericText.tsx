const NUMERIC_TOKEN = /(-?\d+(?::\d{2})?(?:\.\d+)?(?:\s*(?:秒|分钟|人|步|木|食|金|石|项))?)/g;

/** 中文操作文案中的数字与紧邻单位统一包裹 .num.nw，普通文字仍按自然语义换行。 */
export function PracticeNumericText({ text }: { readonly text: string }) {
  const parts = text.split(NUMERIC_TOKEN).filter((part) => part.length > 0);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="num nw">
            {part}
          </span>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}
