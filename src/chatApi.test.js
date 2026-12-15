const chat = require('../api/chat');

function createResponse() {
  const response = {
    statusCode: null,
    body: null,
    status(code) {
      response.statusCode = code;
      return response;
    },
    json(body) {
      response.body = body;
      return response;
    },
  };
  return response;
}

beforeEach(() => {
  delete process.env.HF_TOKEN;
  delete process.env.HUGGINGFACE_TOKEN;
  delete process.env.REACT_APP_HF_TOKEN;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ choices: [] }),
  });
});

afterEach(() => {
  delete process.env.HF_TOKEN;
  delete process.env.HUGGINGFACE_TOKEN;
  delete process.env.REACT_APP_HF_TOKEN;
});

test('uses a browser token before the server token', async () => {
  process.env.HF_TOKEN = 'hf_server-token';
  const response = createResponse();

  await chat({
    method: 'POST',
    headers: { authorization: 'Bearer hf_browser-token' },
    body: { messages: [{ role: 'user', content: 'Hello' }] },
  }, response);

  expect(response.statusCode).toBe(200);
  expect(global.fetch).toHaveBeenCalledWith(
    'https://router.huggingface.co/v1/chat/completions',
    expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: 'Bearer hf_browser-token',
      }),
    }),
  );
});

test('falls back to the server token', async () => {
  process.env.HF_TOKEN = 'hf_server-token';
  const response = createResponse();

  await chat({
    method: 'POST',
    headers: {},
    body: { messages: [{ role: 'user', content: 'Hello' }] },
  }, response);

  expect(response.statusCode).toBe(200);
  expect(global.fetch).toHaveBeenCalledWith(
    'https://router.huggingface.co/v1/chat/completions',
    expect.objectContaining({
      headers: expect.objectContaining({
        Authorization: 'Bearer hf_server-token',
      }),
    }),
  );
});
