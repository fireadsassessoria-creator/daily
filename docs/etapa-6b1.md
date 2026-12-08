# Etapa 6B.1 — Administração de clínicas clientes

Área separada para os donos do SaaS acompanharem as clínicas clientes e controlarem o
estado operacional delas. Não dá acesso a pacientes, prontuários, documentos, agenda
nem valores financeiros.

## Modelo

- `platform_admins` — `user_id` único, função `owner`/`admin`, `active`, datas.
  Independente de `clinic_members`: ser administrador da plataforma não cria vínculo
  com nenhuma clínica nem concede permissões clínicas.
- `clinics` ganhou `lifecycle_status` (`teste` | `ativa` | `suspensa` | `cancelada`,
  padrão `teste`), `status_changed_at`, `status_changed_by` e `status_reason`.
  Mudar o status nunca apaga dados.
- `platform_clinic_events` — histórico imutável (trigger bloqueia alteração/exclusão)
  com clínica, status anterior e novo, motivo, autor e horário. Sem dados clínicos.

## Segurança

- RLS ligada nas tabelas novas, sem políticas diretas: nada é lido por `anon` ou
  `authenticated` sem passar por RPC.
- RPCs `SECURITY DEFINER` com `search_path` fixo e `EXECUTE` só para `authenticated`:
  `platform_session`, `platform_list_clinics` (busca, filtro, paginação limitada no
  servidor), `platform_get_clinic`, `platform_set_clinic_status`.
- `is_platform_admin()` exige registro ativo e não é executável diretamente pelo
  usuário logado.
- Bloqueio central: `clinic_is_operational()` considera operacional apenas `teste` e
  `ativa`. Os helpers `is_clinic_member`, `is_clinic_owner`, `clinic_role_of`,
  `clinic_member_id`, `has_clinic_perm`, `has_module_perm` e `has_any_module_perm`
  passaram a exigir clínica operacional — a suspensão vale imediatamente no servidor.
- `is_clinic_linked()` mantém a clínica visível na carga de sessão mesmo suspensa ou
  cancelada, para a interface mostrar o aviso em vez de tratar a pessoa como sem conta.
- `platform_set_clinic_status` trava a linha da clínica (`FOR UPDATE`), exige motivo
  para suspender/cancelar e é idempotente por `request_id`.
- O administrador da plataforma não altera a própria autorização por esta tela, não
  apaga clínica, não troca proprietário e não entra como usuário.

## Bootstrap

Não há promoção automática: nem o primeiro usuário, nem proprietários de clínica.
No banco de testes, um usuário existente foi inserido manualmente em
`platform_admins` como `owner` ativo. **Em produção o bootstrap é manual**, por SQL
direto no banco, feito por alguém com acesso administrativo.

## Interface

- `/plataforma` — shell próprio "Administração da plataforma", fora do AppShell da
  clínica; visível só para administrador ativo.
- Lista com busca, filtro de situação, paginação e colunas: clínica, proprietário,
  situação, módulos ativos/total, membros ativos, criada em e ação Ver.
- Detalhe com metadados, histórico de status e mudança de situação com confirmação e
  motivo quando exigido.
- Clínica suspensa/cancelada: membros veem uma tela clara com a situação e orientação
  para procurar o responsável, sem menus operacionais e sem envio ao onboarding.

## Testes (transação desfeita, dados fictícios)

- Usuário comum e proprietário de clínica: `platform_session` retorna não-admin e as
  RPCs da plataforma são recusadas; leitura direta de `platform_clinic_events` negada.
- Administrador da plataforma: lista apenas metadados (sem pacientes/finanças), busca e
  filtro de situação funcionam.
- Suspender sem motivo é recusado; `teste → ativa` e `ativa → suspensa` geram um evento
  cada; `request_id` repetido devolve `changed: false` e não duplica (3 eventos ao todo).
- Com a clínica suspensa, o proprietário perde vínculo e permissões, mas a clínica
  continua visível na carga de sessão com o status.
- Reativar restaura vínculo, permissões e módulos sem recriá-los; os dados seguem
  intactos.
