/** Read a page for an embedded surface without changing the current route. */
export async function readInertiaPage<Props>(
  href: string,
  component: string,
  { only, version, signal }: { only?: readonly string[]; version?: string | null; signal?: AbortSignal } = {},
): Promise<Props> {
  if (version === undefined) {
    const seed = document.querySelector('script[data-page]')?.textContent;
    version = seed ? JSON.parse(seed).version : null;
  }
  const response = await fetch(href, {
    headers: {
      ...(typeof version === 'string' && version ? { 'X-Inertia-Version': version } : {}),
      ...(only ? { 'X-Inertia-Partial-Component': component, 'X-Inertia-Partial-Data': only.join(',') } : {}),
      'X-Inertia': 'true',
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'text/html, application/xhtml+xml',
    },
    credentials: 'same-origin',
    signal,
  });
  if (!response.ok || response.redirected || !response.headers.has('X-Inertia')) throw new Error('page');
  const page = await response.json();
  if (page.component !== component) throw new Error('page');
  return page.props;
}
