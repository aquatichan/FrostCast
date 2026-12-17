import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../../../api/advice';

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://frostcast.test/api/advice', {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: 'frostcast.test', 'x-forwarded-for': headers.ip ?? '1.1.1.1', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const good = { summary: 'Air -10 C.', ids: ['go_inside_now', 'cover_face'] };

describe('/api/advice', () => {
  beforeEach(() => { vi.stubEnv('ANTHROPIC_API_KEY', 'test-key'); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('GET reports whether a key is set, without revealing it', async () => {
    expect(await (await handler(new Request('https://frostcast.test/api/advice'))).json()).toEqual({ ready: true });
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
    expect(await (await handler(new Request('https://frostcast.test/api/advice'))).json()).toEqual({ ready: false });
  });

  it('says no_key when the server has no key', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
    const r = await handler(post(good));
    expect(r.status).toBe(503);
    expect((await r.json()).code).toBe('no_key');
  });

  it('refuses other sites', async () => {
    const r = await handler(post(good, { origin: 'https://evil.example' }));
    expect(r.status).toBe(403);
  });

  it('rejects bad bodies before calling the AI', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    expect((await handler(post('not json', { ip: '2.2.2.2' }))).status).toBe(400);
    expect((await handler(post({ summary: 'x', ids: ['DROP TABLE'] }, { ip: '2.2.2.2' }))).status).toBe(400);
    expect((await handler(post({ summary: 'x'.repeat(9000), ids: ['a'] }, { ip: '2.2.2.2' }))).status).toBe(413);
    expect(f).not.toHaveBeenCalled();
  });

  it('passes the AI text through on success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ content: [{ type: 'text', text: '{"advice_id":"cover_face","reason":"Nose first."}' }] })));
    const r = await handler(post(good, { origin: 'https://frostcast.test', ip: '3.3.3.3' }));
    expect(r.status).toBe(200);
    expect((await r.json()).text).toContain('cover_face');
  });

  it('maps upstream failures to codes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 529 })));
    expect((await (await handler(post(good, { ip: '4.4.4.4' }))).json()).code).toBe('upstream');
    vi.stubGlobal('fetch', vi.fn(async () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; }));
    expect((await (await handler(post(good, { ip: '4.4.4.5' }))).json()).code).toBe('timeout');
  });

  it('rate limits bursts from one address', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ content: [{ type: 'text', text: 'x' }] })));
    const codes: number[] = [];
    for (let i = 0; i < 14; i++) codes.push((await handler(post(good, { ip: '5.5.5.5' }))).status);
    expect(codes.slice(0, 12).every((c) => c === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });
});
