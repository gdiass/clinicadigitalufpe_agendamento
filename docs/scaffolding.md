# Execução e provisionamento local

Este repositório não é um template standalone a ser renomeado e distribuído como novo projeto. Ele é o módulo de Agendamento integrado à plataforma Clínica Digital.

Os scripts `setup.sh` e `setup.mjs` podem preparar o ambiente local deste repositório, mas não substituem o provisionamento do Shell.

## Ambiente integrado

O ambiente de desenvolvimento precisa ter:

- Shell ativo em `SHELL_BASE_URL`;
- MFE disponível em `WEB_BASE_URL`;
- API disponível em `API_BASE_URL`;
- PostgreSQL exclusivo do módulo;
- Cadastro configurado para `mock` ou para uma URL HTTP implementada;
- Telessaúde configurado para `mock` ou provedor integrado.

## Setup local

```bash
cp .env.example .env
pnpm setup
pnpm dev
```

`pnpm setup` sobe ou prepara PostgreSQL, aplica migrations e executa seed conforme a configuração atual. `pnpm dev` inicia API e MFE.

## Flags e scripts legado

Scripts de scaffolding podem existir no repositório por origem histórica, porém não são o fluxo de integração atual. Alterações que renomeiam aplicação, banco ou URLs precisam preservar:

- prefixo `/schedules`;
- nome de MFE `schedulesMfe`;
- exposição `./App`;
- `SHELL_BASE_URL`;
- `VITE_SHELL_BASE_URL`;
- relação com a API em `API_BASE_URL`.
