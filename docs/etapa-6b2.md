# Etapa 6B.2 — Planos, assinaturas e limites (gestão comercial manual)

## Escopo
Gestão comercial manual pela administração da plataforma. Sem checkout, cartão, boleto, Stripe,
e-mail ou cobrança automática. Nenhuma funcionalidade clínica foi alterada e não existem níveis
diferentes de funcionalidades: todos os planos dão acesso a tudo, mudando apenas os limites.

## Banco
- `platform_plans` — nome, descrição, mensalidade opcional (centavos), módulos incluídos, usuários
  incluídos, dias de teste, preços opcionais de módulo/usuário adicional, `is_default`, `active`.
- `clinic_subscriptions` — uma por clínica: plano, estado comercial
  (`teste`, `ativa`, `pagamento_pendente`, `suspensa`, `cancelada`), início, fim do teste, próximo
  vencimento, `module_limit`, `user_limit`, observação administrativa.
- `platform_subscription_events` — histórico imutável (trigger bloqueia UPDATE/DELETE) com ator,
  data, clínica, ação, valores anteriores/novos, motivo e `request_id`.
- Todas com RLS ligada e **sem políticas**: acesso apenas por RPCs `SECURITY DEFINER` com
  `search_path = public` e `EXECUTE` somente para `authenticated`.

RPCs: `platform_list_plans`, `platform_save_plan`, `platform_set_plan_active`,
`platform_get_subscription`, `platform_update_subscription` (idempotente por `request_id`,
um único evento) e `clinic_subscription_overview` (proprietário/administrador da própria clínica).
Helpers internos revogados de `anon`/`authenticated`: `clinic_module_limit`, `clinic_user_limit`,
`clinic_commercial_snapshot`, gatilhos de limite.

## Limites (impostos no banco)
- `trg_enforce_module_limit` — criar ou reativar módulo acima do limite é recusado.
- `trg_enforce_member_limit` — criar, ativar ou reativar `clinic_members` acima do limite é recusado.
- `trg_enforce_invite_limit` — convite considera membros ativos + convites pendentes válidos.
- Profissional sem login (`professionals`) não conta como usuário.
- Reduzir limite nunca apaga nem inativa nada: apenas impede novas criações/ativações.
- Mensagens de erro em português, exibidas diretamente nas telas existentes.

## Compatibilidade
- Plano piloto interno (1 módulo, 15 usuários, 30 dias, sem preço) marcado como padrão.
- Backfill: cada clínica existente recebeu assinatura com limite = maior entre o padrão e o uso ativo
  atual, então nenhuma clínica perdeu capacidade.
- Clínicas novas recebem assinatura automaticamente (trigger em `clinics`).
- `lifecycle_status` (6B.1) continua sendo o **único** bloqueio operacional; o estado comercial é
  informativo nesta etapa.

## Interface
- `/plataforma/planos` — lista, criação, edição e inativação de planos (com confirmação).
- `/plataforma/:clinicId` — seção "Plano e assinatura" com plano, estado, datas, limites, uso,
  histórico e ajuste com confirmação.
- `/configuracoes/plano` — "Plano e utilização", visível só para proprietário e administrador:
  plano, estado, datas, módulos e usuários ativos/limite e orientação quando o limite é alcançado.

## Validação (transação desfeita)
Membro comum bloqueado em planos e na consulta da assinatura; proprietário consulta só a própria
clínica; limite de módulo e de usuário recusados pelo banco; profissional sem login não consome vaga;
redução de limite preserva registros; `platform_admin` altera assinatura gerando exatamente um evento
(repetição do mesmo `request_id` não duplica); nenhuma clínica ficou sem assinatura; histórico
imutável confirmado.

## Pendências
- Cobrança, faturamento e notificações continuam fora do escopo.
- Estados comerciais não bloqueiam nada automaticamente; a suspensão operacional continua manual pela
  situação da clínica.
- Os testes usaram usuários simulados em transação desfeita, não contas reais logadas.
