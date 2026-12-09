import { ServiceUnavailableException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/app.config';
import { ShellAuthGuard, usuarioDoShell } from './shell-auth.guard';

const CONFIG = { shellBaseUrl: 'http://shell.local' } as AppConfig;

function contexto(headers: Record<string, string>) {
  const request: Record<string, unknown> = { headers };
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

function respostaDoShell(status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
}

const IDENTIDADE = { id: 'u-1', name: 'Clara Gestora', email: 'clinica.gestor@clindig.local' };

describe('usuarioDoShell', () => {
  it('lê os cargos do Keycloak em realmRoles', () => {
    expect(usuarioDoShell({ ...IDENTIDADE, role: 'USER', realmRoles: ['user', 'CLINICA_GESTOR'] })).toEqual({
      ...IDENTIDADE,
      role: 'USER',
      cargos: ['user', 'CLINICA_GESTOR'],
    });
  });

  it('aceita a lista em roles quando realmRoles não vem', () => {
    expect(usuarioDoShell({ ...IDENTIDADE, role: 'USER', roles: ['CLINICA_MEDICO'] })?.cargos).toEqual(['CLINICA_MEDICO']);
  });

  it('combina cargos de realmRoles e roles sem repetição', () => {
    expect(
      usuarioDoShell({
        ...IDENTIDADE,
        role: 'USER',
        realmRoles: ['user', 'CLINICA_GESTOR'],
        roles: ['CLINICA_GESTOR', 'NUTES_GESTOR'],
      })?.cargos,
    ).toEqual(['user', 'CLINICA_GESTOR', 'NUTES_GESTOR']);
  });

  it('não recusa papel que não conhece', () => {
    expect(usuarioDoShell({ ...IDENTIDADE, role: 'CLINICA_MEDICO_TELESAUDE' })?.role).toBe('CLINICA_MEDICO_TELESAUDE');
  });

  it('sem cargos, devolve lista vazia; ignora itens que não são texto e repetidos', () => {
    expect(usuarioDoShell({ ...IDENTIDADE, role: 'USER' })?.cargos).toEqual([]);
    expect(usuarioDoShell({ ...IDENTIDADE, realmRoles: ['A', 1, null, ' A ', ''] })?.cargos).toEqual(['A']);
  });

  it('sem papel, usa texto vazio', () => {
    expect(usuarioDoShell({ ...IDENTIDADE })?.role).toBe('');
  });

  it('devolve null quando falta id, nome ou e-mail', () => {
    expect(usuarioDoShell(undefined)).toBeNull();
    expect(usuarioDoShell({ name: 'X', email: 'x@x' })).toBeNull();
    expect(usuarioDoShell({ id: '1', email: 'x@x' })).toBeNull();
    expect(usuarioDoShell({ id: '1', name: 'X' })).toBeNull();
  });
});

describe('ShellAuthGuard', () => {
  let guard: ShellAuthGuard;
  const fetchMock = vi.fn();

  beforeEach(() => {
    const reflector = { getAllAndOverride: () => false } as unknown as Reflector;
    guard = new ShellAuthGuard(reflector, CONFIG);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('sem cookie nem authorization, responde 401 sem chamar o Shell', async () => {
    await expect(guard.canActivate(contexto({}).context)).rejects.toThrow(UnauthorizedException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aceita usuário com cargo novo do Keycloak e guarda os cargos na requisição', async () => {
    fetchMock.mockResolvedValue(
      respostaDoShell(200, { user: { ...IDENTIDADE, role: 'USER', realmRoles: ['user', 'CLINICA_GESTOR'] } }),
    );
    const { context, request } = contexto({ cookie: 'sid=abc' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.shellUser).toEqual({ ...IDENTIDADE, role: 'USER', cargos: ['user', 'CLINICA_GESTOR'] });
    expect(fetchMock).toHaveBeenCalledWith('http://shell.local/api/v1/auth/me', expect.objectContaining({
      headers: { cookie: 'sid=abc' },
    }));
  });

  it('não responde 503 para papel desconhecido', async () => {
    fetchMock.mockResolvedValue(respostaDoShell(200, { user: { ...IDENTIDADE, role: 'QUALQUER_COISA' } }));
    await expect(guard.canActivate(contexto({ authorization: 'Bearer t' }).context)).resolves.toBe(true);
  });

  it('401/403 do Shell viram 401', async () => {
    fetchMock.mockResolvedValue(respostaDoShell(401, {}));
    await expect(guard.canActivate(contexto({ cookie: 'x' }).context)).rejects.toThrow(UnauthorizedException);
  });

  it('identidade incompleta vira 503', async () => {
    fetchMock.mockResolvedValue(respostaDoShell(200, { user: { id: 'u-1' } }));
    await expect(guard.canActivate(contexto({ cookie: 'x' }).context)).rejects.toThrow(ServiceUnavailableException);
  });

  it('Shell fora do ar vira 503', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(guard.canActivate(contexto({ cookie: 'x' }).context)).rejects.toThrow(ServiceUnavailableException);
  });
});
