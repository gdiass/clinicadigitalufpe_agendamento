import { CanActivate, ExecutionContext, Inject, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app.config';
import { SHELL_PUBLIC_KEY } from './shell-auth.decorators';
import type { ShellUser } from './shell-auth.types';

interface ShellMeUser {
  id?: unknown;
  name?: unknown;
  email?: unknown;
  role?: unknown;
  realmRoles?: unknown;
  roles?: unknown;
}

interface ShellMeResponse { user?: ShellMeUser; }

/** Lista de textos não vazios, sem repetição; qualquer outra coisa vira lista vazia. */
function listaDeCargos(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  const cargos = valor.filter((item): item is string => typeof item === 'string').map((item) => item.trim());
  return [...new Set(cargos.filter((item) => item !== ''))];
}

/**
 * Monta o usuário da Agenda a partir da resposta do /api/v1/auth/me do Shell, ou devolve null
 * quando falta identidade (id, nome ou e-mail). O papel e os cargos não são conferidos aqui:
 * a Agenda aceita qualquer cargo do Keycloak único, e o perfil é decidido em
 * apps/api/src/perfil/cargos.ts. Os cargos vêm de `realmRoles` (ou de `roles`, se o Shell
 * usar esse nome).
 */
export function usuarioDoShell(user: ShellMeUser | undefined): ShellUser | null {
  if (!user || typeof user.id !== 'string' || typeof user.name !== 'string' || typeof user.email !== 'string') {
    return null;
  }
  const cargos = listaDeCargos(user.realmRoles);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: typeof user.role === 'string' ? user.role : '',
    cargos: cargos.length > 0 ? cargos : listaDeCargos(user.roles),
  };
}

@Injectable()
export class ShellAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(SHELL_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest<Request>();
    const headers: Record<string, string> = {};
    if (request.headers.cookie) headers.cookie = request.headers.cookie;
    if (request.headers.authorization) headers.authorization = request.headers.authorization;
    if (!headers.cookie && !headers.authorization) throw new UnauthorizedException('Autenticação necessária.');

    let response: Response;
    try {
      response = await fetch(`${this.config.shellBaseUrl}/api/v1/auth/me`, { headers, signal: AbortSignal.timeout(5_000) });
    } catch {
      throw new ServiceUnavailableException('Não foi possível validar a identidade no Shell.');
    }
    if (response.status === 401 || response.status === 403) throw new UnauthorizedException('Identidade inválida.');
    if (!response.ok) throw new ServiceUnavailableException('O Shell não pôde validar a identidade.');
    const payload = (await response.json()) as ShellMeResponse;
    const usuario = usuarioDoShell(payload.user);
    if (!usuario) {
      throw new ServiceUnavailableException('O Shell retornou uma identidade inválida.');
    }
    (request as Request & { shellUser?: ShellUser }).shellUser = usuario;
    return true;
  }
}
