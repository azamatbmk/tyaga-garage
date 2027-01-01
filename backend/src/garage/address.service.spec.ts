import { AddressService } from './address.service.js';

describe('address suggestions', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('prefers formatted addresses and keeps the key on the server', async () => {
    vi.stubEnv('YANDEX_SUGGEST_API_KEY', 'sample-key');
    const suggestion = { address: { formatted_address: 'Владикавказ, улица Мира' } };
    const mock = vi.fn(async (_url: URL) =>
      Response.json({
        results: [suggestion, null, {}, suggestion, { address: { formatted_address: 42 } }],
      }),
    );
    vi.stubGlobal('fetch', mock);
    const api = new AddressService();
    const text = 'Мира & 1';
    expect(await api.suggest('user', text)).toEqual({
      available: true,
      addresses: [suggestion.address.formatted_address],
    });
    const url = mock.mock.calls[0]?.[0];
    expect(url?.hostname).toBe('suggest-maps.yandex.ru');
    expect(url?.searchParams.get('text')).toBe(text);
    expect(url?.searchParams.get('apikey')).toBe('sample-key');
  });

  it('keeps street suggestions with title and subtitle and handles rate limits', async () => {
    vi.stubEnv('YANDEX_SUGGEST_API_KEY', 'sample-key');
    const mock = vi.fn(async () =>
      Response.json({
        results: [
          { title: { text: 'Проспект Мира' }, subtitle: { text: 'Владикавказ' } },
          { title: { text: 'X'.repeat(121) } },
          { subtitle: { text: 'No title' } },
        ],
      }),
    );
    vi.stubGlobal('fetch', mock);
    const api = new AddressService();
    await api.suggest('user', 'Ми');
    expect(mock).not.toHaveBeenCalled();
    expect((await api.suggest('user', 'Мир')).addresses).toEqual(['Проспект Мира, Владикавказ']);
    for (let i = 1; i < 60; i++) await api.suggest('user', 'Мир');
    await expect(api.suggest('user', 'Мир')).rejects.toThrow(/слишком много/i);
    expect((await api.suggest('other', 'Мир')).available).toBe(true);
  });

  it('allows manual input without a key or on upstream errors', async () => {
    const mock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', mock);
    vi.stubEnv('YANDEX_SUGGEST_API_KEY', '');
    const api = new AddressService();
    expect((await api.suggest('user', 'Мира')).available).toBe(false);
    expect(mock).not.toHaveBeenCalled();
    vi.stubEnv('YANDEX_SUGGEST_API_KEY', 'sample-key');
    expect((await api.suggest('user', 'Мира')).available).toBe(false);
  });
});
