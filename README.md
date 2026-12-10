# Módulo de Agendamento — Clínica Digital UFPE

Este repositório contém o módulo **Agenda/Agendamento** da Clínica Digital UFPE como um módulo integrado por arquitetura de microfrontends:

- **MFE**: aplicação React/Vite exposta pelo Module Federation em `/schedules`;
- **API**: serviço NestJS que implementa disponibilidades, agenda, agendamentos e atendimento;
- **Shell**: hospedeiro responsável pela autenticação, identidade, layout global e navegação;
- **PostgreSQL**: persistência local do módulo, acessada por Prisma;
- **Integrações**: perfil de usuário via cargos do Shell, dados do Cadastro e provedor de Telessaúde.

O módulo não mantém login próprio em produção. A identidade é herdada do Shell em `SHELL_BASE_URL` (por padrão, `http://localhost:3000`) e a API valida cada requisição protegida por meio de `GET /api/v1/auth/me`.

## Destaques

- Identidade delegada ao Shell; o MFE não implementa login OIDC.
- Microfrontend exposto em `/schedules`, com sincronização de navegação entre Shell e MFE.
- API protegida por `ShellAuthGuard`, que valida cookie ou autorização no Shell.
- Perfis de negócio derivados dos cargos enviados pelo Keycloak único da Clínica Digital.
- Contrato OpenAPI 3.0 e cliente TypeScript gerado por Orval.
- React 19, Vite 8, TanStack Query, React Hook Form e Zod.
- Disponibilidades, slots, agenda, confirmações, encaixes, remarcações e ciclo de atendimento.
- Integrações substituíveis: Cadastro por `mock` ou implementação HTTP futura; Telessaúde por `mock`.

## Início rápido

Execute este módulo junto do Shell da Clínica Digital.

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm run setup
pnpm dev
```

O setup sobe PostgreSQL, aplica migrations e gera o seed e os artefatos da API. As URLs padrão são:

| Recurso | URL |
| --- | --- |
| Shell integrado | `http://localhost:3000/schedules` |
| MFE standalone | `http://localhost:5174` |
| API | `http://localhost:3001/api/v1` |
| Swagger | `http://localhost:3001/api/v1/docs` |

O MFE standalone existe para desenvolvimento visual e testes, mas não fornece identidade real. O fluxo integrado deve ser aberto pelo Shell.

Variáveis essenciais:

```env
SHELL_BASE_URL=http://localhost:3000
VITE_SHELL_BASE_URL=http://localhost:3000
API_BASE_URL=http://localhost:3001
WEB_BASE_URL=http://localhost:5174
PERFIL_PROVIDER=shell
CADASTRO_PROVIDER=mock
TELESSAUDE_PROVIDER=mock
```

Em ambiente integrado, `PERFIL_PROVIDER=shell` é o modo esperado. `mock` é exclusivo de desenvolvimento e permite selecionar um perfil pela interface ou pelo cabeçalho `X-Dev-Perfil`.

## Arquitetura

```text
Shell (3000)
  |- autentica no Keycloak
  |- fornece layout e sessão
  |- hospeda o MFE /schedules
  `- expõe /api/v1/auth/me

MFE Agenda (5174)
  |- React + TanStack Query
  |- rotas /schedules/*
  `- chama /api/v1/schedules/*
              |
              v
       NestJS API (3001)
              |
              +--> PostgreSQL + Prisma
              +--> Shell /auth/me
              +--> Cadastro
              `--> Telessaúde
```

No navegador integrado, o caminho é reescrito pelo roteamento do Shell até a API do módulo. O MFE usa `credentials: 'include'`; o backend valida a sessão no Shell.

## Estratégias de uso

- **Recepção:** agenda pacientes, gerencia confirmações, faltas, cancelamentos, remarcações e encaixes.
- **Profissional:** consulta sua agenda, disponibilidade e atendimentos atribuídos.
- **Cadastro:** fornece pacientes, profissionais, serviços e clínicas; em desenvolvimento usa o provider `mock`.
- **Shell:** fornece identidade, cargos e sessão; não armazena regras da Agenda.
- **API:** centraliza regras de conflito, estado, travas, limites e transições.
- **MFE:** apresenta o fluxo e delega validação e autorização à API.

Todas as chamadas mutáveis usam CSRF/cookies conforme os mecanismos do Shell. O frontend não deve implementar nem armazenar tokens do Keycloak.

## Comandos

```bash
pnpm dev            # API + MFE
pnpm setup          # ambiente local completo
pnpm db:up          # sobe PostgreSQL
pnpm db:migrate     # aplica migrations
pnpm db:seed        # carrega dados locais
pnpm api:generate   # gera OpenAPI e cliente Orval
pnpm api:check      # verifica contrato cliente/API
pnpm test           # testes da API e do MFE
pnpm docs:check     # integridade documental
pnpm check:all      # validação completa
```

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [docs/architecture-overview.md](docs/architecture-overview.md) | Topologia, domínio e catálogo de rotas |
| [docs/architecture.md](docs/architecture.md) | Arquitetura efetiva e responsabilidades |
| [docs/auth.md](docs/auth.md) | Sessão herdada do Shell e perfis da Agenda |
| [docs/feature-development-guide.md](docs/feature-development-guide.md) | Evolução do módulo sem quebrar integração |
| [docs/testing-strategy-guide.md](docs/testing-strategy-guide.md) | Estratégia e comandos de testes |
| [docs/educator-guide.md](docs/educator-guide.md) | Orientação para docentes e monitoria |
| [docs/reference-module-guidance.md](docs/reference-module-guidance.md) | Convenções do módulo de referência |
| [docs/integracoes/cadastro.md](docs/integracoes/cadastro.md) | Integração com Cadastro |
| [docs/integracoes/cargos-keycloak.md](docs/integracoes/cargos-keycloak.md) | Mapeamento de cargos para perfis |
| [docs/observability-and-troubleshooting.md](docs/observability-and-troubleshooting.md) | Logs, correlação e diagnóstico |
| [docs/glossary-and-concepts.md](docs/glossary-and-concepts.md) | Conceitos do Shell, MFE e domínio |
| [docs/decisions/](docs/decisions/) | Decisões arquiteturais |
