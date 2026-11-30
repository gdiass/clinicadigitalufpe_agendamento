import { afterEach, describe, expect, it, vi } from 'vitest';
import { criarQueryClient } from './query-client';

describe('criarQueryClient', () => {
  afterEach(() => vi.restoreAllMocks());

  it('leva ao login quando uma mutação recebe 401 (sessão do Shell expirada)', async () => {
    const aoExpirarSessao = vi.fn();
    const queryClient = criarQueryClient(aoExpirarSessao);

    const mutacao = queryClient.getMutationCache().build(queryClient, {
      mutationFn: () => Promise.reject({ status: 401 }),
    });
    await mutacao.execute(undefined).catch(() => undefined);

    expect(aoExpirarSessao).toHaveBeenCalledTimes(1);
  });

  it('leva ao login quando uma consulta recebe 401', async () => {
    const aoExpirarSessao = vi.fn();
    const queryClient = criarQueryClient(aoExpirarSessao);

    await queryClient
      .fetchQuery({ queryKey: ['x'], queryFn: () => Promise.reject({ status: 401 }) })
      .catch(() => undefined);

    expect(aoExpirarSessao).toHaveBeenCalledTimes(1);
  });

  it('não leva ao login em outros erros de mutação (ex.: 409)', async () => {
    const aoExpirarSessao = vi.fn();
    const queryClient = criarQueryClient(aoExpirarSessao);

    const mutacao = queryClient.getMutationCache().build(queryClient, {
      mutationFn: () => Promise.reject({ status: 409, code: 'CHEGADA_NAO_PERMITIDA' }),
    });
    await mutacao.execute(undefined).catch(() => undefined);

    expect(aoExpirarSessao).not.toHaveBeenCalled();
  });
});
