/** A bounded trail travels with Focus visits, just like its existing skip list. */
export function focusHistory(url: string, skipHref: string | null, taskId: number | undefined) {
  const current = new URL(url, 'https://piju.invalid');
  const back = (current.searchParams.get('back') ?? '').split(',').filter(id => /^[1-9]\d*$/.test(id)).slice(-50);
  const path = (value: URL) => value.pathname + value.search;
  let next: string | null = null;
  if (skipHref && taskId !== undefined) {
    const target = new URL(skipHref, current);
    target.searchParams.set('back', [...back, String(taskId)].slice(-50).join(','));
    next = path(target);
  }
  let previous: string | null = null;
  if (back.length) {
    const id = back.pop()!;
    current.searchParams.set('task', id);
    current.searchParams.set('skip', (current.searchParams.get('skip') ?? '').split(',').filter(value => value && value !== id).join(','));
    if (back.length) current.searchParams.set('back', back.join(','));
    else current.searchParams.delete('back');
    previous = path(current);
  }
  return { next, previous };
}
