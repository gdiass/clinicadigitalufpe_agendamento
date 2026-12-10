# Guia do docente

## Objetivo

Orientar docentes e monitores no uso deste repositório como módulo MFE + API da plataforma Clínica Digital.

## Estrutura da turma

- Shell disponível e autenticado;
- API da Agenda com PostgreSQL próprio;
- MFE integrado em `/schedules`;
- Cadastro em `mock` ou em ambiente integrado;
- Telessaúde em `mock` até existir contrato real.

O docente não deve pedir que as equipes repliquem login, OIDC, Keycloak ou sessão local dentro da Agenda.

## Laboratório

```bash
cp .env.example .env
pnpm setup
pnpm dev
```

Valide `SHELL_BASE_URL`, `VITE_SHELL_BASE_URL`, `DATABASE_URL`, `PERFIL_PROVIDER` e `CADASTRO_PROVIDER`.

## Avaliação recomendada

- integração correta com `@CurrentUser()` e `ShellAuthGuard`;
- perfis derivados dos cargos institucionais;
- regras de conflito e transição testadas;
- migrations versionadas;
- contrato OpenAPI sincronizado;
- navegação MFE preservada em `/schedules`;
- documentação atualizada.

Execute `pnpm check:all` para validar a baseline técnica.
