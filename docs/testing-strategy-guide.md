# Estratégia e Guia de Testes do AppStart

O **AppStart** adota uma estratégia de testes em pirâmide para garantir estabilidade, segurança e facilidade de depuração para alunos e mantenedores.

---

## 🔺 Pirâmide de Testes

```mermaid
flowchart TD
    E2E["Testes Ponta a Ponta (E2E / Smoke)\nFluxo completo OIDC + Sessão + Navegação"]
    INT["Testes de Integração & Segurança\nGuards, Policies, Filtros RFC 7807, CSRF"]
    UNIT["Testes Unitários (Base Forte)\nServices, Regras de Negócio, Componentes React, Schemas Zod"]

    UNIT --> INT
    INT --> E2E
```

---

## 🧪 1. Testes Unitários no Backend (NestJS + Vitest)

* **Localização:** Arquivos `*.spec.ts` próximos aos arquivos sob teste.
* **Ferramenta:** [Vitest](https://vitest.dev) configurado para execução ultrarrápida com compilação nativa.
* **O que testar:**
  - Regras de negócio de cada `Service` (ex.: transições de status inválidas, validação de datas no passado).
  - Invariantes de segurança (ex.: garantia de que senhas e segredos nunca são serializados).
  - Políticas de autoatendimento (ex.: bloqueio de alteração de papéis em `/users/me`).
  - Filtros de exceção RFC 7807 (`ProblemDetailsFilter`).
  - Guards de proteção CSRF (`CsrfGuard`).

### Como executar:
```bash
# Executar todos os testes do backend
pnpm --dir apps/api test

# Executar em modo observador (watch) durante o desenvolvimento
pnpm --dir apps/api exec vitest
```

---

## 🔗 1.1. Testes E2E da API (NestJS + Vitest + Supertest + PostgreSQL)

* **Localização:** `apps/api/test/*.e2e-spec.ts`.
* **Como funcionam:** sobem o `AppModule` inteiro com a mesma configuração do `main.ts` (`configureApp`) e falam HTTP com a API usando o banco de `DATABASE_URL`. Só o `ShellAuthGuard` é trocado por um usuário fictício (`apps/api/test/app-e2e.ts`), porque o Shell não roda nos testes.
* **Dados:** cada teste cria os próprios registros (profissionais com UUID aleatório) e apaga tudo o que criou no fim, então pode rodar no banco de desenvolvimento sem mexer no seed.
* **O que testar:** os cenários Gherkin das histórias, regras garantidas pelo banco (ex.: constraint de sobreposição com requisições simultâneas) e o formato ProblemDetails das respostas de erro.
* **Na CI:** rodam no job `validate-and-test`, depois do `db:migrate`.

### Como executar:
```bash
pnpm db:migrate
pnpm --dir apps/api test:e2e
```

---

## ⚛️ 2. Testes de Interface no Frontend (React + Vitest + Testing Library)

* **Localização:** Arquivos `*.spec.tsx` em `apps/web/src/`.
* **Ambiente:** `jsdom` com `@testing-library/react` e `@testing-library/jest-dom`.
* **O que testar:**
  - Gerenciamento e alternância de temas (`ThemeContext`, persistência no `localStorage`).
  - Proteção de rotas (`ProtectedRoute` redirecionando visitantes não-autenticados para `/login?returnTo=...` e bloqueando papéis não autorizados).
  - Componentes de formulários e estados visuais (exibição de mensagens de erro do Zod, estados vazios e alertas de sucesso).

### Como executar:
```bash
# Executar todos os testes do frontend
pnpm --dir apps/web test

# Executar em modo observador (watch)
pnpm --dir apps/web exec vitest
```

---

## 🔍 3. Testes de Contrato de API (OpenAPI & Drift Detection)

* **Script:** `scripts/check-api-divergence.mjs` (disponível via `pnpm api:check`).
* **Objetivo:** Detectar imediatamente qualquer discrepância entre os decorators do NestJS, o schema `openapi.json` e os tipos gerados do Orval.
* **Comportamento em CI:** A pipeline falha se o desenvolvedor alterar um endpoint na API mas esquecer de rodar `pnpm api:generate`.

### Como executar:
```bash
pnpm api:check
```

---

## 🚀 4. Executando a Suíte Completa

Para rodar todas as validações de uma só vez antes de criar um commit ou submeter um trabalho:
```bash
pnpm check:all
```
Este comando executa:
1. Testes do Backend (`apps/api test`)
2. Testes do Frontend (`apps/web test`)
3. Build estático do Frontend (`apps/web build`)
4. Verificação de Divergência de Contrato (`api:check`)
5. Verificação de Integridade de Documentação (`docs:check`)

---

## 📒 5. Cenários do caderno ponta a ponta (DS-71)

`apps/api/test/caderno.e2e-spec.ts` percorre a API na ordem em que a clínica usa o módulo (disponibilidade → agenda → agendamento → ações → agenda de novo) e cobre os cenários obrigatórios do caderno:

| Cenário | O que confere |
| :--- | :--- |
| Jornada presencial | agendar → chegada → iniciar → encerrar, com o histórico `AGENDADO → CHEGOU → EM_ATENDIMENTO → REALIZADO` e a agenda refletindo o estado |
| Conflito de agenda | slot já ocupado (`HORARIO_INDISPONIVEL` com sugestões), paciente em dois profissionais (`CONFLITO_PACIENTE`) e disponibilidade sobreposta |
| No-show | falta depois do horário, falta bloqueada antes do horário e agendamento com falta sem chegada |
| Cancelamento | o horário volta a ficar livre na hora e o cancelado não recebe outras ações |
| Remoto | sala virtual no detalhe e na agenda, modalidade errada recusada e jornada remota até `REALIZADO` |

Os cenários que precisam do dia de hoje (chegada só vale no dia) criam a disponibilidade para daqui a alguns minutos e são pulados perto da meia-noite. Rodam no job `validate-and-test` do GitLab, junto com os outros e2e (`pnpm --dir apps/api test:e2e`). As telas têm os cenários de cada história nos testes do `apps/web`.
