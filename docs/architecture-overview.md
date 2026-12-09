# Visão Geral da Arquitetura do AppStart

O **AppStart** é um template pedagógico de arquitetura de software full stack projetado para ensinar padrões profissionais de engenharia de software, segurança de identidade (OIDC/Keycloak), tipagem ponta a ponta e separação de responsabilidades.

---

## 🏗️ 1. Topologia do Sistema

```mermaid
flowchart TD
    subgraph Cliente["Navegador do Usuário"]
        SPA["React SPA (Vite + TanStack Query)"]
    end

    subgraph BackendBFF["Backend for Frontend (NestJS)"]
        API["API REST (/api/v1)"]
        AUTH["Auth Controller (OIDC + Sessões)"]
        OBS["Observabilidade (Logs, RequestId, Health)"]
    end

    subgraph Infraestrutura["Infraestrutura de Dados & Identidade"]
        PG[("PostgreSQL\n(Perfis, Sessões, Tasks)")]
        KC["Keycloak IdP\n(Realm AppStart / OIDC)"]
    end

    SPA <-->|"Cookies HttpOnly\n(appstart_session)"| BackendBFF
    AUTH <-->|"OIDC Authorization Code + PKCE"| KC
    API <-->|"Prisma ORM"| PG
```

---

## 🔐 2. Fluxo de Autenticação OIDC e Sessão BFF

```mermaid
sequenceDiagram
    autonumber
    actor User as Usuário / Aluno
    participant Web as React Web (apps/web)
    participant API as NestJS BFF (apps/api)
    participant KC as Keycloak IdP
    participant DB as PostgreSQL (Prisma)

    User->>Web: Clica em "Continuar com Keycloak"
    Web->>API: Redireciona para GET /api/v1/auth/login?returnTo=/tasks
    API->>KC: Gera State + PKCE Code Challenge e Redireciona
    User->>KC: Autentica com credenciais (admin / aluno)
    KC->>API: Redireciona para GET /api/v1/auth/callback?code=...&state=...
    API->>KC: Troca Code + Code Verifier por Tokens OIDC
    KC-->>API: Retorna ID Token, Access Token e Sub
    API->>DB: Sincroniza UserProfile e cria Session opaca
    API-->>Web: Define Cookie HttpOnly (appstart_session) e Redireciona para /tasks
    Web->>API: GET /api/v1/auth/me (Cookie incluso)
    API-->>Web: Retorna dados seguros do perfil (id, name, email, role)
```

---

## 🗄️ 3. Modelo de Dados Relacional (ER)

```mermaid
erDiagram
    UserProfile ||--o{ Session : "possui"
    UserProfile ||--o{ Task : "é proprietário de"

    UserProfile {
        uuid id PK
        string keycloakUserId UK
        string name
        string email UK
        enum roleSnapshot "USER | ADMIN"
        boolean isActiveLocal
        datetime createdAt
        datetime updatedAt
    }

    Session {
        uuid id PK
        string tokenHash UK
        uuid userProfileId FK
        string keycloakSubject
        datetime expiresAt
        datetime lastUsedAt
        datetime createdAt
    }

    Task {
        uuid id PK
        string title
        string description
        enum status "PENDING | IN_PROGRESS | COMPLETED | CANCELLED"
        enum priority "LOW | MEDIUM | HIGH | URGENT"
        datetime dueDate
        uuid ownerId FK
        datetime deletedAt
        datetime createdAt
        datetime updatedAt
    }

    Disponibilidade ||--o{ Slot : "gera"
    Slot ||--o{ Agendamento : "vincula"
    Agendamento ||--o{ HistoricoStatus : "possui"

    Disponibilidade {
        uuid id PK
        uuid profissionalId
        uuid clinicaId
        uuid servicoId
        date data
        time inicio
        time fim
        enum modalidade "PRESENCIAL | REMOTO"
        int duracaoSlotMin
        datetime createdAt
        datetime updatedAt
    }

    Slot {
        uuid id PK
        uuid disponibilidadeId FK
        datetime inicio
        datetime fim
        datetime createdAt
        datetime updatedAt
    }

    Agendamento {
        uuid id PK
        uuid slotId FK
        uuid pacienteId
        uuid profissionalId
        uuid servicoId
        uuid clinicaId
        datetime inicio
        datetime fim
        enum tipoAtendimento "CONSULTA | AVALIACAO | PROCEDIMENTO | RETORNO"
        enum modalidade "PRESENCIAL | REMOTO"
        enum status "AGENDADO | CONFIRMADO | CHEGOU | EM_ATENDIMENTO | REALIZADO | CANCELADO | FALTOU | REMARCADO"
        string motivo
        string origemDemanda
        datetime chegadaEm
        datetime inicioAtendimentoEm
        datetime fimAtendimentoEm
        datetime canceladoEm
        string motivoCancelamento
        uuid canceladoPorId
        uuid agendamentoOrigemId FK
        datetime createdAt
        datetime updatedAt
    }

    HistoricoStatus {
        uuid id PK
        uuid agendamentoId FK
        enum statusAnterior
        enum statusNovo
        datetime em
        uuid responsavelId
        string observacao
        datetime createdAt
        datetime updatedAt
    }
```

**Regras garantidas pelo banco** (migration `20261111_disponibilidade_sem_sobreposicao`, fora do `schema.prisma` porque o Prisma não modela `CHECK` nem `EXCLUDE`):

- `disponibilidades_fim_apos_inicio`: `fim > inicio`.
- `disponibilidades_sem_sobreposicao`: um profissional não tem duas disponibilidades com intervalos `[data+inicio, data+fim)` que se cruzam (`EXCLUDE USING gist`, extensão `btree_gist`). Janelas encostadas são permitidas.
- `agendamentos_slot_ocupado_uma_vez` (migration `20261126_agendamento_slot_ocupado_uma_vez`): índice único parcial em `agendamentos (slot_id)` com `status NOT IN ('CANCELADO', 'REMARCADO')`. Um slot tem no máximo um agendamento que o ocupa. O predicado repete `STATUS_QUE_LIBERAM_SLOT`: se a constante mudar, uma migration nova recria o índice. Encaixe (`slot_id` null) fica fora do índice.

Um slot está **ocupado** quando tem agendamento fora de `CANCELADO` e `REMARCADO` (RN01/RN04, constante `STATUS_QUE_LIBERAM_SLOT` em `apps/api/src/agendamentos/ocupacao-slot.ts`). Os horários de disponibilidade e slot são de America/Recife.

A **agenda do dia** (`GET /api/v1/agenda`, `apps/api/src/agenda/`) junta as duas tabelas: cada slot livre vira uma linha sem agendamento e cada agendamento do dia (pelo `inicio`, de 00:00 a 24:00 de Recife) vira uma linha com o estado, inclusive encaixes (`slotId` null) e cancelados/remarcados, cujo slot aparece também como livre. `temDisponibilidade` diz se há disponibilidade no dia para os filtros. Índices: `disponibilidades (data, profissional_id)` e `agendamentos (inicio)`, porque a recepção consulta o dia sem filtrar profissional.

A **criação de agendamento** (`POST /api/v1/agendamentos`, US-03, `apps/api/src/agendamentos/criacao/`) recebe `slotId`, `pacienteId`, `tipoAtendimento` e, opcionais, `motivo` e `origemDemanda`. Profissional, serviço, clínica, modalidade e horário vêm do slot. O paciente é conferido no Cadastro. O agendamento nasce `AGENDADO` com o primeiro registro do histórico. Antes de abrir a transação, a criação recusa o slot que já começou (`409`, `HORARIO_JA_PASSOU`; o slot que começa exatamente agora também conta como passado). Na transação, a criação trava a agenda do profissional e depois a do paciente (`travas-da-agenda.ts`, `pg_advisory_xact_lock`, sempre nessa ordem) e confere os dois conflitos (`409`, campo `code`):

- `HORARIO_INDISPONIVEL`: o slot já tem agendamento ativo. Traz `proximosHorariosLivres` (até 3 slots livres seguintes do mesmo profissional, serviço e modalidade).
- `CONFLITO_PACIENTE`: o paciente tem agendamento ativo que se sobrepõe ao horário, com qualquer profissional. Traz `agendamentoConflitante`.

Quem criar agendamento por outro caminho (remarcação, encaixe) deve usar as mesmas travas, na mesma ordem.

O **atendimento remoto** (US-10, DS-48/DS-49) usa a mesma rota. A modalidade é a da disponibilidade do slot: o corpo pode trazer `modalidade`, e se ela não for a que o horário oferece a API responde `400` com o campo em `errors.modalidade` ("Este horário não oferece atendimento remoto." ou "... presencial."), sem criar nada. No `REMOTO`, depois das checagens de conflito e ainda na transação, a API pede a sala ao **Telessaúde** (`apps/api/src/telessaude/`, interface `TelessaudeProvider`, escolhida por `TELESSAUDE_PROVIDER`; hoje só existe `mock`, que gera `https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-<id do agendamento>`). A sala fica em `agendamentos.sala_virtual_id` e `agendamentos.link_sala_virtual` (migration `20261129_agendamento_sala_virtual`, com o `CHECK agendamentos_sala_virtual_completa`: os dois juntos ou nenhum) e sai em `AgendamentoDto.salaVirtual` (`{ id, link }` ou `null`) e em `agenda.horarios[].agendamento.linkSalaVirtual`. No remoto, a chegada (`POST .../chegada`) representa a entrada do paciente na sessão [VALIDAR com o Time 08 se ela virá automática do Telessaúde].

---

## 📋 4. Catálogo Canônico de Endpoints da API

| Método | Endpoint | Proteção | Papel Mínimo | Descrição |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health/live` | Público | - | Verificação de processo vivo (*liveness*) |
| `GET` | `/health/ready` | Público | - | Verificação de prontidão com banco (*readiness*) |
| `GET` | `/api/v1/auth/login` | Público | - | Inicia fluxo OIDC no Keycloak |
| `GET` | `/api/v1/auth/callback` | Público | - | Processa retorno do Keycloak e emite sessão |
| `GET` | `/api/v1/auth/me` | Sessão | `USER` | Consulta perfil e sessão ativa do usuário |
| `GET` | `/api/v1/auth/account` | Sessão | `USER` | Redireciona para o Console de Conta do Keycloak |
| `POST` | `/api/v1/auth/logout` | Sessão + CSRF | `USER` | Revoga a sessão local ativa |
| `POST` | `/api/v1/auth/logout-all` | Sessão + CSRF | `USER` | Revoga todas as sessões do usuário |
| `GET` | `/api/v1/admin/access-check` | Sessão | `ADMIN` | Verificação de privilégios administrativos |
| `GET` | `/api/v1/users` | Sessão | `ADMIN` | Listagem paginada e filtrada de usuários |
| `POST` | `/api/v1/users` | Sessão + CSRF | `ADMIN` | Provisiona novo usuário no Keycloak |
| `GET` | `/api/v1/users/:id` | Sessão | `ADMIN` | Detalhes de um usuário específico |
| `PATCH` | `/api/v1/users/:id` | Sessão + CSRF | `ADMIN` | Atualiza dados de um usuário |
| `PATCH` | `/api/v1/users/:id/status` | Sessão + CSRF | `ADMIN` | Ativa ou desativa um usuário |
| `PATCH` | `/api/v1/users/me` | Sessão + CSRF | `USER` | Autoatendimento de perfil (nome) |
| `GET` | `/api/v1/tasks` | Sessão | `USER` | Lista tarefas com paginação, busca e filtros |
| `POST` | `/api/v1/tasks` | Sessão + CSRF | `USER` | Cria nova tarefa com ownership |
| `GET` | `/api/v1/tasks/:id` | Sessão | `USER` | Detalhes da tarefa (owner ou admin) |
| `PUT` | `/api/v1/tasks/:id` | Sessão + CSRF | `USER` | Atualiza tarefa respeitando regras de transição |
| `DELETE`| `/api/v1/tasks/:id` | Sessão + CSRF | `USER` | Remoção lógica (*soft delete*) da tarefa |
| `POST` | `/api/v1/disponibilidades` | Shell (`ShellAuthGuard`) | `USER` | Cadastra a disponibilidade do profissional e gera os slots (US-01) |
| `GET` | `/api/v1/disponibilidades` | Shell (`ShellAuthGuard`) | `USER` | Lista disponibilidades com slots livres/ocupados, por profissional e período |
| `GET` | `/api/v1/cadastro/pacientes` | Shell (`ShellAuthGuard`) | `USER` | Lista ou busca (`?busca=`) os pacientes do Cadastro para o Novo agendamento (T03) |
| `POST` | `/api/v1/cadastro/pacientes` | Shell (`ShellAuthGuard`) | `USER` | Cadastro rápido de paciente pela recepção; no modo `mock` fica em memória até a API reiniciar [VALIDAR COM TIME 01] |
| `GET` | `/api/v1/cadastro/profissionais` | Shell (`ShellAuthGuard`) | `USER` | Lista os profissionais do Cadastro (filtros das telas da Agenda, DS-63) |
| `GET` | `/api/v1/cadastro/servicos` | Shell (`ShellAuthGuard`) | `USER` | Lista os serviços do Cadastro (filtros das telas da Agenda, DS-63) |
| `GET` | `/api/v1/cadastro/clinicas` | Shell (`ShellAuthGuard`) | `USER` | Lista as clínicas do Cadastro (filtros das telas da Agenda, DS-63) |    
| `POST` | `/api/v1/agendamentos` | Shell (`ShellAuthGuard`) | `USER` | Agenda o paciente em um slot livre: nasce `AGENDADO`, com bloqueio de conflito do profissional e do paciente (US-03, DS-21); no remoto confere a modalidade e cria a sala virtual do Telessaúde (US-10, DS-49) |
| `POST` | `/api/v1/agendamentos/encaixes` | Shell (`ShellAuthGuard`) | `USER` | Encaixe fora dos slots livres na agenda do dia do profissional, com quem autorizou; respeita `ENCAIXE_LIMITE_POR_TURNO` e o conflito do paciente (US-13, DS-53) |
| `GET` | `/api/v1/agendamentos/:id` | Shell (`ShellAuthGuard`) | `USER` | Detalhe do agendamento: estado, horários, slot, participantes e histórico de status (DS-74) |
| `GET` | `/api/v1/agenda` | Shell (`ShellAuthGuard`) | `USER` | Agenda do dia: horários livres e agendamentos com estado, por data, profissional e serviço (US-12, DS-13) |
| `PUT` | `/api/v1/agendamentos/:id/vinculo` | Shell (`ShellAuthGuard`) | `USER` | Vincula o estudante e o preceptor (do Cadastro) ao atendimento, sem trocar o estado; estudante exige preceptor; sem estudante, remove (US-11, DS-57) |
| `POST` | `/api/v1/agendamentos/:id/confirmacao` | Shell (`ShellAuthGuard`) | `USER` | Confirma a presença (`AGENDADO` → `CONFIRMADO`) com canal e data/hora; o histórico guarda o canal (US-04, DS-41) |
| `POST` | `/api/v1/agendamentos/:id/remarcacao` | Shell (`ShellAuthGuard`) | `USER` | Remarca: cria um novo `AGENDADO` no slot escolhido (regras da US-03), ligado ao original, que fica `REMARCADO` com o motivo; nada muda se o horário não estiver livre (US-09, DS-45) |
| `POST` | `/api/v1/agendamentos/:id/chegada` | Shell (`ShellAuthGuard`) | `USER` | Registra a chegada (`CHEGOU`), só no dia do agendamento em Recife (US-05, DS-25) |
| `POST` | `/api/v1/agendamentos/:id/atendimento/inicio` | Shell (`ShellAuthGuard`) | `USER` | Inicia o atendimento (`CHEGOU` → `EM_ATENDIMENTO`) (US-06, DS-29) |
| `POST` | `/api/v1/agendamentos/:id/atendimento/fim` | Shell (`ShellAuthGuard`) | `USER` | Encerra o atendimento (`EM_ATENDIMENTO` → `REALIZADO`) (US-06, DS-29) |
| `POST` | `/api/v1/agendamentos/:id/falta` | Shell (`ShellAuthGuard`) | `USER` | Registra a falta (`FALTOU`), só sem chegada e depois do horário, motivo opcional (US-07, DS-33) |
| `POST` | `/api/v1/agendamentos/:id/cancelamento` | Shell (`ShellAuthGuard`) | `USER` | Cancela com motivo e origem obrigatórios; o horário volta a ficar livre (US-08, DS-37) |
| `GET` | `/api/v1/perfil/me` | Sessão | - | Consulta perfil de negócio do usuário na Agenda (RECEPCAO ou PROFISSIONAL) (DS-64) |

### 4.1. Ações sobre agendamento (convenção)

Cada ação que muda um agendamento (confirmar, chegada, cancelar, falta, iniciar/encerrar, vincular estudante) fica na sua própria pasta. Assim as tasks andam em paralelo e os MRs só se encontram em pontos de registro triviais (ver regra 5).

```text
apps/api/src/agendamentos/
├── agendamento.dto.ts             AgendamentoDto: formato único de resposta
├── agendamento-detalhe.ts         INCLUDE_DETALHE + paraAgendamentoDto
├── agendamento-estado.service.ts  transicionar(): RN08 + campos + histórico, numa transação
├── agendamentos.service.ts        obterPorId()
├── agendamentos.controller.ts     GET /agendamentos/:id
├── travas-da-agenda.ts           locks da agenda do profissional e do paciente
├── criacao/                       POST /agendamentos (US-03), não é ação: cria o agendamento
└── acoes/
    ├── index.ts                   ACOES_CONTROLLERS e ACOES_PROVIDERS (uma linha por ação)
    └── <acao>/
        ├── <acao>.controller.ts   POST /agendamentos/:id/<acao>
        ├── <acao>.dto.ts          corpo da requisição, se houver
        ├── <acao>.service.ts      regra específica da ação
        └── <acao>.service.spec.ts
apps/api/test/agendamentos-<acao>.e2e-spec.ts
```

Regras para cada ação:

1. O controller usa `@Controller('agendamentos')`, rota `:id/<acao>` com `ParseUUIDPipe`. O responsável vem de `@CurrentUser()` (usuário do Shell).
2. O service valida a regra própria da ação e troca o estado **só** por `AgendamentoEstadoService.transicionar(id, novoStatus, usuario.id, observacao, campos)`. Nunca faz `update` de `status` direto. Os campos gravados junto com a troca (ex.: `chegadaEm`, `canceladoEm`) vão em `campos`. Só passam os listados em `CAMPOS_DA_TRANSICAO` (filtro em runtime, não só no tipo). Se a ação precisa de outro campo, acrescente-o nessa lista (e crie a migration se a coluna não existir).
3. A resposta é `paraAgendamentoDto(await transicionar(...))`: o `transicionar` relê o agendamento com `INCLUDE_DETALHE` **dentro da transação**, então a resposta mostra exatamente o que a ação gravou, no mesmo formato do GET (não chame `obterPorId` depois, que leria fora da transação). A tela T05 só substitui o agendamento exibido.
4. Erros: `400` validação, `404` agendamento inexistente e `409` com `code` no ProblemDetails. O `transicionar` já devolve `TRANSICAO_NAO_PERMITIDA` (a RN08 não permite a troca) e `AGENDAMENTO_ALTERADO_POR_OUTRA_OPERACAO` (trava otimista: outra pessoa mexeu no agendamento ao mesmo tempo); a ação acrescenta os códigos da sua regra (ex.: `AGENDAMENTO_NAO_E_HOJE`). "Hoje" e horários são sempre no fuso da clínica: use `diaEmRecife`, `horaEmRecife` e `instanteEmRecife` de `disponibilidades/horario.ts`, sem repetir o fuso na ação.
5. O MR acrescenta o seu controller e o seu service em `acoes/index.ts`, cataloga a rota na tabela acima e roda `pnpm api:generate`. Esses são os únicos pontos compartilhados e vão conflitar entre MRs paralelos: em `acoes/index.ts` e na tabela, mantenha as linhas dos dois lados; `openapi.json` e `apps/web/src/lib/api-client/` são gerados, então aceite a versão da `main` e rode `pnpm api:generate` de novo, sem editar na mão.

Rotas das ações (implementadas ou sugeridas para as tasks abertas):

| Task | Pasta | Rota | Estado final |
| :--- | :--- | :--- | :--- |
| DS-41 | `confirmar/` | `POST /api/v1/agendamentos/:id/confirmacao` | `CONFIRMADO` |
| DS-25 | `registrar-chegada/` | `POST /api/v1/agendamentos/:id/chegada` | `CHEGOU` |
| DS-29 | `atendimento/` | `POST /api/v1/agendamentos/:id/atendimento/inicio` e `.../atendimento/fim` | `EM_ATENDIMENTO`, `REALIZADO` |
| DS-33 | `registrar-falta/` | `POST /api/v1/agendamentos/:id/falta` | `FALTOU` |
| DS-37 | `cancelar/` | `POST /api/v1/agendamentos/:id/cancelamento` | `CANCELADO` |
| DS-57 | `vinculo/` | `PUT /api/v1/agendamentos/:id/vinculo` | sem troca de estado (não usa `transicionar`); só de `AGENDADO` a `EM_ATENDIMENTO` |
| DS-45 | `remarcar/` | `POST /api/v1/agendamentos/:id/remarcacao` | original `REMARCADO`, novo `AGENDADO` (não usa `transicionar`: as duas gravações ficam na mesma transação da reserva) |
| DS-57 | `vinculo/` | `PUT /api/v1/agendamentos/:id/vinculo` | sem troca de estado (não usa `transicionar`) |

---

## ⚙️ 5. Diferenças entre Desenvolvimento e Produção

| Aspecto | Ambiente de Desenvolvimento (`development`) | Ambiente de Produção (`production`) |
| :--- | :--- | :--- |
| **Formato de Logs** | Colorido e legível no terminal (`NestLogger`) | JSON Estruturado com `requestId`, `timestamp` e `level` |
| **Segredos e Credenciais** | Valores padrão documentados no `.env.example` | Variáveis injetadas via Vault, KMS ou CI/CD secrets |
| **Cookies de Sessão** | `Secure: false` (para suporte a `http://localhost`) | `Secure: true` (estritamente sobre conexões HTTPS) |
| **Swagger UI** | Habilitado em `/api/docs` | Desabilitado ou protegido sob firewall corporativo |
| **Banco de Dados** | Docker Compose local com seed (`pnpm db:seed`) | PostgreSQL gerenciado com backups e migrations via pipeline |
| **Keycloak** | Instância local Docker na porta `8080` com realm importado | IdP corporativo de alta disponibilidade com TLS |
