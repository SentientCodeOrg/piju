import { describe, expect, it } from 'vitest';
import { TransportError, httpTransport, publicTransport, type Fetch } from '../transport';

function fakeFetch(answer: {
  status?: number;
  headers?: Record<string, string>;
  text?: string;
  throws?: unknown;
}) {
  const calls: { url: string; init: Parameters<Fetch>[1] }[] = [];

  const fetch: Fetch = async (url, init) => {
    calls.push({ url, init });

    if (answer.throws) {
      throw answer.throws;
    }

    return {
      status: answer.status ?? 200,
      headers: {
        forEach(visit: (value: string, key: string) => void) {
          for (const [key, value] of Object.entries(answer.headers ?? {})) {
            visit(value, key);
          }
        },
      },
      async text() {
        return answer.text ?? '';
      },
    };
  };

  return { fetch, calls };
}

const options = (fetch: Fetch) => ({ baseUrl: 'https://web.piju.app', token: '7|tok', fetch });

describe('the transport', () => {
  it('attaches the bearer token, and it is the only place that does', async () => {
    const { fetch, calls } = fakeFetch({ text: '{"ok":true}' });

    await httpTransport(options(fetch))({
      method: 'GET', path: '/api/v1/tasks/sync', headers: { 'X-Tenant-Id': '4' },
    });

    expect(calls[0].init.headers.Authorization).toBe('Bearer 7|tok');
    expect(calls[0].init.headers['X-Tenant-Id']).toBe('4');
    expect(calls[0].url).toBe('https://web.piju.app/api/v1/tasks/sync');
  });

  it('names the app on every request when told which one it is', async () => {
    const { fetch, calls } = fakeFetch({ text: '{}' });

    await httpTransport({ ...options(fetch), client: 'desktop/0.1.9' })({ method: 'GET', path: '/api/v1/tasks/sync', headers: {} });
    await httpTransport(options(fetch))({ method: 'GET', path: '/api/v1/tasks/sync', headers: {} });

    expect(calls[0].init.headers['X-Piju-Client']).toBe('desktop/0.1.9');
    expect(calls[1].init.headers).not.toHaveProperty('X-Piju-Client');
  });

  it('builds the query string from the request', async () => {
    const { fetch, calls } = fakeFetch({ text: '{}' });

    await httpTransport(options(fetch))({
      method: 'GET', path: '/api/v1/tasks/sync', query: { cursor: 'a b/c+d' }, headers: {},
    });

    expect(calls[0].url).toBe('https://web.piju.app/api/v1/tasks/sync?cursor=a+b%2Fc%2Bd');
  });

  it('sends a JSON body only when there is one', async () => {
    const { fetch, calls } = fakeFetch({ text: '{}' });
    const transport = httpTransport(options(fetch));

    await transport({ method: 'GET', path: '/x', headers: {} });
    await transport({ method: 'POST', path: '/x', headers: {}, body: { commands: [] } });

    expect(calls[0].init.body).toBeUndefined();
    expect(calls[1].init.body).toBe('{"commands":[]}');
  });

  it('lower-cases the headers, which is what every reader of them expects', async () => {
    const { fetch } = fakeFetch({ headers: { 'x-tenant-id': '4', 'x-idempotent-replay': '1' }, text: '{}' });

    const response = await httpTransport(options(fetch))({ method: 'GET', path: '/x', headers: {} });

    expect(response.headers['x-tenant-id']).toBe('4');
  });

  it('hands back a 500 as an answer rather than throwing', async () => {
    const { fetch } = fakeFetch({ status: 503, text: '' });

    // A transport that threw here would turn every server error into an
    // unbounded retry of a write the server had already refused.
    const response = await httpTransport(options(fetch))({ method: 'POST', path: '/x', headers: {} });

    expect(response.status).toBe(503);
    expect(response.body).toBeNull();
  });

  it('hands back an HTML error page as text rather than throwing', async () => {
    const { fetch } = fakeFetch({ status: 502, text: '<html>Bad Gateway</html>' });

    const response = await httpTransport(options(fetch))({ method: 'POST', path: '/x', headers: {} });

    expect(response.status).toBe(502);
    expect(response.body).toBe('<html>Bad Gateway</html>');
  });

  it('throws only when there was no answer at all', async () => {
    const { fetch } = fakeFetch({ throws: new Error('Network request failed') });

    // The whole queue stands on this distinction: a rejection means "may or may
    // not have reached the server, keep the key and send again".
    await expect(httpTransport(options(fetch))({ method: 'POST', path: '/x', headers: {} }))
      .rejects.toThrow(TransportError);
  });

  it('falls back to the runtime’s own fetch', () => {
    // React Native and Node both have one; the option exists so a test can
    // supply its own, not because the fallback is doubtful.
    expect(() => httpTransport({ baseUrl: 'https://x', token: 't' })).not.toThrow();
  });

  it('refuses to be built where there is no fetch at all', () => {
    const real = globalThis.fetch;

    // @ts-expect-error — putting the runtime back below.
    delete globalThis.fetch;

    try {
      expect(() => httpTransport({ baseUrl: 'https://x', token: 't' })).toThrow(/No fetch/);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('the credential', () => {
  it('cannot be overridden by the request', async () => {
    const { fetch, calls } = fakeFetch({ text: '{}' });

    await httpTransport(options(fetch))({
      method: 'GET',
      path: '/x',
      headers: { Authorization: 'Bearer somebody-elses', Accept: 'text/html' },
    });

    // ⚠️ `...request.headers` used to be spread AFTER the Authorization line,
    // which made "attached here and nowhere else" a convention rather than a
    // guarantee: a request carrying the key would have sent a different
    // credential, or none, with no error anywhere.
    expect(calls[0].init.headers.Authorization).toBe('Bearer 7|tok');
    // Everything else the request asks for still wins.
    expect(calls[0].init.headers.Accept).toBe('text/html');
  });
});

describe('the body it sends', () => {
  /**
   * ⚠️ WITHOUT THIS HEADER LARAVEL DOES NOT PARSE THE BODY AT ALL, and every
   * field reads back as null — which arrives as "the email field is required"
   * about an address the reader can see they typed.
   */
  it('says the body is JSON whenever there is one', async () => {
    const sent: { url: string; init: Record<string, unknown> }[] = [];

    const transport = publicTransport({
      baseUrl: 'https://web.piju.test',
      fetch: (async (url: string, init: Record<string, unknown>) => {
        sent.push({ url, init });

        return {
          status: 200,
          headers: { forEach: () => undefined },
          text: async () => '{"success":true}',
        };
      }) as never,
    });

    await transport({ method: 'POST', path: '/api/v1/tokens', headers: {}, body: { email: 'a@b.test' } });

    const headers = (sent[0].init.headers ?? {}) as Record<string, string>;

    expect(headers['Content-Type']).toBe('application/json');
    expect(sent[0].init.body).toBe('{"email":"a@b.test"}');
  });

  it('says nothing about a body a GET does not have', async () => {
    const sent: Record<string, unknown>[] = [];

    const transport = publicTransport({
      baseUrl: 'https://web.piju.test',
      fetch: (async (_url: string, init: Record<string, unknown>) => {
        sent.push(init);

        return { status: 200, headers: { forEach: () => undefined }, text: async () => '{}' };
      }) as never,
    });

    await transport({ method: 'GET', path: '/api/v1/workspaces', headers: {} });

    expect((sent[0].headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  /** ⚠️ AND STILL NO CREDENTIAL, WHICH IS THE WHOLE POINT OF THIS TRANSPORT. */
  it('sends no Authorization at all', async () => {
    const sent: Record<string, unknown>[] = [];

    const transport = publicTransport({
      baseUrl: 'https://web.piju.test',
      fetch: (async (_url: string, init: Record<string, unknown>) => {
        sent.push(init);

        return { status: 200, headers: { forEach: () => undefined }, text: async () => '{}' };
      }) as never,
    });

    await transport({ method: 'POST', path: '/api/v1/tokens', headers: {}, body: {} });

    expect((sent[0].headers as Record<string, string>).Authorization).toBeUndefined();
  });
});
