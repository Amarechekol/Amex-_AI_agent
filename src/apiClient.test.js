import { postJson } from './apiClient';

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
});

test('posts JSON and merges caller headers', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ result: 'ok' }),
  });

  await expect(postJson('/api/test', { value: 1 }, { Authorization: 'Bearer token' })).resolves.toEqual({
    result: 'ok',
  });
  expect(global.fetch).toHaveBeenCalledWith('/api/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer token',
    },
    body: JSON.stringify({ value: 1 }),
  });
});

test('throws the API error detail for unsuccessful responses', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 429,
    json: async () => ({ error: 'Rate limit exceeded' }),
  });

  await expect(postJson('/api/test', {})).rejects.toThrow('Rate limit exceeded');
});

test('handles an unreadable error response', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 502,
    json: async () => { throw new Error('invalid JSON'); },
  });

  await expect(postJson('/api/test', {})).rejects.toThrow('Request failed with status 502.');
});
