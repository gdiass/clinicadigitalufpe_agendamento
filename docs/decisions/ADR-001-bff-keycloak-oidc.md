# ADR-001: Identidade Delegada ao Shell

## Status
Aceito

## Contexto
Este repositório é um módulo integrado ao Shell da Clínica Digital. O Shell concentra autenticação, sessão e identidade institucional em um único fluxo. Repetir esse fluxo em cada MFE/API criaria sessões paralelas e duplicaria a integração com o Keycloak.

## Decisão
Adotamos a delegação de identidade ao Shell:
- O MFE nunca recebe ou armazena tokens do Keycloak.
- O Shell administra login, logout e cookie de sessão.
- A API encaminha os cookies/cabeçalhos recebidos ao `GET /api/v1/auth/me` do Shell.
- `ShellAuthGuard` converte a resposta em `ShellUser` da requisição.
- O perfil funcional da Agenda é derivado dos cargos desse usuário.

## Consequências
### Positivas
- **Segurança Robusta:** Proteção contra vazamento de tokens via ataques XSS, pois scripts maliciosos não conseguem ler cookies `HttpOnly`.
- **Didática Clara:** Demonstra aos alunos o padrão recomendado pela IETF (*OAuth 2.0 for Browser-Based Applications*) e OWASP.
- **Isolamento de Credenciais:** Centralização da política de senhas, MFA e federação no Keycloak, mantendo a aplicação desacoplada.

### Negativas / Mitigações
- Necessidade de proteção contra CSRF em requisições de mutação (`POST`, `PUT`, `DELETE`), mitigada pela inclusão do `CsrfGuard` e cookies `SameSite=Lax`.
- Dependência da disponibilidade do Shell, mitigada por timeout curto, health checks e mensagem explícita de indisponibilidade.
