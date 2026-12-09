export interface ShellUser {
  id: string;
  name: string;
  email: string;
  /**
   * Papel do usuário no Shell. Hoje o Shell manda USER ou ADMIN; o tipo é string porque o
   * Keycloak único da Clínica Digital pode trazer outros valores, e a Agenda não recusa
   * papel que não conhece (quem decide o acesso é a lista de cargos, em `cargos`).
   */
  role: string;
  /**
   * Cargos do Keycloak único (realm `clinicadigital`), como o Shell envia em `realmRoles`
   * e/ou `roles` no /api/v1/auth/me. A tradução para perfil da Agenda está em
   * apps/api/src/perfil/cargos.ts. Lista vazia quando o Shell não manda cargos.
   */
  cargos: string[];
}
