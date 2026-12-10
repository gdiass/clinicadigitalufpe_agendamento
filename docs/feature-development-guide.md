# Guia de Desenvolvimento de Funcionalidades

Este guia aplica-se à evolução do módulo de Agendamento hospedado pelo Shell.

## Fluxo recomendado

```mermaid
flowchart LR
  E1["1. História e regras"] --> E2["2. Prisma/migration"]
  E2 --> E3["3. DTOs/service/controller"]
  E3 --> E4["4. OpenAPI/cliente"]
  E4 --> E5["5. Rotas MFE/UI"]
  E5 --> E6["6. Testes e documentação"]
```

## 1. Definir integração e perfil

Antes de implementar:

- confirme se a funcionalidade pertence à Agenda ou a outro módulo;
- identifique `RECEPCAO`, `PROFISSIONAL` ou uso conjunto;
- confirme se usa dados do Shell, Cadastro, Telessaúde ou apenas banco local;
- registre estados, transições, conflitos e mensagens esperadas;
- escolha o prefixo de rota `/api/v1/schedules/...` no fluxo integrado.

Autorização efetiva deve ser validada pela API. Proteções apenas no MFE são de UX, não segurança.

## 2. Modelar dados

Edite `apps/api/prisma/schema.prisma` e crie uma migration versionada:

```bash
pnpm db:migrate
pnpm --dir apps/api exec prisma generate --schema prisma/schema.prisma
```

Use UUIDs, timestamps e índices compatíveis com o modelo existente. Regras críticas de banco devem usar constraints ou migrations SQL quando o Prisma não puder representá-las, como ocorrências de sobreposição e ocupação única de slots.

## 3. Implementar backend

Organize arquivos por funcionalidade em `apps/api/src/<area>/`:

- DTOs de entrada e saída com `class-validator` e `@ApiProperty`;
- service com regras de domínio e transações;
- controller com `@Controller`;
- `@CurrentUser()` para obter `ShellUser`;
- `ShellAuthGuard` para proteger rotas;
- módulo registrado em `app.module.ts`.

Não consulte diretamente o Keycloak na API da Agenda. Use `SHELL_BASE_URL`.

Para ações sobre agendamento, utilize a convenção já existente em `apps/api/src/agendamentos/acoes/`: service de transição central, campos permitidos e histórico de estado.

## 4. Sincronizar contrato

```bash
pnpm api:generate
pnpm api:check
```

Confirme que `openapi.json` inclui cada rota e que o cliente gerado em `apps/web/src/lib/api-client/` foi atualizado. O cliente não deve ser editado manualmente.

## 5. Evoluir o MFE

- mantenha rotas iniciando em `/schedules`;
- use `ProtectedRoute.requiredPerfil` para controlar a experiência;
- use o `customFetch` para adicionar o prefixo do MFE e enviar cookies;
- use TanStack Query para estado remoto;
- use React Hook Form + Zod para formulários;
- preserve sincronização com o Shell por `MfeRouteSyncer`;
- trate estados de carregamento, vazio, erro e sucesso.

No diretório local (`window.location.port === '5174'`), pode haver atalhos de desenvolvimento. Eles não devem substituir a proteção da API.

## 6. Integrar serviços externos

### Cadastro

Use `CadastroProvider`. Não acople controladores ou serviços diretamente ao HTTP do Cadastro.

```env
CADASTRO_PROVIDER=mock
# ou
CADASTRO_PROVIDER=http
CADASTRO_API_URL=https://cadastro.example
```

### Telessaúde

Use `TelessaudeProvider`. A implementação atual é `mock`.

```env
TELESSAUDE_PROVIDER=mock
```

## 7. Validar

```bash
pnpm --dir apps/api test
pnpm --dir apps/web test
pnpm api:generate
pnpm api:check
pnpm docs:check
pnpm check:all
```

Adicione testes unitários para regra de domínio e testes E2E para segurança, conflito e persistência. Atualize a arquitetura e o catálogo de rotas em `docs/architecture-overview.md`.
