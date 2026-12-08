# Etapa 3B — financeiro do atendimento

## Banco (Supabase externo `zcdrbhcpfgqvveaqhypm`)

- Enum `app_permission` + `role_max_permissions`: `financeiro.atendimento_ver`,
  `financeiro.cobranca_gerenciar`, `financeiro.receber`, `financeiro.estornar`,
  `financeiro.cobranca_cancelar`, `financeiro.ver`.
  Recepção: ver/definir valor/receber. Financeiro: as seis (estorno e cancelamento continuam
  concessões que o administrador escolhe na tela Equipe). Profissional: nenhuma.
- Migração idempotente concedeu as permissões novas a membros ativos de recepção/financeiro
  apenas nos módulos já autorizados; não reativa membros nem amplia módulos.
- Tabelas `charges`, `charge_payments`, `charge_refunds`, `charge_events`, sempre coerentes com
  clínica/módulo/paciente do agendamento (índice único `appointments_coherence_key` + chave
  composta). Valores em centavos inteiros. RLS só de leitura; escrita apenas por RPC.
- RPCs `save_charge`, `register_charge_payment`, `refund_charge_payment`, `cancel_charge`,
  `get_appointment_finance`, `list_charges`: validam permissão por módulo, bloqueiam a linha
  (`for update`), impedem receber acima do saldo e estornar acima do disponível, usam
  `request_id` como chave de reenvio e gravam autor/data/motivo em `charge_events`.
  Recebimentos e estornos são imutáveis; não há DELETE pelo cliente.

## Interface

- `src/lib/data/finance.ts` — chamadas, centavos, formatação BRL e mensagens em PT-BR.
- `src/components/app/FinanceSection.tsx` — seção "Pagamento" no painel do atendimento: valor,
  recebido líquido, saldo pendente, situação textual, definir/editar cobrança (valor zero =
  "Sem cobrança"), registrar recebimento (Pix, dinheiro, débito, crédito, transferência, outro),
  histórico com autor/data/valor/forma, estorno com motivo e cancelamento de cobrança com motivo.
  Botões desabilitados durante o envio; atualização sem fechar o painel.
- `AppointmentPanel.tsx` — a seção aparece em qualquer agendamento salvo, inclusive cancelado,
  com aviso de que o financeiro precisa ser resolvido.
- `financeiro.tsx` — lista paginada das mesmas cobranças (sem duplicar lançamentos) com filtros de
  módulo autorizado, período de vencimento, situação e busca por paciente; "Abrir atendimento"
  reutiliza o mesmo painel. Sem `financeiro.ver` em nenhum módulo, a área explica que a operação
  é feita pela Agenda.

## Testes executados

- Typecheck e build limpos.
- No banco, como `authenticated` (nunca `service_role`) em transação desfeita, com a conta
  proprietária da Clínica de Teste 2A: cobrança de R$ 200,00 → R$ 80,00 Pix + R$ 120,00 dinheiro,
  saldo zero; reenvio do mesmo `request_id` não duplica; recebimento acima do saldo recusado;
  valor da cobrança abaixo do recebido recusado; estorno de R$ 30,00 reabriu saldo de R$ 30,00;
  estorno acima do disponível recusado; cancelamento sem motivo recusado; cobrança cancelada
  preserva recebimentos e recusa novos; 5 eventos registrados.
- Negação: proprietário de outra clínica não enxerga a cobrança (painel, RLS e lista vazios) e
  recebimento cruzado é recusado.

## Pendências

- Conferência visual na prévia com a sessão do usuário (este ambiente não autentica no Supabase
  externo do cliente).
- Fora do escopo: contas a pagar, DRE, comissões, relatórios, gráficos, gateway e integrações.

## Revisão da 3B — correções aplicadas

1. **Segurança:** `charge_received_cents(uuid)` deixou de ter `EXECUTE` para `authenticated`,
   `anon` e `public`. Continua sendo usada internamente pelas RPCs (todas `security definer`),
   então nenhuma operação autorizada foi afetada e não é mais possível descobrir o total de uma
   cobrança de outra clínica por ID.
2. **Filtros:** a interface e `list_charges` usam os mesmos valores (`sem_cobranca`, `aberto`,
   `parcial`, `pago`, `devolucao_pendente`, `cancelada_resolvida`, `todas`). A lista agora separa
   cobrança cancelada já acertada de cancelada com líquido em caixa.
3. **Dinheiro:** `parseMoney` passou a ser determinístico para o formato brasileiro, sem
   ponto flutuante: `"200"`=20000, `"0,01"`=1, `"1.234"`=123400, `"1.234,56"`=123456,
   `"1234.56"`=123456. Rejeita texto inválido, negativo, mais de duas casas e valores acima do
   limite do campo inteiro do banco.
4. **Lista:** operações financeiras feitas dentro do painel avisam a tela Financeiro
   (`onFinanceChanged`), que recarrega a lista mantendo o painel aberto e os filtros como estavam.

### Testes executados nesta revisão

Todos no banco, como `authenticated` e em transações desfeitas (fixtures fictícias; nenhum dado
real alterado; `service_role` usado só para criar fixtures de membros, nunca como prova de acesso):

- Chamada direta a `charge_received_cents` → *permission denied*; `get_appointment_finance` e
  `list_charges` continuam respondendo para a conta autorizada.
- Ciclo completo de uma cobrança fictícia conferindo cada filtro: `sem_cobranca`, `aberto`,
  `parcial`, `pago`, `parcial` após estorno, `devolucao_pendente`, `cancelada_resolvida`
  (0 enquanto havia líquido, 1 depois da devolução) e `todas` — todos corretos.
- Acesso: recepção autorizada vê o financeiro do atendimento, define valor e recebe, mas é
  recusada ao estornar e ao cancelar cobrança, e não vê a lista geral; financeiro sem a concessão
  de estorno é recusado e vê a lista; profissional, membro inativo e membro sem o módulo liberado
  não veem nem operam (0 linhas em `charges`).
- `parseMoney`: 18 casos focados (válidos, inválidos, negativos, três casas, agrupamento
  ambíguo e estouro do inteiro) — todos corretos.
- Typecheck e build limpos.

**Não executado:** conferência visual na prévia com a sessão do usuário (este ambiente não
autentica no Supabase externo do cliente).
