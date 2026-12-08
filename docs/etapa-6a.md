# Etapa 6A — Orçamentos, planos/convênios e contas a receber

Entregue sobre as etapas 1–5B, sem alterar o que já existia.

## Dados

- `budget_plans` — planos e convênios por clínica e módulo (nome obrigatório e único
  no módulo ignorando maiúsculas, operadora e observação opcionais, ativo/inativo).
- `budgets` — orçamento por paciente e módulo: número sequencial por módulo,
  situação (`rascunho`, `enviado`, `aprovado`, `recusado`, `cancelado`), pagador
  (`paciente`, `convenio`, `ambos`; plano obrigatório quando há convênio), validade,
  observação, desconto, total bruto e total final, tudo em centavos.
- `budget_items` — itens ordenados; subtotal calculado no servidor.
- `budget_installments` — parcelas da aprovação, cada uma ligada a **uma** cobrança
  (`charge_id` único).
- `budget_events` — histórico com autor e horário, sem dados clínicos.

Sem exclusão física em nenhuma dessas tabelas.

## Cobranças continuam canônicas

`charges` ganhou a coluna `origin` (`atendimento` ou `orcamento`) e `appointment_id`
passou a aceitar nulo **somente** para parcela de orçamento (restrição
`charges_origin_check`). Cobranças de atendimento existentes seguem idênticas.
Recebimentos e estornos continuam em `charge_payments`/`charge_refunds` pelas RPCs
`register_charge_payment`, `refund_charge_payment` e `cancel_charge` — nenhum valor é
copiado para outra tabela, então cada movimento aparece uma única vez no Financeiro 5A
e nos Indicadores 5B. `save_charge`, `get_appointment_finance`, `list_charges` e a aba
"Cobranças de atendimentos" continuam exclusivos de agendamentos.

## RPCs (SECURITY DEFINER, `search_path` fixo, EXECUTE só para `authenticated`)

`list_budget_plans`, `save_budget_plan`, `list_budgets`, `get_budget`, `save_budget`,
`set_budget_status`, `approve_budget`, `list_receivables`. Os auxiliares `budget_log` e
`budget_load` não têm EXECUTE para `anon`/`authenticated`. As tabelas novas têm RLS
ligada e nenhuma política: só as RPCs acessam.

Regras conferidas no banco: rascunho editável; enviado volta a rascunho ou vai a
aprovado/recusado; aprovado, recusado e cancelado não mudam itens nem valores; recusa
e cancelamento exigem motivo; aprovação exige ao menos um item, 1 a 24 parcelas mensais
e é idempotente por `request_id`; orçamento de total zero é aprovado sem gerar cobrança;
cancelamento é bloqueado se qualquer parcela já tiver recebimento ou estorno.

Distribuição das parcelas: valor base inteiro e o resto de centavos distribuído nas
primeiras parcelas, somando exatamente o total.

## Permissões

Novas: `orcamentos.ver`, `orcamentos.gerenciar`, `orcamentos.aprovar`,
`orcamentos.cancelar`, `planos.gerenciar`. Proprietário e administrador têm todas;
recepção vê e monta orçamentos; financeiro vê, aprova, cancela e gerencia planos;
profissional não recebe nenhuma. Concessão idempotente aos membros ativos e convites
pendentes, nos módulos que já possuíam. A tela Equipe e acessos já lista as novas
permissões.

## Interface

- Ficha do paciente: aba **Orçamentos** (lista, criação/edição com itens e desconto,
  detalhe com ações, parcelas com recebimento e histórico).
- Configurações › módulo: seção **Planos e convênios**.
- Financeiro: aba **Contas a receber** com origem, paciente, módulo, referência,
  vencimento, total, recebido, saldo e situação.
- Indicadores: o detalhamento de "a receber" e "vencido" passou a aceitar cobrança sem
  atendimento e mostra "Orçamento nº …".

## Validação

Em transação desfeita (`begin … rollback`) com papel `authenticated`: orçamento de
R$ 100,01 com desconto de R$ 0,01 aprovado em 3 parcelas gerou 3334/3333/3333 centavos
(soma exata) com vencimentos mensais; a segunda chamada com o mesmo `request_id` não
duplicou nada; `list_charges` seguiu com 0 linhas (não mostra orçamento) enquanto
`list_receivables` trouxe as 3 parcelas com referência "Orçamento nº 1"; um recebimento
de R$ 10,00 apareceu na parcela; o cancelamento foi recusado por haver recebimento; o
detalhamento de indicadores trouxe as 3 parcelas. Typecheck e build sem erros.

## Correção pontual (pós-entrega)

- Detalhe do orçamento: "Editar" abre o formulário (o estado de edição passou a ter
  precedência) e o salvamento volta ao detalhe atualizado.
- Planos e convênios: nome, operadora e **observação** podem ser editados; observação
  também está disponível na criação. Inativar/reativar continua igual e não há exclusão
  física — tudo pela mesma `save_budget_plan` e `planos.gerenciar`.
- `approve_budget`: com total positivo, recusa quantidade de parcelas maior que o total
  em centavos ("Parcelas demais para este valor…"), evitando parcela de valor zero. A
  tela valida antes de chamar. Total zero segue aprovado sem cobrança; 1–24 e soma exata
  mantidos.
- `list_charges`: filtra `origin = 'atendimento'` e `appointment_id not null` já no CTE
  base, antes de contagem, filtros e paginação. `list_receivables` continua com as duas
  origens.
- `get_budget`: cada parcela devolve também `payments` (com `refundedCents` e `refunds`).
  O detalhe mostra recebimentos e estornos e permite estornar com motivo, valor limitado
  ao disponível e `request_id` idempotente, usando `refund_charge_payment`; o botão exige
  `financeiro.estornar` e o banco valida de novo.

Validação em transação desfeita com papel `authenticated`: R$ 0,01 em 2 parcelas recusado
com a mensagem acima; R$ 100,01 em 3 parcelas somando 10001 centavos; recebimento de
R$ 10,00 visível na parcela e estorno parcial de R$ 4,00 deixando recebido R$ 6,00;
`list_charges` com 0 linhas e `list_receivables` com as 3 parcelas. Typecheck e build sem
erros.
