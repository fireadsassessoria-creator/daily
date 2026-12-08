# Etapa 2B.2 — acesso por módulo, permissões, auditoria e revogação

Projeto Supabase externo de testes: `zcdrbhcpfgqvveaqhypm`. Lovable Cloud continua desligado.
Nenhum e-mail é enviado; convites seguem por link manual.

## O que passou a existir no banco

- Enum `public.app_permission` com as 16 permissões das ações que já existem:
  - Clínica inteira: `clinica.editar`, `modulos.criar`, `equipe.gerenciar`, `historico.ver`.
  - Por módulo: `modulo.ver`, `modulos.editar`, `modulos.inativar`, `modulos.excluir`,
    `especialidades.criar/editar/excluir`, `profissionais.ver/criar/editar/inativar/excluir`.
- `role_max_permissions(role)` — teto por função. `owner`/`admin` podem tudo;
  `reception`, `professional` e `finance` têm teto `modulo.ver`. Checkbox não vira administrador.
- Concessões explícitas: `clinic_member_modules`, `clinic_member_permissions`,
  `clinic_invite_modules`, `clinic_invite_permissions` (todas com chave cruzada `clinic_id + id`,
  o que impede apontar para módulo/membro de outra clínica).
- `clinic_access_audit` — somente leitura pelo cliente (`historico.ver`); nenhuma política de
  escrita, gravação apenas por função `security definer`. Não guarda token nem senha.
- Funções de decisão (`security definer`, `search_path` fixo, sem recursão de RLS):
  `has_clinic_perm`, `has_module_perm`, `has_any_module_perm`, `can_view_module`,
  `can_see_professional`, `can_change_professional`, `clinic_member_id`, `is_own_member`,
  `specialty_module_id`, `can_manage_clinic` (hoje = `equipe.gerenciar`).
- Gatilhos de integridade: bloqueiam troca de `clinic_id`/`module_id` para contornar permissão e
  exigem autoridade no estado antigo E no novo ao atualizar módulo/profissional.
  Criar módulo concede o módulo a quem criou (`grant_module_to_creator`).
- RPCs revisadas: `list_clinic_members` (devolve `module_ids` e `permissions`),
  `update_clinic_member`, `set_clinic_member_active`, `remove_clinic_member`,
  `create_clinic_invite`, `revoke_clinic_invite`, `peek_clinic_invite`, `accept_clinic_invite`,
  `save_professional`, `list_clinic_access_audit`.
- `EXECUTE` revogado de `anon`/`public` em todas as funções do schema `public`; funções internas
  não são executáveis nem por `authenticated`.

### Migração de dados

Membros não proprietários existentes receberam concessões explícitas equivalentes ao acesso que
já tinham (todos os módulos então existentes + as permissões correspondentes à função), para não
perder acesso. Proprietário continua com a clínica inteira, sem linhas de concessão.
Convites pendentes antigos ficaram sem módulos/permissões explícitos: no aceite eles concedem
apenas a função e nenhum módulo — a pessoa cai no estado de "acesso limitado" e quem gerencia a
equipe libera os módulos. Política assumida: convite antigo nunca concede mais do que o novo
modelo permitiria.

## Regras aplicadas no servidor

- Módulo novo **não** é liberado automaticamente para os membros existentes.
- Admin só delega módulos e permissões que ele mesmo possui, nunca se eleva, não altera nem
  remove o proprietário e não edita os próprios privilégios.
- Profissional compartilhado por vários módulos só pode ser alterado por quem tem autoridade em
  **todos** os módulos dele. `save_professional` remove apenas vínculos de módulos sobre os quais
  quem edita tem autoridade — vínculos invisíveis no formulário são preservados.
- No aceite, o convite é reconferido contra a autoridade **atual** de quem convidou; se essa
  pessoa foi desativada ou perdeu `equipe.gerenciar`, o aceite retorna `sem-autoridade`.
- Desativar um membro corta o acesso na consulta seguinte, mesmo com JWT já emitido, porque todas
  as políticas exigem `clinic_members.active`. Vínculos em outra clínica continuam válidos e o
  cadastro do profissional é preservado.

## Testes executados no banco (papel `authenticated`, `auth.uid()` de usuários fictícios)

Executados em transação revertida (`rollback`), com `set_config('role','authenticated')` e
`request.jwt.claims` de cada usuário fictício. Nenhum dado real do usuário foi alterado e nenhum
e-mail foi enviado. Fixtures: duas clínicas (Alfa e Beta) e dois módulos na Alfa (M1 e M2).

Resultado: **18 de 18 verificações passaram**.

1. Recepção com M1 enxerga apenas M1 (M2 invisível).
2. Admin com M1 renomeia M1; renomear M2 afeta 0 linhas.
3. Inativar M2 sem autoridade: 0 linhas.
4. Excluir M2 sem autoridade: 0 linhas.
5. Profissional vê apenas o próprio cadastro, não o do colega.
6. Admin de M1 não altera profissional compartilhado M1+M2 (erro de autoridade).
7. Admin de M1 não cria profissional em módulo não autorizado.
8. Criação e edição negadas não deixam resíduo; vínculos preservados.
9. Proprietário da Beta não enxerga nada da Alfa.
10. Admin não concede módulo que não possui.
11. Admin não concede permissão acima do teto da função (recepção não vira administrador).
12. Admin não altera os próprios privilégios.
13. Admin não altera nem remove o proprietário.
14. Especialidade criada apontando outra clínica: negada.
15. Tentativa de trocar `clinic_id`/`module_id` para contornar permissão: negada pelo gatilho.
16. Convite com escopo criado; aceite concede exatamente M1 + `modulo.ver`.
17. Auditoria: legível só com `historico.ver`; INSERT/UPDATE/DELETE pelo cliente negados.
18. Membro desativado perde acesso à Alfa na consulta seguinte, mantém o vínculo na Beta e o
    cadastro do profissional continua intacto.

Uma falha intermediária (`permission denied for function specialty_module_id`) foi corrigida com o
`GRANT EXECUTE` correspondente e o conjunto foi reexecutado.

## O que foi feito no aplicativo

- `src/lib/data/roles.ts`: catálogo de permissões com escopo (clínica × módulo), rótulos em
  português e `roleMaxPermissions()` espelhando o teto do banco.
- `src/lib/data/store.tsx`: carrega módulos e permissões do vínculo; expõe `membership`,
  `isOwner`, `permissions`, `allowedModuleIds`, `can()`, `canInModule()`; revalida os acessos ao
  retomar o foco/visibilidade e a cada 3 minutos com a aba visível, limpando seleções perdidas e
  sem exibir dados antigos após erro de revalidação.
- `src/components/app/Page.tsx`: sem módulo autorizado, mostra **acesso limitado** — nunca o
  onboarding de nova clínica. `RequireManage` aceita a permissão exigida.
- `src/routes/_authenticated/configuracoes.index.tsx`: separa "ação da clínica inteira" de
  "ações por módulo" e esconde editar/inativar/excluir/especialidades sem permissão.
- `src/routes/_authenticated/profissionais.tsx`: criar exige autoridade em algum módulo; editar e
  inativar exigem autoridade em todos os módulos do profissional; o formulário só oferece módulos
  autorizados.
- `src/routes/_authenticated/configuracoes.equipe.tsx`: seleção de módulos e permissões no convite
  e por membro (itens acima do teto ou fora dos direitos de quem gerencia ficam desabilitados),
  desativar/reativar, remover e a seção **Histórico de acessos** somente leitura.
- `src/routes/convite.tsx`: mostra módulos e permissões do convite e trata `sem-autoridade`.

## Verificações do aplicativo

- `bunx tsgo --noEmit`: sem erros.
- Build do preview: sem erros no registro de build.

## Limites desta etapa

- A interface de permissões cobre apenas ações que já existem. Nada de receber, estornar,
  exportar ou cancelar atendimento aparece na tela.
- Pacientes, agenda operante, prontuário, financeiro e administrador da plataforma continuam fora.
- Sem SMTP: o convite continua sendo um link compartilhado manualmente.
- Os testes de ponta a ponta pela interface com contas reais distintas não foram executados por
  mim; a verificação de autorização é a bateria no banco descrita acima, que é a camada que de
  fato decide.
