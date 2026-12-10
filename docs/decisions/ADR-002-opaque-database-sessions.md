# ADR-002: Sessão Delegada ao Shell

## Status
Aceito para o módulo atual

## Contexto

Durante a evolução inicial do template existiu a proposta de manter uma sessão opaca própria no PostgreSQL da aplicação. A arquitetura atual da Clínica Digital utiliza o Shell como único responsável pela sessão institucional.

## Decisão

- A Agenda não cria, persiste ou revoga sessões de usuário.
- O MFE usa o cookie gerenciado pelo Shell.
- A API valida a sessão consultando `SHELL_BASE_URL/api/v1/auth/me`.
- O modelo local não deve conter credenciais, tokens ou identificadores de sessão do Shell.
- Um cookie ou usuário retornado pelo Shell é válido apenas para a requisição validada.

## Consequências

### Positivas
- uma única autenticação serve todos os módulos;
- menos duplicação de segurança e configuração;
- Keycloak fica isolado no Shell;
- logout e revogação usam o mecanismo central.

### Negativas
- a API depende da disponibilidade do Shell para cada validação;
- a latência deve ser controlada por timeouts e observabilidade;
- mudanças no contrato do `/auth/me` exigem coordenação entre Shell e módulos.
