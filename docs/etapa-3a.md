# Etapa 3A — Pacientes e agenda operacional

## Banco (Supabase `zcdrbhcpfgqvveaqhypm`)

- `clinics.timezone` (padrão `America/Sao_Paulo`).
- `patients` — clínica + módulo, nome obrigatório, telefone/nascimento/e-mail/observação opcionais,
  situação ativo/inativo, `request_id` para evitar duplicidade por reenvio. Cadastros são
  independentes por módulo; nada é unido entre módulos.
- `professional_availability` — faixas por profissional, módulo e dia da semana (várias por dia).
- `professional_blocks` — bloqueios pontuais do profissional, válidos em todos os módulos da clínica.
- `appointments` — clínica, módulo, paciente, profissional, início/fim, situação, observação,
  chegada, cancelamento (autor, motivo), `origin_appointment_id` para retorno, `request_id`.
- `appointment_events` — autor e data de cada alteração (sem painel de auditoria na interface).

Regras aplicadas no banco:

- Restrição de exclusão (`EXCLUDE ... WITH &&`) por profissional considerando apenas situações
  ativas: sobreposição é recusada mesmo entre módulos diferentes e mesmo em disputa simultânea.
  Consecutivos são permitidos; cancelados liberam o horário.
- Gatilho de validação: agendamento precisa caber numa faixa de disponibilidade do profissional
  naquele módulo e não pode cair sobre bloqueio.
- Gatilhos de bloqueio/disponibilidade recusam a alteração enquanto houver compromisso em conflito;
  nada é cancelado automaticamente.
- RLS por módulo e ação (`pacientes.*`, `agenda.*`, `disponibilidade.gerenciar`), com o profissional
  restrito aos próprios agendamentos e o financeiro à consulta mínima da agenda. Conflito em módulo
  sem acesso aparece apenas como "profissional indisponível".
- RPCs `cancel_appointment` e `register_arrival`.

## Interface

- `src/lib/data/agenda.ts` — acesso a dados, fuso America/Sao_Paulo e mensagens de erro em PT-BR.
- `pacientes.tsx` — lista com paginação (20), busca por nome/telefone, filtros de situação e período
  de cadastro, ficha com dados, próximos agendamentos e histórico.
- `PatientDialog.tsx` — cadastro/edição, inativação e alerta de possível duplicidade (nome+telefone
  no mesmo módulo) mostrando os semelhantes sem unir registros.
- `agenda.tsx` — calendário lateral, Hoje, filtro de profissionais, colunas por profissional, visão
  diária e semanal, filtro pelo módulo atual e visão agregada (com o módulo no cartão). Cartões com
  nome, horário, duração e situação em texto além da cor. Estados vazios reais.
- `AppointmentPanel.tsx` — agendar a partir do horário livre (módulo, paciente, profissional, data,
  horário, duração, observação), busca de pacientes com telefone e nascimento para distinguir
  homônimos, "Cadastrar novo paciente" no mesmo painel (o paciente é preservado mesmo se o
  agendamento falhar), remarcar, editar observação, registrar chegada, cancelar com motivo opcional
  e agendar retorno vinculado à origem.
- `AvailabilityDialog.tsx` — faixas semanais por módulo e bloqueios pontuais (inclusive dia inteiro),
  abertos pela tela de Profissionais.

## Verificado

- Typecheck e build limpos.
- Regras de conflito, disponibilidade e permissão são garantidas no banco; a interface apenas
  traduz o erro.

## Pendências / fora do escopo

- Sem pagamentos, prontuários, lembretes, Google Agenda, dashboard, importação e Lovable Cloud.
- Sem recorrência, feriados, salas ou equipamentos.
- Validação funcional com dados fictícios deve ser feita na aplicação com uma conta de teste:
  Profissionais → Disponibilidade, depois Agenda → horário livre.
