# Convênios — Parte 2: faturamento, repasse, filtros e indicadores

Particular permanece exatamente como na Parte 1. Para convênio/plano o ciclo é:
aguardando faturamento → faturado/solicitado → recebido parcialmente → recebido.
Somente repasses efetivos entram no caixa.

## Banco (uma migration aditiva)

- `charges`: novos campos `plan_requested_on`, `plan_protocol`,
  `plan_received_cents`, `plan_last_received_on`; `plan_billing_status` agora
  aceita `faturado`, `recebido_parcial`, `recebido` (existentes preservadas).
- `charge_payments.source` (`particular` | `convenio`, padrão `particular`):
  identifica a origem do dinheiro sem alterar recebimentos já registrados.
- Helpers internos `charge_received_particular_cents` /
  `charge_received_plan_cents`: SECURITY DEFINER, sem EXECUTE para
  public/anon/authenticated — chamados apenas dentro das RPCs protegidas.
- `register_charge_payment` / `register_charge_payments`: passam a validar o
  saldo somente sobre a parcela do paciente (amount − plan_expected) e gravam
  `source = 'particular'`.
- `mark_charge_plan_billed`: exige `financeiro.cobranca_gerenciar`; cobrança de
  convênio ativa ainda aguardando; idempotente (repetição retorna `false` sem
  efeito); não movimenta caixa; registra evento `convenio_faturado`.
- `register_plan_payment`: exige `financeiro.receber`; recusa particular,
  cancelada, outra clínica/módulo, valores nulos/negativos/acima do saldo
  esperado e qualquer repasse antes da solicitação
  (`aguardando_faturamento` → "Marque a solicitação ao convênio antes de
  registrar o repasse"); idempotente por `request_id`; grava o recebimento com
  `source = 'convenio'` e atualiza status/saldo/datas; evento
  `convenio_repasse`.
- `list_plan_charges` e `plan_finance_summary`: leituras SECURITY DEFINER com
  escopo por `has_module_perm(..., 'financeiro.ver')` — módulos sem permissão
  financeira não aparecem na lista nem nos totais.
- Funções mutáveis revogadas de `public` e `anon`; EXECUTE apenas para
  `authenticated`, com validação interna de permissão por módulo.

## Interface

- Financeiro › nova aba "Convênios": filtros combináveis por módulo,
  operadora/plano, situação do convênio, vencimento e paciente; tabela com
  paciente, atendimento, módulo, operadora/plano, esperado, recebido, saldo,
  datas e situação; ações "Marcar como solicitado" (data + protocolo opcional)
  e "Registrar repasse" (valor, data e forma de recebimento já existentes);
  cartões com aguardando solicitação, solicitado a receber, recebido de
  convênios, saldo esperado e particular (recebido/em aberto); tabela por
  operadora/plano.
- Indicadores: seção "Convênios e planos no período" com os mesmos totais
  reais, composição particular × convênio e valores por operadora; estado vazio
  quando não há cobranças de convênio.

## Arquivos

- `src/lib/data/finance.ts` — tipos, RPCs de faturamento/repasse, lista e
  resumo de convênios, rótulos de situação e mensagens de erro.
- `src/components/app/PlanReceivables.tsx` (novo) — aba de convênios.
- `src/routes/_authenticated/financeiro.tsx` — aba "Convênios".
- `src/routes/_authenticated/indicadores.tsx` — seção de convênios.

## Limitações reais

- Estorno de repasse do convênio usa o fluxo de estorno já existente sobre o
  pagamento; a situação do convênio não retrocede automaticamente ao estornar.
- Edição de cobrança de convênio já faturada/recebida deve ser evitada pela
  operação (cancelar e refazer); o banco garante coerência de valores.
- Sem integração com sistemas de convênio (TISS etc.): a solicitação é apenas
  registrada, não transmitida.
