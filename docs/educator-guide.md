# Guia do Educador

Este repositório é usado como módulo MFE + API da Clínica Digital UFPE. A turma deve aprender a preservar integração com o Shell, não a reimplementar autenticação local.

## Objetivos

- compreender a separação Shell/MFE/API;
- implementar regras de agendamento com transações e locks;
- mapear cargos institucionais em perfis de negócio;
- gerar e consumir contratos OpenAPI;
- integrar serviços externos por providers substituíveis;
- testar regras críticas, concorrência e autorização.

## Ambiente esperado

- Node.js 24 e pnpm 9;
- Docker e Docker Compose;
- Shell da Clínica Digital acessível;
- PostgreSQL do módulo;
- Cadastro em modo `mock` até existir integração HTTP;
- Telessaúde em modo `mock`.

## Estratégia de trabalho

As equipes devem trabalhar por histórias independentes, limitando arquivos compartilhados:

- migrations e schema;
- `apps/api/src/agendamentos/acoes/index.ts`;
- `docs/architecture-overview.md`;
- `openapi.json` e artefatos Orval gerados.

O Shell e o Keycloak não fazem parte da alteração principal da equipe do módulo.

## Exercícios sugeridos

1. Criar uma ação de agendamento nova seguindo o padrão de `acoes/`.
2. Modificar um limite de encaixe ou acrescentar uma regra de transição.
3. Trocar o provider de Cadastro de `mock` para uma implementação HTTP controlada por testes.
4. Acrescentar um novo perfil ou cargo e manter os testes de mapeamento.
5. Cobrir um conflito entre profissional e paciente em concorrência.

## Avaliação

Use a validação automática:

```bash
pnpm check:all
```

Critérios mínimos:

- a API valida identidade no Shell;
- o frontend não implementa login próprio;
- a rota MFE usa `/schedules`;
- perfil e cargos são testados;
- regras críticas têm testes unitários ou E2E;
- migrations são versionadas;
- OpenAPI e cliente estão sincronizados;
- documentação do catálogo de rotas está atualizada.
