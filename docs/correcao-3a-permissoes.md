# Correção 3A — permissões (banco `zcdrbhcpfgqvveaqhypm`)

Uma única migração, sem mudanças de interface e sem tocar nos dados de teste.

## 1. Leitura de pacientes e agenda

As políticas `patients_select`, `appointments_select`, `appointments_update`,
`appointment_events_select` e `appointments_insert` chamam funções às quais o papel
`authenticated` não tinha `EXECUTE`, o que virava "Sem permissão para esta ação neste módulo".

Concedido o mínimo necessário, mantendo `anon`/`public` sem acesso:

- `can_see_patient(uuid)`
- `can_see_appointment(uuid, uuid, uuid)`
- `member_professional_id(uuid)`

Verificado: `has_function_privilege('authenticated', ...)` = true e `anon` = false.

## 2. Permissões dos membros já existentes

Inserção idempotente (`on conflict do nothing`) em `clinic_member_permissions` das permissões
novas da etapa 3A (`pacientes.*`, `agenda.*`, `disponibilidade.gerenciar`) para membros
**ativos**, **não proprietários** e que **já possuem módulos autorizados**, limitadas ao teto de
`role_max_permissions(role)`. Nenhum módulo novo foi liberado, nenhuma função foi elevada e o
proprietário continua com acesso pela regra existente. Convites novos seguem concedendo apenas o
escopo escolhido.

## 3. Permissão por ação em agendamentos

`validate_appointment()` passou a exigir, além das regras já existentes:

- **UPDATE**
  - `status = 'cancelado'` ou qualquer alteração de `cancelled_at`/`cancelled_by`/`cancel_reason`
    exige `agenda.cancelar` (o caminho recomendado continua sendo `cancel_appointment`).
  - `arrived_at` ou `status = 'chegou'` exige `agenda.chegada` (caminho: `register_arrival`).
  - Mudança de `starts_at`/`ends_at`/`professional_id`/`notes` exige `agenda.editar`.
  - Qualquer outra situação (`confirmado`, `em_atendimento`, `concluido`, `faltou`) é recusada:
    ainda não existe na interface.
- **INSERT**: só na situação `agendado`, sem `arrived_at` nem campos de cancelamento.

Preservados: bloqueio de conflito (restrição de exclusão), disponibilidade, bloqueios, vínculo
profissional×módulo, paciente ativo e imutabilidade de clínica/módulo/paciente.

## Validação

- Grants conferidos por consulta ao catálogo (item 1).
- Contagem de concessões após a migração compatível com os membros existentes (item 2).
- Regras do item 3 são de gatilho no banco: alguém com `agenda.editar` e sem
  `agenda.cancelar`/`agenda.chegada` remarca e edita observação, mas recebe recusa ao tentar
  cancelar ou registrar chegada — inclusive por escrita direta na tabela.
- Typecheck e build limpos (nenhuma alteração de código foi necessária).
- O teste de ponta a ponta na prévia com a conta proprietária depende de você: o ambiente de
  automação não consegue autenticar neste Supabase externo.
