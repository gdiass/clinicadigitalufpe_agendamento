import { ForbiddenException, Injectable } from '@nestjs/common';
import type { ShellUser } from '../shell-auth/shell-auth.types';
import { CARGOS_POR_PERFIL, perfilDosCargos } from './cargos';
import type { PerfilContext, PerfilProvider, PerfilResult } from './perfil.types';

/** Mensagem do 403 de quem não tem nenhum cargo que a Agenda reconheça. */
export function mensagemSemPerfil(user: ShellUser): string {
  const recebidos = user.cargos.length > 0 ? user.cargos.join(', ') : 'nenhum';
  return (
    `Nenhum cargo do usuário dá acesso à Agenda (cargos recebidos: ${recebidos}). ` +
    `Recepção: ${CARGOS_POR_PERFIL.RECEPCAO.join(', ')}. ` +
    `Profissional: ${CARGOS_POR_PERFIL.PROFISSIONAL.join(', ')}.`
  );
}

/**
 * Implementação real do PerfilProvider, para uso quando o Shell é a fonte de verdade.
 * O perfil sai da lista de cargos do Keycloak único (apps/api/src/perfil/cargos.ts), não do
 * papel USER/ADMIN. Sem nenhum cargo reconhecido, responde 403.
 *
 * Vínculo usuário Shell ↔ profissional:
 * [VALIDAR] O Shell não fornece profissionalId. Esse vínculo depende do microsserviço
 * Cadastro (DS-63). Enquanto não existir integração, profissionalId fica como undefined.
 */
@Injectable()
export class ShellPerfilProvider implements PerfilProvider {
  obterPerfil(user: ShellUser, _ctx?: PerfilContext): PerfilResult {
    const perfil = perfilDosCargos(user.cargos ?? [], user.role);

    if (perfil === 'RECEPCAO') {
      return { perfil: 'RECEPCAO' };
    }

    if (perfil === 'PROFISSIONAL') {
      // [VALIDAR] profissionalId deve vir do Cadastro (DS-63); por ora undefined.
      return { perfil: 'PROFISSIONAL', profissionalId: undefined };
    }

    throw new ForbiddenException(mensagemSemPerfil({ ...user, cargos: user.cargos ?? [] }));
  }
}
