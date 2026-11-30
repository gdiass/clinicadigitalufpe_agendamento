export interface CustomFetchOptions extends RequestInit {
  params?: Record<string, unknown>;
}

/** Erro lançado pelo customFetch: o ProblemDetails da API, sempre com `status`. */
export interface ErroDaApi {
  status: number;
  title?: string;
  detail?: string;
  code?: string;
  [campo: string]: unknown;
}

/**
 * Monta o erro de uma resposta não-OK. Quando o corpo é um ProblemDetails, devolve ele
 * (garantindo `status`). Quando é vazio, texto ou HTML (proxy, API fora do ar), devolve um
 * objeto só com o status, para que 401 continue levando ao login e as telas saibam o código.
 */
export async function erroDaResposta(response: Response): Promise<ErroDaApi> {
  const text = await response.text();
  let corpo: unknown;
  try {
    corpo = text ? JSON.parse(text) : undefined;
  } catch {
    corpo = undefined;
  }
  if (corpo && typeof corpo === 'object' && !Array.isArray(corpo)) {
    return { ...(corpo as Record<string, unknown>), status: response.status };
  }
  return { status: response.status, title: response.statusText || undefined };
}

export const customFetch = async <T>(
  url: string,
  options: CustomFetchOptions = {},
): Promise<T> => {
  const { params, ...fetchOptions } = options;

  let requestUrl = url;

  if (requestUrl.startsWith('/api/v1/')) {
    const pathSegments = window.location.pathname.split('/').filter(Boolean);
    const currentMfe = pathSegments[0]; 

    if (currentMfe) {
      requestUrl = requestUrl.replace('/api/v1/', `/api/v1/${currentMfe}/`);
    }
  }

  if (params) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        searchParams.append(key, String(value));
      }
    }
    const queryString = searchParams.toString();
    if (queryString) {
      requestUrl += (requestUrl.includes('?') ? '&' : '?') + queryString;
    }
  }

  const devHeaders: Record<string, string> = {};
  if (import.meta.env.DEV) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const devPerfil = window.localStorage.getItem('dev_perfil');
        if (devPerfil) {
          devHeaders['X-Dev-Perfil'] = devPerfil;
        }
      }
    } catch {
      // Ignora falhas de acesso ao localStorage (ex.: iframe restrito)
    }
  }

  const response = await fetch(requestUrl, {
    ...fetchOptions,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...devHeaders,
      ...fetchOptions.headers,
    },
  });

  if (!response.ok) {
    throw await erroDaResposta(response);
  }

  let data: unknown = undefined;
  if (response.status !== 204) {
    const contentType = response.headers.get('content-type');
    const text = await response.text();
    if (contentType && contentType.includes('application/json')) {
      try {
        data = text ? JSON.parse(text) : undefined;
      } catch {
        data = text;
      }
    } else {
      data = text;
    }
  }

  return {
    data,
    status: response.status,
    headers: response.headers,
  } as unknown as T;
};
