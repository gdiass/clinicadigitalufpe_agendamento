import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

/** No modo standalone (porta 5174) não há Shell para fazer o login. */
export function emModoStandalone(): boolean {
  return typeof window !== 'undefined' && window.location.port === '5174';
}

/** Manda para o login do Shell, voltando para a tela atual depois. */
export function irParaLogin(): void {
  const shellBaseUrl = import.meta.env.VITE_SHELL_BASE_URL ?? 'http://localhost:3000';
  window.location.href = `${shellBaseUrl}/api/v1/auth/login?returnTo=${encodeURIComponent(window.location.href)}`;
}

function statusDoErro(error: unknown): number | undefined {
  return (error as { status?: number } | null)?.status;
}

/**
 * QueryClient do módulo. Um 401 leva ao login tanto em consultas quanto em mutações: com a
 * sessão do Shell expirada, "Registrar chegada" precisa levar ao login, e não a uma mensagem genérica.
 */
export function criarQueryClient(aoExpirarSessao: () => void = irParaLogin): QueryClient {
  function tratarErro(error: unknown) {
    if (statusDoErro(error) !== 401) return;
    if (emModoStandalone()) {
      console.warn('A identidade deve ser fornecida pelo Shell em modo Standalone.');
      return;
    }
    aoExpirarSessao();
  }

  return new QueryClient({
    queryCache: new QueryCache({ onError: tratarErro }),
    mutationCache: new MutationCache({ onError: tratarErro }),
    defaultOptions: {
      queries: {
        retry: (failureCount, error) => {
          const status = statusDoErro(error);
          if (status === 401 || status === 403 || status === 404) return false;
          return failureCount < 2;
        },
        refetchOnWindowFocus: false,
      },
    },
  });
}
