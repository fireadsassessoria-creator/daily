# Cópia de auditoria do Daily

Este repositório é uma **cópia de leitura** do código do Daily, preparada para a
auditoria de segurança e para o estudo de integração com o LeadPlay.

- **Origem:** repositório `fireadsassessoria-creator/med-module-manager`, commit
  `937147d75c32a4e7e6d2a01e5f88ddcd1473d4b8` (23/11/2026), o mesmo que o Lovable
  registra como último commit sincronizado do projeto.
- **Forma:** um único commit inicial com o estado desse commit, sem o histórico
  anterior (147 commits).
- **Diferenças intencionais:** ver [AJUSTES-DA-COPIA.md](AJUSTES-DA-COPIA.md).
- **Não está ligado ao Lovable.** Os textos de `README.md` e `AGENTS.md` sobre
  sincronização com o Lovable valem para o repositório de origem, não para este.
  O desenvolvimento continua no repositório de origem.

## Mapa do código

| Área | Caminho |
|---|---|
| Frontend (TanStack Start + React) | `src/routes/`, `src/components/`, `src/hooks/`, `src/lib/` |
| Servidor da aplicação (SSR, tratamento de erro, CSRF) | `src/server.ts`, `src/start.ts` |
| Cliente Supabase e autenticação | `src/lib/auth.tsx`, `src/integrations/supabase/` |
| Permissões (espelho do teto por função) | `src/lib/data/roles.ts`; regra efetiva no banco (`has_module_perm`, `role_max_permissions`, RLS) |
| Acesso a dados | `src/lib/data/*.ts` (consultas e chamadas de funções do banco) |
| Esquema, funções, RLS e gatilhos | `supabase/migrations/` (88 arquivos) |
| Teste de regressão de acesso (SQL) | `tests/professional-access-regression.sql` |
| Função de servidor (envio de convite por e-mail) | `supabase/functions/create-and-send-clinic-invite/` |
| Build | `package.json`, `bun.lock`, `bunfig.toml`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js` |

`src/integrations/supabase/client.server.ts` (cliente com chave de serviço) e
`src/integrations/supabase/auth-middleware.ts` existem, mas nenhum código os importa.

### Agenda (ponto de integração)

| Operação | Onde |
|---|---|
| Consultar disponibilidade | `src/lib/data/agenda.ts` — leitura de `professional_availability` |
| Cadastrar / remover disponibilidade | `src/lib/data/agenda.ts` — insert/delete em `professional_availability` (gatilho `availability_guard`) |
| Listar agendamentos | `src/lib/data/agenda.ts` — leitura de `appointments` |
| Criar agendamento | `src/lib/data/agenda.ts` — insert em `appointments` |
| Alterar agendamento (horário, profissional etc.) | `src/lib/data/agenda.ts` — update em `appointments` |
| Cancelar / excluir / registrar chegada | funções `cancel_appointment`, `delete_appointment`, `register_arrival` |

Em `appointments` atuam os gatilhos `appointments_validate`,
`appointments_guard_authorization` (reserva de sessões de guia de convênio),
`appointments_log` e `audit_appointments`, além das políticas RLS de leitura,
criação e alteração. Uma integração externa deve passar por essas regras.

## Configurações que existem só nos painéis

Nada abaixo está versionado. Os valores **não** foram copiados para cá.

| Onde | O que | Como exportar ou documentar |
|---|---|---|
| Supabase · Authentication | Provedores de login, URL do site e URLs de retorno, modelos de e-mail, envio (SMTP), regras de senha e de confirmação | Documentar a partir do painel, ou ler pela Management API (`GET /v1/projects/{ref}/config/auth`) omitindo campos secretos |
| Supabase · Edge Functions | Segredo `RESEND_API_KEY`; a função `create-and-send-clinic-invite` está publicada com `verify_jwt = false` | `supabase secrets list` (mostra só nomes); `supabase functions download create-and-send-clinic-invite` |
| Supabase · Storage | Buckets `prontuario` (privado) e `marca-daily` (público) e suas políticas | Documentar a partir do painel; as políticas aparecem no dump de esquema |
| Supabase · Banco | Esquema real em produção (para confirmar que não há mudanças fora das migrations) | `supabase db dump --schema-only` (sem dados) |
| Lovable · hospedagem | Variáveis de ambiente do app (nomes em `.env.example`), domínio, publicação (destino Cloudflare via Nitro) | Documentar a partir do painel do Lovable |
| Resend | Domínio de envio e registros DNS | Documentar a partir do painel do Resend e do provedor de DNS |

## Build e registro privado do Lovable

`bun.lock` resolve 31 pacotes a partir de um registro npm privado do Lovable
(`europe-west4-npm.pkg.dev`), entre eles `@supabase/*`, `@tanstack/*`
(router e start), `zod`, `seroval` e `@babel/*`. O `vite.config.ts` usa
`@lovable.dev/vite-tanstack-config`. Fora do ambiente do Lovable, a instalação
com esse lock exige acesso a esse registro; sem ele, a alternativa é gerar um
lock novo a partir do registro público npm (as versões podem divergir).

Na preparação desta cópia, a instalação e o build **não puderam ser executados**:
o registro privado não estava acessível. Ver "Validação" em
[AJUSTES-DA-COPIA.md](AJUSTES-DA-COPIA.md).
