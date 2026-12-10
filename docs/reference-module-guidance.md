# Guia do Módulo de Agendamento

Este documento define o módulo de domínio atualmente implementado e as convenções para evoluí-lo.

## Estrutura

- API: `apps/api/src/agenda`, `disponibilidades` e `agendamentos`;
- Cadastro: `apps/api/src/cadastro`;
- Perfil: `apps/api/src/perfil`;
- Integração Shell: `apps/api/src/shell-auth`;
- Telessaúde: `apps/api/src/telessaude`;
- MFE: `apps/web/src/pages` e componentes compartilhados.

## Capacidades do módulo

- cadastro de disponibilidade e geração de slots;
- agenda do dia com horários livres e agendamentos;
- criação de agendamento com conflitos de profissional e paciente;
- confirmação, chegada, início/fim, falta, cancelamento e remarcação;
- encaixes fora de slot dentro dos limites configurados;
- vinculação de estudante e preceptor;
- salas virtuais opcionais para atendimento remoto.

## Perfis

### Recepção

Pode consultar a agenda multiprofissional e executar marcação, confirmação, chegada, falta, cancelamento, remarcação e encaixe.

### Profissional

Pode consultar sua agenda e executar ações clínicas disponíveis em seus atendimentos.

O mapeamento de cargos está em [integracoes/cargos-keycloak.md](integracoes/cargos-keycloak.md).

## Convenções de API

- rotas protegidas usam `ShellAuthGuard`;
- usuário autenticado chega por `@CurrentUser()`;
- perfil de negócio chega pelo provider configurado em `PERFIL_PROVIDER`;
- ações sobre estado usam `AgendamentoEstadoService`;
- conflitos retornam `409` e `ProblemDetails`;
- validações usam `400`;
- recursos inexistentes usam `404`;
- horários são calculados no fuso da clínica.

## Convenções MFE

- todas as rotas públicas internas começam em `/schedules`;
- chamadas usam `customFetch`;
- estado remoto usa TanStack Query;
- formulários usam React Hook Form e Zod;
- integração com navegação do Shell usa `MfeRouteSyncer`;
- o modo `5174` pode desativar proteção visual para facilitar desenvolvimento standalone.

## Evolução segura

Ao adicionar uma ação:

1. crie uma pasta própria em `apps/api/src/agendamentos/acoes/<acao>/`;
2. registre controller e provider em `acoes/index.ts`;
3. use transição central e histórico;
4. adicione DTO, testes unitários e E2E;
5. regenere OpenAPI e cliente;
6. adicione rota/tela no MFE;
7. atualize o catálogo em [architecture-overview.md](architecture-overview.md).
