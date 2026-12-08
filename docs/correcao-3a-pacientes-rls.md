# Correção — cadastro de pacientes bloqueado por RLS (`zcdrbhcpfgqvveaqhypm`)

## Problema

`POST /patients?select=...` retornava 403 (`42501`). A política de leitura era
`can_see_patient(id)`, que relia a própria tabela `patients`; no `INSERT ... RETURNING`
a linha recém-criada não era visível para o `RETURNING`, e a operação falhava mesmo com
`pacientes.criar` concedido. Não era falta de acesso do proprietário.

## Migração (única, pequena)

- Nova função `can_see_patient_row(_clinic_id, _module_id, _patient_id)` (`stable`,
  `security definer`, `search_path = public`), que avalia clínica/módulo recebidos da
  própria linha, sem reler `patients`:
  - exige `has_module_perm(clinic_id, module_id, 'pacientes.ver')`;
  - se a função na clínica é `professional` **ou** há `professional_id` vinculado, só vê
    pacientes com atendimento do próprio profissional — e, se o vínculo estiver nulo para
    a função `professional`, não vê ninguém;
  - demais perfis (proprietário, administrador, recepção) veem os pacientes dos módulos
    autorizados.
- `EXECUTE` apenas para `authenticated`; revogado de `public`/`anon`.
- `can_see_patient(uuid)` mantida, agora delegando à função nova (outros usos preservados).
- `patients_select` passou a usar `can_see_patient_row(clinic_id, module_id, id)`.

Não foram alteradas as políticas de `INSERT`, `UPDATE` e `DELETE`, nem funções de
proprietário/administração, nem o frontend.

## Teste executado (papel `authenticated`, com ROLLBACK)

Bloco `DO` com `role = authenticated` e `request.jwt.claims.sub` da conta proprietária
ativa da Clínica de Teste 2A, no módulo Medicina:

- `INSERT ... RETURNING id` com nome fictício `ZZ Teste Ficticio RLS` → **ok**
  (`4877136c-…`, id apenas do teste desfeito);
- `SELECT` do mesmo registro no mesmo contexto → **ok** (nome retornado);
- `UPDATE` do mesmo registro → **ok**;
- `SELECT` de pacientes de outras clínicas → **0 linhas** (isolamento mantido).

O bloco terminou com exceção proposital, desfazendo tudo. Conferido depois:
nenhum registro `ZZ Teste Ficticio%` permanece na tabela. Nenhum dado existente foi alterado.
