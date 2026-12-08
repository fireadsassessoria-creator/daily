# Etapa 5B — Indicadores e relatórios essenciais

Painel gerencial na rota `/indicadores`, calculado somente com dados reais já
existentes (agenda, cobranças/recebimentos/estornos da 3B e financeiro da 5A).
Nenhuma tabela nova, nenhum dado copiado ou duplicado.

## Permissão

- Nova permissão por módulo `indicadores.ver` (enum `app_permission`, rótulo
  "Ver indicadores e relatórios" na matriz de acessos).
- Teto por função: owner e admin (todas as permissões), finance passa a incluir
  `indicadores.ver`. Recepção e profissional continuam sem acesso.
- Concessão idempotente a membros ativos e convites pendentes com função
  admin ou finance que já tinham módulos autorizados. Nenhum módulo novo foi
  liberado, nenhum usuário foi reativado.
- Revogar a permissão bloqueia imediatamente: as RPCs recalculam o escopo a
  cada chamada via `has_module_perm`.

## Consultas (todas SECURITY DEFINER, `search_path = public`)

- `indicators_scope(clinic, module_ids)` — auxiliar; EXECUTE revogado de
  public, anon e authenticated.
- `indicators_summary(clinic, module_ids, from, to, professional)` → JSONB.
- `indicators_by_professional(...)` → produção por profissional.
- `indicators_details(clinic, kind, module_ids, from, to, professional, limit, offset)`
  → detalhamento paginado (20 por vez, `total_count` embutido).

As três últimas têm EXECUTE apenas para `authenticated`; período invertido ou
ausente é recusado com "Período inválido". Nenhuma tabela é exposta.

## Definições

1. **Atendimentos** — agendamentos com início dentro do período (fuso da
   clínica), com a distribuição pelos estados reais.
2. **Faltas** — `faltou / (faltou + chegou + em_atendimento + concluído)`.
   Cancelados e apenas agendados/confirmados ficam fora do denominador;
   denominador zero mostra "—".
3. **Ocupação** — minutos de agendamentos não cancelados ÷ minutos de
   disponibilidade cadastrada menos bloqueios. Intervalos são unidos por
   profissional antes da soma, então a mesma pessoa em dois módulos não conta
   duas vezes e o valor nunca passa de 100%. Sem disponibilidade: "—".
4. **Recebimentos líquidos** — `charge_payments` menos `charge_refunds` pela
   data real, nos módulos autorizados. O detalhamento lista pagamentos com
   valor positivo e estornos com valor negativo, respeita o filtro de
   profissional e soma exatamente o valor do cartão.
5. **Saldo a receber / vencido** — cobranças ativas com valor maior que zero e
   **vencimento dentro do período filtrado**: valor menos recebido líquido;
   vencido exige ainda vencimento anterior a hoje no fuso da clínica.
   Contas a pagar não entram.
6. **Saídas realizadas** e 7. **Resultado de caixa** — mesma fonte canônica do
   fluxo da 5A (lançamentos realizados + recebimentos + estornos), sem
   duplicação de contas pagas.
8. **Retornos** — agendamentos com `origin_appointment_id`. **Remarcações** —
   eventos `remarcado` gravados em `appointment_events` no período.
9. **Produção por profissional** — concluídos, valor cobrado das cobranças
   ativas dos atendimentos do período e recebido do período (pagamentos menos
   estornos pela data real), que reconcilia com "Recebimentos líquidos" quando
   o mesmo filtro de profissional é aplicado.

Na tela, se o profissional escolhido deixar de pertencer ao escopo (troca de
clínica, do módulo do cabeçalho ou do filtro), o filtro volta para "Todos".


## Testes (transação desfeita, papel `authenticated`, sem service_role)

Clínica fictícia com dois módulos (apenas um autorizado), profissional em
ambos, disponibilidade 08:00–12:00 nos dois módulos, bloqueio de 1 h, três
agendamentos (concluído, faltou, cancelado) e cobrança de R$ 200 com R$ 50
recebidos:

- consolidado: 3 atendimentos, faltas 1 com base 2, disponíveis 7 140 min
  (30 dias × 240 min − 60 de bloqueio, sem duplicar os dois módulos), ocupados
  120 min, recebido líquido R$ 50, a receber e vencido R$ 150, resultado R$ 50;
- módulo não autorizado: tudo zero;
- profissional inexistente: sem atendimentos;
- membro inativo: tudo zero; recepção sem `indicadores.ver`: tudo zero;
- produção reconcilia (1 concluído, R$ 200 cobrado, R$ 50 recebido);
- detalhamentos de atendimentos, recebimentos e a receber respeitam os filtros
  e retornam `total_count` correto.

## Limitações

- Os cartões de saídas e resultado de caixa usam o fluxo financeiro da clínica,
  que não é vinculado a profissional; o filtro de profissional atua sobre
  agenda, recebimentos de atendimentos e saldos.
- Remarcações são contadas pelos eventos gravados a partir da etapa 3A;
  alterações anteriores a esse registro não existem no modelo.
- Sem exportação, PDF, metas ou comparativos — fora do escopo desta etapa.
