# Etapa 2B.1 — Equipe, convites por link e permissões básicas

Escopo entregue: vínculo de usuários à clínica com funções fixas, convites por link com
prazo, e filtro de navegação por função. Nada de pacientes, agenda operante, prontuários
ou finanças foi antecipado.

## Conceitos mantidos separados

- **Identidade** (conta Supabase Auth) — criada no `/auth`.
- **Vínculo** (`clinic_members`) — liga uma conta a uma clínica com uma função.
- **Cadastro de profissional** (`professionals`) — permanece independente. Convidar alguém
  como "Profissional" pode, opcionalmente, apontar para um cadastro existente; nunca cria
  nem duplica um profissional.

## Funções

| Função | Áreas visíveis |
| --- | --- |
| Proprietário | todas, inclusive configurações e equipe |
| Administrador da clínica | todas, mas não altera nem remove o proprietário |
| Recepção | agenda, pacientes |
| Profissional | agenda |
| Financeiro | agenda, financeiro, indicadores |

A matriz de navegação está em `src/lib/data/roles.ts`. Ela **não é** o controle de
segurança: a autorização real é aplicada no banco (RLS + funções `security definer`).

## Convites

- `create_clinic_invite` gera um código aleatório; o banco guarda apenas o hash. O código
  aparece uma única vez, logo após a criação, em Configurações › Equipe e acessos.
- Validade de 7 dias; aceite único; só pode ser aceito pela conta cujo e-mail confere.
- Criar convite novo para o mesmo e-mail revoga o anterior; `revoke_clinic_invite` cancela
  manualmente.
- `peek_clinic_invite` informa a situação (`valido`, `expirado`, `revogado`, `aceito`,
  `email-diferente`, `invalido`) sem revelar dados de outras clínicas.
- `accept_clinic_invite` cria o vínculo e marca o convite como aceito na mesma transação.
- Não há envio automático de e-mail: o link é compartilhado manualmente até que o SMTP
  esteja configurado. A tela diz isso explicitamente.

## Telas

- `/configuracoes/equipe` (substitui a antiga página estática de perfis): membros ativos,
  troca de função, remoção, convites pendentes e histórico.
- `/convite?token=…` — pública; sem sessão, guarda o destino em `sessionStorage` e volta
  automaticamente após o login.

## Verificações

- `tsgo --noEmit` sem erros e build OK.
- Políticas conferidas: `clinic_invites` só é lida por quem administra a clínica;
  `clinic_members` é lida pelo próprio usuário ou por quem administra.

## Fora do escopo (2B.2 em diante)

Permissões detalhadas por ação, administrador da plataforma, envio de e-mail transacional
e auditoria completa de acessos.
