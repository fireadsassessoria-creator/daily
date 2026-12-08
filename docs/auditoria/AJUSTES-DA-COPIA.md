# Ajustes feitos nesta cópia

Origem: `fireadsassessoria-creator/med-module-manager`, commit
`937147d75c32a4e7e6d2a01e5f88ddcd1473d4b8`. Fora os itens abaixo, todos os
arquivos são idênticos aos da origem.

## 1. `.env` removido

O arquivo `.env` da origem (URL e chave pública do Supabase) não foi incluído.
Em seu lugar há `.env.example`, só com nomes de variáveis e valores fictícios.

## 2. Migration `20260915233946_e05011aa-7fc7-4a2d-b4ea-28d0fe4e8716.sql`

Removido o bloco "Cupom já cadastrado": dois comandos de dados que
cadastravam um cupom real de desconto (com o e-mail de uma pessoa) e o
vinculavam a planos. No lugar ficou um comentário. Os valores removidos não
são reproduzidos aqui.

Não mudou: criação das tabelas `commercial_coupons`,
`commercial_coupon_plans` e `commercial_coupon_redemptions`, RLS, permissões
(`revoke`/`grant`), cadastro dos planos e todas as funções. Nenhum cupom
substituto foi criado.

Coerência: nenhuma outra migration se refere a esse cupom nem a
`commercial_coupons`/`commercial_coupon_plans`/`commercial_coupon_redemptions`;
as funções da própria migration consultam cupons pelo código informado e
tratam a ausência ("Cupom inválido ou indisponível."). Sem o bloco, um banco
criado a partir destas migrations simplesmente começa sem cupons.

Observação: o banco de produção não foi alterado e continua com o cupom
original.

## 3. Arquivos adicionados

- `.env.example`
- `docs/auditoria/README.md`
- `docs/auditoria/AJUSTES-DA-COPIA.md`

## Validação

Executado na preparação, sem acesso a produção:

- Varredura de segredos nos arquivos da cópia (chaves privadas, tokens de
  GitHub/AWS/Stripe/Slack/Resend, chaves `sb_secret_`, JWTs, URLs de banco com
  senha): nenhuma ocorrência de valor.
- Busca pelo e-mail e pelo código do cupom removidos: nenhuma ocorrência.
- Comparação arquivo a arquivo com o commit de origem: só diferem os itens
  1 a 3 acima.
- Migrations aplicadas em dois bancos PostgreSQL 16 locais e descartáveis
  (com objetos mínimos imitando o Supabase: papéis, `auth`, `storage`): um
  com as migrations originais, outro com as desta cópia. As 88 aplicaram nos
  dois. O esquema resultante (`pg_dump --schema-only`) é idêntico; a única
  diferença é de dados: 1 cupom e 2 vínculos com planos na origem, nenhum
  nesta cópia.
- Verificação de tipos (`tsc --noEmit`) e lint (`eslint .`): resultados
  idênticos aos da origem (os erros existentes vêm de pacotes que não puderam
  ser instalados e de formatação já presente na origem).

Achado pré-existente (não corrigido, igual na origem): num banco limpo, a
migration `20260915233946` falha ao cadastrar o plano "Starter" como padrão,
porque a migration `20260907122159` já cadastra outro plano padrão (restrição
`platform_plans_one_default`). No teste, os planos existentes foram marcados
como não padrão antes dessa migration, só para seguir com a comparação. Para
recriar o banco do zero a partir destas migrations, esse ponto precisa de
tratamento.

Não executado:

- Instalação de dependências e build: bloqueados pelo registro privado do
  Lovable (ver `docs/auditoria/README.md`).
- `tests/professional-access-regression.sql`: exige usuários e dados de teste
  (fixtures) que não existem no repositório.
- Nenhuma verificação usou o banco de produção.
