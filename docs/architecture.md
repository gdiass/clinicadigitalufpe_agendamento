# Arquitetura do módulo de Agendamento

## Visão geral

Este repositório é um módulo da plataforma Clínica Digital: combina um MFE de agenda com uma API independente de domínio. O Shell é o ponto de entrada do usuário e continua responsável por identidade, sessão e composição da interface.

## Componentes principais

```text
apps/
├── api/     -> NestJS + Prisma + regras de agendamento
└── web/     -> React/Vite + Module Federation

infra local:
- PostgreSQL do módulo
- Shell externo
- microsserviço Cadastro
- provedor Telessaúde
```

## Diagrama alvo

```text
Browser -> Shell (/schedules)
           |- sessão/cargos
           `- MFE React
                 |
                 v
           NestJS API
                 |
                 +--> PostgreSQL
                 +--> Shell /auth/me
                 +--> Cadastro
                 `--> Telessaúde
```

## Decisões estruturais

### Banco
- PostgreSQL é o único banco padrão da baseline principal.
- O aluno não escolhe SQLite no fluxo principal.

### Persistência
- Prisma é a camada padrão da aplicação.
- Migrations são versionadas e executadas por script do template.

### Identidade
- O Shell é a fonte de verdade da autenticação.
- O Keycloak não é configurado nem operado por este módulo.
- O backend não possui fluxo local de login, callback ou sessão.

### Sessão
- O cookie é emitido e administrado pelo Shell.
- O MFE envia `credentials: 'include'` nas chamadas.
- Cada requisição protegida é validada pela API consultando `/api/v1/auth/me` no Shell.

### Autorização
- O Shell envia identidade, papel e cargos.
- A Agenda traduz cargos em `RECEPCAO` ou `PROFISSIONAL`.
- Regras de domínio, estados e autorização ficam na API.

## Princípio pedagógico

O aluno deve conseguir responder estas perguntas rapidamente:
- onde fica a regra de negócio?
- onde fica a validação?
- onde fica a autorização?
- como o usuário autenticado chega ao service?

O aluno não precisa responder logo no início:
- como configurar um realm OIDC do zero?
- como desenhar toda a infraestrutura de autenticação?
- qual banco relacional escolher?

## Estado da implementação

O módulo possui MFE, API, PostgreSQL, validação pelo Shell, perfis de recepção/profissional e integrações substituíveis para Cadastro e Telessaúde. O Shell continua responsável pelo Keycloak e pela sessão.
