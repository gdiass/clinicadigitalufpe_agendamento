import type { Perfil } from './perfil.types';

/**
 * Tradução dos cargos do Keycloak único da Clínica Digital (realm `clinicadigital`) para os
 * perfis de negócio da Agenda. É a única tabela a mudar quando a monitoria ajustar os cargos.
 *
 * - PROFISSIONAL: quem atende (agenda própria, T08, iniciar e encerrar atendimento).
 * - RECEPCAO: quem marca, confirma, registra chegada, falta, cancela, remarca e encaixa.
 * 
 * [VALIDAR COM A MONITORIA] Não há cargo de recepção na lista do Keycloak. Enquanto não houver,
 * a recepção fica com CLINICA_ESTAGIARIO_ADM (cadastro administrativo) e com os gestores.
 * CLINICA_RECEPCAO já está aqui para funcionar assim que o cargo for criado.
 */
export const CARGOS_POR_PERFIL: Record<Perfil, readonly string[]> = {
  PROFISSIONAL: ['CLINICA_MEDICO', 'CLINICA_PROFISSIONAL_SAUDE', 'CLINICA_MEDICO_TELESAUDE', 'CLINICA_ALUNO_SAUDE'],
  RECEPCAO: ['CLINICA_RECEPCAO', 'CLINICA_ESTAGIARIO_ADM', 'CLINICA_GESTOR', 'NUTES_GESTOR'],
};

/**
 * Ordem de decisão quando o usuário tem cargos dos dois perfis (ex.: médico que também é gestor):
 * vale o primeiro perfil da lista que combinar. O profissional vem antes porque a T08 e a agenda
 * própria só funcionam com o perfil PROFISSIONAL. [VALIDAR COM A MONITORIA]
 */
export const ORDEM_DOS_PERFIS: readonly Perfil[] = ['PROFISSIONAL', 'RECEPCAO'];

/**
 * Papéis antigos (campo `role` do Shell) que já eram um perfil da Agenda. Continuam valendo para
 * quem ainda testa com o Shell antigo (DS-65); o Shell atual manda USER/ADMIN e os cargos à parte.
 */
const PAPEIS_ANTIGOS: Record<string, Perfil> = {
  RECEPCAO: 'RECEPCAO',
  PROFISSIONAL: 'PROFISSIONAL',
};

/** Perfil da Agenda para os cargos e o papel do usuário, ou null se nenhum combina. */
export function perfilDosCargos(cargos: readonly string[], role?: string): Perfil | null {
  const identificadores = role ? [...cargos, role] : cargos;
  const doUsuario = new Set(identificadores.map((cargo) => cargo.trim().toUpperCase()));
  for (const perfil of ORDEM_DOS_PERFIS) {
    if (CARGOS_POR_PERFIL[perfil].some((cargo) => doUsuario.has(cargo))) return perfil;
  }
  return (role && PAPEIS_ANTIGOS[role.trim().toUpperCase()]) || null;
}
