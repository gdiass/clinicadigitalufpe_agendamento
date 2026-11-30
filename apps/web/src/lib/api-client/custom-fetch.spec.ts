import { afterEach, describe, expect, it, vi } from 'vitest';
import { customFetch, erroDaResposta } from './custom-fetch';

function resposta(status: number, corpo: string, contentType = 'application/problem+json') {
  return new Response(corpo, { status, headers: { 'content-type': contentType } });
}

describe('erroDaResposta', () => {
  it('devolve o ProblemDetails da API', async () => {
    const erro = await erroDaResposta(
      resposta(409, JSON.stringify({ status: 409, code: 'CONFLITO', detail: 'Horário indisponível.' })),
    );

    expect(erro).toEqual({ status: 409, code: 'CONFLITO', detail: 'Horário indisponível.' });
  });

  it('garante o status HTTP mesmo quando o JSON não traz', async () => {
    expect(await erroDaResposta(resposta(404, JSON.stringify({ message: 'x' })))).toMatchObject({ status: 404 });
  });

  it.each([
    ['corpo vazio', ''],
    ['página HTML de proxy', '<html><body>Bad Gateway</body></html>'],
    ['texto puro', 'Unauthorized'],
    ['JSON que não é objeto', '["a"]'],
  ])('com %s, devolve objeto com o status (sem perder o 401/502)', async (_caso, corpo) => {
    const erro = await erroDaResposta(new Response(corpo, { status: 502, statusText: 'Bad Gateway' }));

    expect(erro).toEqual({ status: 502, title: 'Bad Gateway' });
  });
});

describe('customFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lança o erro com status quando a resposta não é OK', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));

    await expect(customFetch('/api/v1/agenda')).rejects.toMatchObject({ status: 401 });
  });

  it('devolve data e status quando a resposta é OK', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(resposta(200, JSON.stringify({ ok: true }), 'application/json')),
    );

    await expect(customFetch('/api/v1/agenda')).resolves.toMatchObject({ status: 200, data: { ok: true } });
  });
});
