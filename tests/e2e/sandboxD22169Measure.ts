import type { CDPSession, Page } from '@playwright/test';

export interface TextLineMeasure {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
  text: string;
  topInArea?: number;
  leftInArea?: number;
  topInRow?: number;
  leftInRow?: number;
}

export interface AreaMeasure {
  x: number;
  y: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
  width: number;
  height: number;
  paddingLeft: number;
  paddingRight: number;
  contentLeft: number;
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
  lineHeightPx: number | null;
  lineCount: number;
  lines: TextLineMeasure[];
  topInRow?: number;
  leftInRow?: number;
  contentLeftInRow?: number;
}

export interface StepRowMeasure {
  step: number;
  dataStep: number;
  label: string;
  expanded: boolean;
  className: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minHeight: number;
  paddingTop: number;
  paddingBottom: number;
  paddingLeft: number;
  paddingRight: number;
  gap: number;
  liBorderLeft: number;
  noteGapAfterTime: number;
  noteOnFirstFlexLine: boolean;
  number: AreaMeasure | null;
  time: AreaMeasure | null;
  note: AreaMeasure | null;
  reason: AreaMeasure | null;
}

export interface StepsMeasure {
  state: 'fresh' | 'stale' | 'unknown';
  rowCount: number;
  allCollapsed: boolean;
  expandedSteps: number[];
  totalHeight: number;
  rowWidths: number[];
  timeContentLefts: number[];
  noteLefts: number[];
  steps: {
    present: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
  };
  result: {
    present: boolean;
    className: string;
    x: number;
    width: number;
    borderLeft: number;
    borderRight: number;
    paddingLeft: number;
    paddingRight: number;
  };
  viewport: { innerWidth: number; innerHeight: number; devicePixelRatio: number; scrollX: number; scrollY: number; scrollWidth: number; scrollHeight: number };
  tokens: { space2: number; space3: number; space4: number };
  rows: StepRowMeasure[];
}

export async function measureSteps(page: Page, exactText: boolean): Promise<StepsMeasure> {
  return (await page.evaluate((includeExactText) => {
    const measureArea = (
      el: Element | null,
    ): {
      x: number;
      y: number;
      top: number;
      right: number;
      bottom: number;
      left: number;
      width: number;
      height: number;
      paddingLeft: number;
      paddingRight: number;
      contentLeft: number;
      fontFamily: string;
      fontSize: string;
      fontWeight: string;
      lineHeight: string;
      lineHeightPx: number | null;
      lineCount: number;
      lines: {
        top: number;
        bottom: number;
        left: number;
        right: number;
        width: number;
        height: number;
        text: string;
      }[];
    } | null => {
      if (!el) return null;
      interface Line {
        top: number;
        bottom: number;
        left: number;
        right: number;
        width: number;
        height: number;
        text: string;
      }
      interface Fragment extends Line {
        order: number;
      }
      const copy = (r: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'width' | 'height'>): Line => ({
        top: r.top + scrollY,
        bottom: r.bottom + scrollY,
        left: r.left + scrollX,
        right: r.right + scrollX,
        width: r.width,
        height: r.height,
        text: '',
      });
      const overlap = (a: Line, b: Line) => {
        const amount = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return amount / Math.max(0.0001, Math.min(a.height, b.height));
      };
      const mergeFragments = (fragments: Fragment[]): Line[] => {
        const lines: (Line & { parts: Fragment[] })[] = [];
        for (const fragment of fragments.sort((a, b) => a.top - b.top || a.left - b.left || a.order - b.order)) {
          let line = lines.find((candidate) => overlap(candidate, fragment) > 0.45 || Math.abs(candidate.top - fragment.top) < 2);
          if (!line) {
            line = { ...fragment, parts: [fragment] };
            lines.push(line);
          } else {
            line.top = Math.min(line.top, fragment.top);
            line.bottom = Math.max(line.bottom, fragment.bottom);
            line.left = Math.min(line.left, fragment.left);
            line.right = Math.max(line.right, fragment.right);
            line.width = line.right - line.left;
            line.height = line.bottom - line.top;
            line.parts.push(fragment);
          }
        }
        return lines
          .sort((a, b) => a.top - b.top || a.left - b.left)
          .map((line) => ({
            top: line.top,
            bottom: line.bottom,
            left: line.left,
            right: line.right,
            width: line.width,
            height: line.height,
            text: line.parts
              .sort((a, b) => a.left - b.left || a.order - b.order)
              .map((part) => part.text)
              .join(''),
          }));
      };
      const exactLines = (): Line[] => {
        const fragments: Fragment[] = [];
        let order = 0;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const charRect = (textNode: Text, index: number) => {
          const range = document.createRange();
          range.setStart(textNode, index);
          range.setEnd(textNode, index + 1);
          const rects = [...range.getClientRects()].filter((r) => r.height > 0);
          return rects.find((r) => r.width > 0) ?? rects[0] ?? null;
        };
        const visibleCharRect = (textNode: Text, raw: string, index: number) => {
          if (!/\S/.test(raw[index] ?? '')) return null;
          const rect = charRect(textNode, index);
          return rect && rect.width > 0 ? rect : null;
        };
        const trimmedSingleRect = (textNode: Text, raw: string, whole: DOMRect) => {
          let firstRect: DOMRect | null = null;
          let lastRect: DOMRect | null = null;
          for (let index = 0; index < raw.length; index++) {
            const rect = visibleCharRect(textNode, raw, index);
            if (rect && !firstRect) firstRect = rect;
            if (rect) lastRect = rect;
          }
          if (!firstRect || !lastRect) return whole;
          return {
            top: whole.top,
            bottom: whole.bottom,
            left: firstRect.left,
            right: lastRect.right,
            width: lastRect.right - firstRect.left,
            height: whole.height,
          } as DOMRect;
        };
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const textNode = node as Text;
          const raw = textNode.data;
          if (!raw.trim()) continue;
          const whole = document.createRange();
          whole.selectNodeContents(textNode);
          const wholeRects = [...whole.getClientRects()].filter((r) => r.height > 0 && r.width > 0);
          if (!wholeRects.length) continue;
          if (wholeRects.length === 1) {
            const first = trimmedSingleRect(textNode, raw, wholeRects[0]!);
            fragments.push({ ...copy(first), text: raw, order: order++ });
            continue;
          }
          let active: Fragment | null = null;
          let pendingText = '';
          const flush = () => {
            if (active) fragments.push(active);
            active = null;
          };
          for (let index = 0; index < raw.length; index++) {
            const rect = charRect(textNode, index);
            const char = raw[index] ?? '';
            if (!rect || (rect.width === 0 && !/\S/.test(char))) {
              if (active) active.text += char;
              else pendingText += char;
              continue;
            }
            const piece: Fragment = { ...copy(rect), text: pendingText + char, order: order++ };
            pendingText = '';
            if (active && overlap(active, piece) > 0.45) {
              active.text += piece.text;
              active.top = Math.min(active.top, piece.top);
              active.bottom = Math.max(active.bottom, piece.bottom);
              active.left = Math.min(active.left, piece.left);
              active.right = Math.max(active.right, piece.right);
              active.width = active.right - active.left;
              active.height = active.bottom - active.top;
            } else {
              flush();
              active = piece;
            }
          }
          flush();
        }
        return mergeFragments(fragments);
      };
      const roughLineCount = (): number => {
        const fragments: Fragment[] = [];
        let order = 0;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const textNode = node as Text;
          if (!textNode.data.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(textNode);
          for (const rect of [...range.getClientRects()].filter((r) => r.height > 0 && r.width > 0))
            fragments.push({ ...copy(rect), text: '', order: order++ });
        }
        return mergeFragments(fragments).length;
      };
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const parsedLineHeight = Number.parseFloat(style.lineHeight);
      const lines = includeExactText ? exactLines() : [];
      return {
        x: rect.x + scrollX,
        y: rect.y + scrollY,
        top: rect.top + scrollY,
        right: rect.right + scrollX,
        bottom: rect.bottom + scrollY,
        left: rect.left + scrollX,
        width: rect.width,
        height: rect.height,
        paddingLeft: Number.parseFloat(style.paddingLeft) || 0,
        paddingRight: Number.parseFloat(style.paddingRight) || 0,
        contentLeft: rect.left + scrollX + (Number.parseFloat(style.paddingLeft) || 0),
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        lineHeightPx: Number.isFinite(parsedLineHeight) ? parsedLineHeight : null,
        lineCount: includeExactText ? lines.length : roughLineCount(),
        lines,
      };
    };
    const steps = document.querySelector('.cbo-result .tl-steps') ?? document.querySelector('.tl-steps');
    const rows = steps ? [...steps.querySelectorAll('.tl-step')] : [];
    const stepsRect = steps?.getBoundingClientRect();
    const result = steps?.closest('.cbo-result');
    const resultRect = result?.getBoundingClientRect();
    const resultStyle = result ? getComputedStyle(result) : null;
    const mapped = rows.map((row, index) => {
      const rect = row.getBoundingClientRect();
      const style = getComputedStyle(row);
      const li = row.closest('li');
      const liStyle = li ? getComputedStyle(li) : null;
      const rowX = rect.x + scrollX;
      const rowY = rect.y + scrollY;
      type MeasuredArea = NonNullable<ReturnType<typeof measureArea>>;
      type OffsetLine = MeasuredArea['lines'][number] & { topInArea: number; leftInArea: number; topInRow: number; leftInRow: number };
      type OffsetArea = MeasuredArea & { topInRow: number; leftInRow: number; contentLeftInRow: number; lines: OffsetLine[] };
      const withRowOffsets = (area: ReturnType<typeof measureArea>): OffsetArea | null => {
        if (!area) return null;
        return {
          ...area,
          topInRow: area.top - rowY,
          leftInRow: area.left - rowX,
          contentLeftInRow: area.contentLeft - rowX,
          lines: area.lines.map((line) => ({
            ...line,
            topInArea: line.top - area.top,
            leftInArea: line.left - area.left,
            topInRow: line.top - rowY,
            leftInRow: line.left - rowX,
          })),
        };
      };
      const number = withRowOffsets(measureArea(row.querySelector('.i')));
      const time = withRowOffsets(measureArea(row.querySelector('.t')));
      const note = withRowOffsets(measureArea(row.querySelector('.n')));
      const reason = withRowOffsets(measureArea(row.querySelector('.r')));
      return {
        step: index + 1,
        dataStep: Number(li?.getAttribute('data-step') ?? index),
        label: row.getAttribute('aria-label') ?? '',
        expanded: row.getAttribute('aria-expanded') === 'true',
        className: li?.className ?? '',
        x: rowX,
        y: rowY,
        width: rect.width,
        height: rect.height,
        minHeight: Number.parseFloat(style.minHeight) || 0,
        paddingTop: Number.parseFloat(style.paddingTop) || 0,
        paddingBottom: Number.parseFloat(style.paddingBottom) || 0,
        paddingLeft: Number.parseFloat(style.paddingLeft) || 0,
        paddingRight: Number.parseFloat(style.paddingRight) || 0,
        gap: Number.parseFloat(style.gap) || 0,
        liBorderLeft: liStyle ? Number.parseFloat(liStyle.borderLeftWidth) || 0 : 0,
        noteGapAfterTime: note && time ? note.left - time.right : Number.NaN,
        noteOnFirstFlexLine: note && time ? note.top <= time.top + 6 : false,
        number,
        time,
        note,
        reason,
      };
    });
    const unique = (values: number[]) => [...new Set(values)];
    return {
      state: result?.classList.contains('is-stale') ? 'stale' : result ? 'fresh' : 'unknown',
      rowCount: rows.length,
      allCollapsed: rows.every((row) => row.getAttribute('aria-expanded') === 'false'),
      expandedSteps: mapped.filter((row) => row.expanded).map((row) => row.step),
      totalHeight: mapped.reduce((sum, row) => sum + row.height, 0),
      rowWidths: unique(mapped.map((row) => row.width)),
      timeContentLefts: unique(mapped.map((row) => row.time?.contentLeft ?? Number.NaN)),
      noteLefts: unique(mapped.map((row) => row.note?.left ?? Number.NaN)),
      steps: {
        present: Boolean(steps),
        x: stepsRect ? stepsRect.x + scrollX : Number.NaN,
        y: stepsRect ? stepsRect.y + scrollY : Number.NaN,
        width: stepsRect?.width ?? Number.NaN,
        height: stepsRect?.height ?? Number.NaN,
      },
      result: {
        present: Boolean(result),
        className: result?.className ?? '',
        x: resultRect ? resultRect.x + scrollX : Number.NaN,
        width: resultRect?.width ?? Number.NaN,
        borderLeft: resultStyle ? Number.parseFloat(resultStyle.borderLeftWidth) || 0 : Number.NaN,
        borderRight: resultStyle ? Number.parseFloat(resultStyle.borderRightWidth) || 0 : Number.NaN,
        paddingLeft: resultStyle ? Number.parseFloat(resultStyle.paddingLeft) || 0 : Number.NaN,
        paddingRight: resultStyle ? Number.parseFloat(resultStyle.paddingRight) || 0 : Number.NaN,
      },
      viewport: {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      },
      tokens: {
        space2: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-2')) || 0,
        space3: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-3')) || 0,
        space4: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-4')) || 0,
      },
      rows: mapped,
    };
  }, exactText)) as Promise<StepsMeasure>;
}

export interface FontUsage {
  familyName: string;
  postScriptName: string;
  isCustomFont: boolean;
  glyphCount: number;
}

export interface FontGroupUsage {
  nodeCount: number;
  aggregate: FontUsage[];
  samples: { selector: string; text: string; fonts: FontUsage[] }[];
}

interface CdpFont {
  familyName?: string;
  postScriptName?: string;
  isCustomFont?: boolean;
  glyphCount?: number;
}

function normalizeFonts(fonts: CdpFont[]): FontUsage[] {
  return fonts.map((font) => ({
    familyName: font.familyName ?? '',
    postScriptName: font.postScriptName ?? '',
    isCustomFont: Boolean(font.isCustomFont),
    glyphCount: font.glyphCount ?? 0,
  }));
}

async function platformFontsForNode(cdp: CDPSession, nodeId: number): Promise<FontUsage[]> {
  const response = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })) as { fonts?: CdpFont[] };
  return normalizeFonts(response.fonts ?? []);
}

export async function collectPlatformFonts(page: Page): Promise<Record<string, FontGroupUsage>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const documentResponse = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: { nodeId: number } };
  const selectors: Record<string, string> = {
    allSteps: '.cbo-result .tl-steps',
    stepNumbers: '.cbo-result .tl-step .i',
    stepTimes: '.cbo-result .tl-step .t',
    stepNotes: '.cbo-result .tl-step .n',
    stepReasons: '.cbo-result .tl-step .r',
    stepReasonTexts: '.cbo-result .tl-step .r .rr',
    stepReasonTails: '.cbo-result .tl-step .r .rd',
    stepNoteNumericUnits: '.cbo-result .tl-step .n .nw',
  };
  const output: Record<string, FontGroupUsage> = {};
  for (const [name, selector] of Object.entries(selectors)) {
    const query = (await cdp.send('DOM.querySelectorAll', { nodeId: documentResponse.root.nodeId, selector })) as { nodeIds: number[] };
    const texts = await page.locator(selector).evaluateAll((nodes) => nodes.map((node) => node.textContent?.replace(/\s+/g, ' ').trim() ?? ''));
    const aggregate = new Map<string, FontUsage>();
    const samples: FontGroupUsage['samples'] = [];
    for (const [index, nodeId] of query.nodeIds.entries()) {
      const fonts = await platformFontsForNode(cdp, nodeId);
      for (const font of fonts) {
        const key = `${font.familyName}\0${font.postScriptName}\0${font.isCustomFont}`;
        const existing = aggregate.get(key);
        if (existing) existing.glyphCount += font.glyphCount;
        else aggregate.set(key, { ...font });
      }
      if (samples.length < 4) samples.push({ selector, text: texts[index] ?? '', fonts });
    }
    output[name] = { nodeCount: query.nodeIds.length, aggregate: [...aggregate.values()].sort((a, b) => b.glyphCount - a.glyphCount), samples };
  }
  return output;
}

export async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      }),
  );
}

export async function waitForStableSteps(page: Page): Promise<{ stable: boolean; frames: number; signatures: string[] }> {
  const signatures: string[] = [];
  let same = 0;
  for (let frame = 0; frame < 16; frame++) {
    const signature = await page.evaluate(() =>
      [...document.querySelectorAll('.cbo-result .tl-step')]
        .map((row) => {
          const rect = row.getBoundingClientRect();
          const note = row.querySelector('.n')?.getBoundingClientRect();
          return `${rect.width},${rect.height},${note?.left},${note?.width},${note?.height}`;
        })
        .join('|'),
    );
    if (signatures.at(-1) === signature) same += 1;
    else same = 0;
    signatures.push(signature);
    if (same >= 2) return { stable: true, frames: frame + 1, signatures };
    await nextFrame(page);
  }
  return { stable: false, frames: signatures.length, signatures };
}
