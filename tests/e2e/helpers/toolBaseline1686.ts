// Unscoped wcag2a + wcag2aa on d61b77bf (after #1689). One entry per actual node.
export function frozenHits(key: string): string[][] {
  const [state, width, theme] = key.split('/');
  if ((state === '模拟目录展开' || state === '模拟目录折叠') && width === '1280' && theme === 'light') {
    return [['color-contrast', 'button[data-v=""]', '<button type="button" data-v="" class="on" aria-pressed="true">全部</button>']];
  }
  if (state !== '单位模拟 38' && state !== '单位模拟 2581') return [];
  const knight = state === '单位模拟 38';
  const options = (knight ? '<option value="3">城堡时代</option>' : '') + '<option value="4">帝王时代</option>';
  const hits = [['select-name', '#simage', `<select id="simage">${options}</select>`]];
  if (width === '360') hits.push(['scrollable-region-focusable', knight ? '#sim > .two > div:nth-child(2)' : '.two > div:nth-child(2)', '<div>']);
  if (!knight && theme === 'light')
    hits.push([
      'color-contrast',
      '.on[role="radio"][href="#/unit/2581?tab=sim"]',
      '<a role="radio" aria-checked="true" class="on" href="#/unit/2581?tab=sim">精锐</a>',
    ]);
  return hits.sort();
}
