# Etapa 5A — Financeiro da clínica

Escopo entregue: categorias financeiras, lançamentos manuais, contas a pagar, fluxo de caixa e
totais por módulo e consolidado dos módulos autorizados. As etapas 1 a 4B foram preservadas.

## Banco

Tabelas novas (todas com `clinic_id` + `module_id` obrigatórios, RLS habilitada e **sem** políticas
nem privilégios para `anon`/`authenticated`: o acesso é só por RPC verificada):

- `finance_categories` — nome, tipo (`entrada`/`saida`), módulo, ativa. Nome único por módulo e tipo.
- `finance_payables` — descrição, categoria de saída, fornecedor opcional, valor em centavos,
  vencimento, situação (`pendente`/`paga`/`cancelada`), data de pagamento, observação, `request_id`.
- `finance_entries` — tipo, categoria compatível, descrição, valor em centavos, competência,
  data efetiva, situação (`previsto`/`realizado`/`cancelado`), observação, `payable_id`, `request_id`.
- `finance_events` — auditoria enxuta: entidade, ação, valor e autor. Nunca guarda observações.

Garantias no banco: valor sempre > 0; categoria do mesmo módulo e do mesmo tipo (chave estrangeira
composta); conta paga não permite alterar valor/módulo/categoria; conta cancelada não é paga nem
reaberta; lançamento cancelado é definitivo; nenhuma exclusão física (gatilho de bloqueio de DELETE);
`request_id` único por clínica para lançamentos e contas; índice único garante **uma** saída por conta paga.

RPCs (`security definer`, `search_path` fixo, `revoke ... from public, anon`, `grant execute to authenticated`):
`save_finance_category`, `list_finance_categories`, `save_finance_entry`, `cancel_finance_entry`,
`save_payable`, `pay_payable`, `cancel_payable`, `list_payables`, `finance_flow`, `finance_summary`.
`log_finance_event` não é executável pelo cliente.

O fluxo e os totais **leem** `charge_payments` e `charge_refunds` da 3B (entradas e saídas realizadas
pela data real) — nada é copiado nem duplicado. Cobrança cancelada sem recebimento não gera entrada.

## Permissões

Novas: `financeiro.lancamentos_gerenciar`, `financeiro.contas_pagar_gerenciar`,
`financeiro.categorias_gerenciar`. Teto por função atualizado: owner/admin todas; financeiro passa a
ter as três; recepção e profissional inalterados. Concessão idempotente aplicada a membros ativos
`admin`/`finance` que já tinham módulos e a convites pendentes, sem ampliar módulos.

## Interface

A página Financeiro ganhou abas, sem novo item de menu: **Resumo** (entradas e saídas realizadas,
saldo, previstos e contas vencidas), **Fluxo de caixa** (filtros de módulo, período, tipo, situação e
origem — Atendimento, Manual, Conta a pagar), **Contas a pagar** (criar, editar pendente, dar baixa
com confirmação, cancelar com motivo), **Categorias** (criar e inativar por módulo) e
**Cobranças de atendimentos** (a lista da 3B, inalterada). Filtro "Todos os módulos autorizados"
disponível em todas as abas. Moeda pelo parser validado na 3B; `request_id` gerado por formulário.

## Validação executada

Duas baterias em transação desfeita, com papel `authenticated` e dados fictícios (sem `service_role`):

1. financeiro e owner criam categoria, lançamento e conta apenas em módulo autorizado; módulo não
   autorizado recusado;
2. categoria de entrada recusada em saída; valor zero recusado;
3. `request_id` repetido não duplica; baixa repetida devolve a mesma saída (uma só);
4. conta paga não aceita alteração de valor; conta cancelada não é paga;
5. cancelamentos preservam o histórico e saem dos totais;
6. pagamento e estorno reais da 3B aparecem uma única vez no fluxo, com totais 30000/10000/20000;
7. consolidado e fluxo somam apenas módulos autorizados;
8. recepção, profissional e membro inativo não veem fluxo nem totais e não criam registros;
   leitura direta das tabelas negada.

Verificação de tipos e compilação limpas.
