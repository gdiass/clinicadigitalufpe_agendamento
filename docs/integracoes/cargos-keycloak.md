# Cargos do Keycloak único e perfis da Agenda

O Keycloak único da Clínica Digital (realm `clinicadigital`, em https://clindig.cin.ufpe.br/auth) define os cargos de todos os módulos. A Agenda não fala com o Keycloak: o Shell autentica o usuário e o `GET /api/v1/auth/me` dele devolve o papel (`role`, hoje `USER` ou `ADMIN`) e a lista de cargos do Keycloak em `realmRoles`.

## Como a Agenda usa os cargos

1. O `ShellAuthGuard` (`apps/api/src/shell-auth/shell-auth.guard.ts`) confere só a identidade (id, nome e e-mail). Ele **não recusa papel nem cargo desconhecido** e guarda a lista em `ShellUser.cargos`.
2. O `ShellPerfilProvider` (`apps/api/src/perfil/shell-perfil.provider.ts`) traduz os cargos em um dos dois perfis da Agenda, pela tabela de `apps/api/src/perfil/cargos.ts`. Sem nenhum cargo reconhecido, `GET /api/v1/perfil/me` responde `403` com os cargos recebidos na mensagem.

| Perfil da Agenda | Cargos do Keycloak |
| --- | --- |
| `PROFISSIONAL` | `CLINICA_MEDICO`, `CLINICA_PROFISSIONAL_SAUDE`, `CLINICA_MEDICO_TELESAUDE`, `CLINICA_ALUNO_SAUDE` |
| `RECEPCAO` | `CLINICA_RECEPCAO`, `CLINICA_ESTAGIARIO_ADM`, `CLINICA_GESTOR`, `NUTES_GESTOR` |

Quem tem cargos dos dois perfis (por exemplo, um médico que também é gestor) entra como `PROFISSIONAL`, porque a T08 e a agenda própria só funcionam com esse perfil. Os papéis antigos `RECEPCAO` e `PROFISSIONAL` no campo `role` continuam valendo para quem testa com o Shell antigo.

**[VALIDAR COM A MONITORIA]** Não há cargo de recepção no Keycloak. Enquanto ele não existir, a recepção fica com `CLINICA_ESTAGIARIO_ADM` e os gestores. `CLINICA_RECEPCAO` já está na tabela para funcionar quando for criado. Para mudar, edite só `CARGOS_POR_PERFIL` e `ORDEM_DOS_PERFIS` em `cargos.ts`.

## Desenvolvimento

Com `PERFIL_PROVIDER=mock` o perfil vem do cabeçalho `X-Dev-Perfil` e os cargos são ignorados. Para testar a tradução de verdade, rode o Shell com o realm `clinicadigital` importado e entre com os usuários de teste da monitoria (por exemplo `clinica.medico@clindig.local` e `clinica.estagiario.adm@clindig.local`), com `PERFIL_PROVIDER=shell`.
