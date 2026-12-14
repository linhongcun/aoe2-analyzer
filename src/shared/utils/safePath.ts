function isControlOrBidi(char: string): boolean {
  const cp = char.codePointAt(0) ?? 0;
  return cp <= 31 || (cp >= 127 && cp <= 159) || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069);
}

/** 单个路径段的容错解码；畸形百分号编码原样保留，绝不抛 URIError。 */
export function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** 供界面展示的逐段安全路径：控制字符与双向隔离字符替换为空缺符号。 */
export function safeDisplayPathname(pathname: string): string {
  const decoded = pathname
    .split('/')
    .map((segment) => safeDecodeSegment(segment))
    .join('/');
  return [...decoded].map((char) => (isControlOrBidi(char) ? '�' : char)).join('');
}
