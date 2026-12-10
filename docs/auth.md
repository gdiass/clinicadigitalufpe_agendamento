# Autenticação e autorização no módulo

Este documento descreve a arquitetura de identidade implementada e sua evolução planejada, conforme o `SRD.md`.

## Princípio

Como módulo hospedado pelo Shell, a Agenda adota:
- **Shell** como ponto de autenticação e identidade;
- **Keycloak único da Clínica Digital** como IdP administrado pelo Shell;
- **cookie de sessão do Shell** para o navegador;
- **validação no backend** antes de executar regras protegidas;
- **cargos** traduzidos em perfis de negócio da Agenda.

Este módulo não inicia login, troca código OIDC, cria sessões locais ou gerencia credenciais.

## Fluxo implementado

```text
1. O usuário acessa uma rota `/schedules/*` no Shell.
2. O Shell verifica sua sessão e identifica o usuário.
3. O MFE consulta a sessão no Shell e carrega seu perfil.
4. A chamada do MFE chega à API com cookie ou cabeçalho de autorização.
5. O `ShellAuthGuard` consulta `SHELL_BASE_URL/api/v1/auth/me`.
6. A API recebe `ShellUser` com id, nome, e-mail, papel e cargos.
7. `ShellPerfilProvider` traduz os cargos em `RECEPCAO` ou `PROFISSIONAL`.
```

## Responsabilidades

O Shell fornece:
- login e logout;
- sessão segura;
- `GET /api/v1/auth/me`;
- papel `USER` ou `ADMIN`;
- `realmRoles` e `roles`.

A API fornece:
- `ShellAuthGuard`;
- `@CurrentUser()`;
- tradução de cargos para perfis;
- regras de acesso da Agenda.

O MFE fornece:
- consulta da sessão no Shell;
- proteção visual por perfil;
- rotas `/schedules/*`.

## Perfis de negócio

| Perfil | Uso |
| --- | --- |
| `RECEPCAO` | marca, confirma, recebe, remarca, cancela e registra ausência |
| `PROFISSIONAL` | acompanha sua agenda e executa o atendimento |

O mapeamento atual está em [docs/integracoes/cargos-keycloak.md](integracoes/cargos-keycloak.md).

Em desenvolvimento, `PERFIL_PROVIDER=mock` permite o uso de `X-Dev-Perfil`. Em produção e no ambiente integrado, use `PERFIL_PROVIDER=shell`.

## Segurança

- não armazenar token do Keycloak no MFE;
- enviar cookies em chamadas ao Shell e à API;
- validar sessão e perfil na API;
- não confiar apenas em ocultação de rotas no frontend;
- nunca registrar identificadores sensíveis em URLs ou logs;
- usar HTTPS e cookies seguros fora de `localhost`.
