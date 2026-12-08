# Etapa 2A — Autenticação real e persistência no Supabase de testes

Ambiente: projeto Supabase externo autorizado `gestao-clinicas-teste` (ref `zcdrbhcpfgqvveaqhypm`,
organização FIRE ASSESSORIA, região sa-east-1). Lovable Cloud **não** foi habilitado.
Somente dados fictícios. Nada foi publicado.

## Modelo de dados

| Tabela | Conteúdo | Observações |
| --- | --- | --- |
| `clinics` | clínica (nome) | raiz do isolamento |
| `clinic_members` | vínculo usuário ↔ clínica com papel | nesta etapa apenas `owner` ativo |
| `clinic_modules` | módulos/departamentos (nome, cor, ativo) | pertencem a uma clínica |
| `specialties` | especialidades livres | pertencem a um módulo |
| `professionals` | cadastro do profissional da clínica | cadastro ≠ login |
| `professional_modules` | profissional ↔ módulo | escopo validado por clínica |
| `professional_specialties` | profissional ↔ especialidade | trigger exige módulo autorizado |

Identidade de login (`auth.users`), vínculo (`clinic_members`) e cadastro de profissional
(`professionals`) são conceitos separados. Criar profissional não cria usuário nem convite.
Tabelas de pacientes, agenda, prontuário e financeiro **não** foram criadas.

Integridade: UUIDs gerados no banco, chaves estrangeiras, restrições de escopo por clínica,
`created_at`/`updated_at` com trigger, bloqueio de exclusão quando há vínculos (sem cascatas
destrutivas a partir do cliente) e inativação preservando histórico.

Imutabilidade de escopo e vínculos: a função `public.forbid_link_change()` (plpgsql,
`search_path = public`) rejeita qualquer UPDATE que altere `clinic_id`, `professional_id`,
`module_id` ou `specialty_id` de um registro existente ("Vínculo imutável: remova e crie
novamente"). Mudança de vínculo exige remover e recriar, nunca editar o escopo no lugar.
Também é bloqueado remover o vínculo de um módulo enquanto houver especialidade do
profissional dependente desse vínculo (sem especialidade órfã).

## Autorização

- RLS habilitada em todas as tabelas, inclusive nas de vínculo; acesso anônimo negado.
- Grants explícitos e mínimos por tabela/função; nenhuma política genérica de "qualquer
  usuário autenticado".
- Função `is_clinic_owner(uuid)` (`SECURITY DEFINER`, `search_path = public`) é a base das
  políticas: somente o proprietário ativo lê e altera os cadastros da própria clínica.
- Verificações aplicadas à linha existente e aos novos valores, impedindo troca de `clinic_id`,
  auto-promoção e alteração do proprietário por edição direta.
- RPC atômica `create_clinic_with_first_module(_clinic_name, _module_name, _module_color)`
  cria clínica + vínculo de proprietário + primeiro módulo em uma transação, usando
  `auth.uid()` validado internamente; execução restrita a `authenticated`.
- RPC atômica `save_professional(...)`: cria/edita profissional + vínculos de módulos +
  especialidades em uma única operação (`SECURITY INVOKER`, validada por RLS). Qualquer erro
  de vínculo reverte toda a operação, inclusive a criação do profissional. Aceita
  `_request_id` para idempotência: reenviar uma criação cujo resultado ficou incerto não
  duplica o cadastro.
- A chave `service_role` não está no navegador, no repositório nem nesta documentação.

## Aplicação

- `src/lib/auth.tsx`: provedor de sessão (e-mail/senha, cadastro com confirmação de e-mail,
  login, sair, recuperação e definição de nova senha).
- `src/lib/data/store.tsx`: camada de dados assíncrona sobre o Supabase. Espera a resolução da
  sessão, limpa estado ao sair/trocar de conta, faz operações específicas (sem regravar o
  conjunto inteiro), expõe estados de carregamento/erro e **não** usa dados locais como
  fallback.
- Isolamento por identidade e geração: cada leitura/mutação é marcada com a identidade da
  sessão e uma geração. Respostas atrasadas de uma conta anterior (ou de consultas
  sobrepostas) são descartadas e não alteram dados, seleção, `ready`/`loading`/`error` da
  sessão atual.
- Resultados honestos de gravação (`MutationResult`): distingue rejeitado pelo servidor,
  resultado incerto (falha de rede sem confirmação), salvo, e salvo sem conseguir recarregar
  a tela. Nenhum caminho afirma sucesso nem ausência de gravação sem evidência.
- Rotas públicas: `/auth`, `/auth/recuperar`, `/auth/nova-senha`. Rotas de negócio sob
  `_authenticated`. Sair chama `resetSession()`, cancela e limpa o estado antes de navegar.
- Ações de demonstração local e a promessa de "fica salvo neste navegador" foram removidas do
  fluxo autenticado; permanece o aviso "Ambiente de testes — use apenas dados fictícios".
- Perfis de acesso continua informativo: equipe, convites e permissões por módulo entram na 2B.

## Dados locais anteriores

A chave `gestao-clinicas.prototipo.v1` do protótipo da etapa 1 **não** foi lida, alterada,
apagada nem importada. Nenhuma migração desses dados foi executada e nenhum importador/exportador
foi construído. Eles permanecem apenas no navegador do usuário.

## Verificações executadas

Typecheck e build sem erros (revalidado em 04/09/2026: `tsgo --noEmit` limpo, `vite build`
concluído com exit 0, prévia respondendo HTTP 200 em `/auth`). Testes direcionados contra o
projeto de testes, com contas fictícias:

1. Sem sessão: leitura/escrita das tabelas de negócio retorna 401; `/agenda` redireciona para `/auth`.
2. Duas identidades/duas clínicas: A vê somente a própria clínica; leitura da clínica B retorna
   zero linhas; inserir módulo em B falha por RLS; inserir a si mesmo em `clinic_members` é negado.
3. Vínculos entre clínicas falham por chave estrangeira/escopo; especialidade fora dos módulos
   autorizados do profissional é bloqueada por trigger; mudar `clinic_id` do profissional é bloqueado.
4. Criação de clínica + primeiro módulo é atômica (RPC); duplo clique no formulário não duplica
   registros (botão bloqueado durante o envio).
5. Profissional em dois módulos aparece como cadastro único; editar/inativar/reativar e recarregar
   funcionam; exclusão de módulo com vínculo é impedida.
6. Sair/entrar e trocar de conta não mantêm dados da conta anterior; erros de rede aparecem como
   erro, sem sucesso falso nem recriação local.
7. `/auth/nova-senha` sem token válido é rejeitada com pedido de novo link; a recuperação responde
   de forma neutra para e-mail inexistente.
8. Imutabilidade: mover módulo/especialidade/profissional para outra clínica (mesmo sendo
   proprietário das duas) é bloqueado; especialidade não muda de `module_id` por edição direta;
   remover vínculo de módulo deixando especialidade órfã é bloqueado.
9. `save_professional` com vínculo inválido (módulo de outra clínica) é rejeitada sem criar
   nada; edição válida persiste completa; reenvio com o mesmo `request_id` não duplica.
10. Resposta atrasada de uma conta A chegando após o login de B é descartada e não repovoa a
    tela; falha de rede ao salvar é reportada como resultado incerto, com orientação para
    conferir a lista antes de repetir.

## Pendências e dependências

- Entrega real dos e-mails de confirmação/recuperação depende da configuração de SMTP e das URLs
  de retorno autorizadas no painel do Supabase; não foi possível verificar a entrega ponta a
  ponta aqui e nenhum e-mail foi enviado a terceiros.
- O linter do Supabase mantém 2 avisos referentes às funções `SECURITY DEFINER`
  (`is_clinic_owner`, `create_clinic_with_first_module`). São intencionais: ambas validam
  `auth.uid()` internamente, fixam `search_path` e têm execução restrita a `authenticated`.
- O linter aponta a proteção contra senhas vazadas (leaked password protection) desativada no
  projeto Supabase; a ativação é uma configuração do painel de autenticação, a cargo do titular.
- Equipe, convites e permissões por módulo/ação permanecem adiados para a etapa 2B.

## Adiado para 2B em diante

Convites e gestão de equipe, papéis além de proprietário, permissões por módulo/ação,
administrador da plataforma, pacientes, agenda operante, prontuários, arquivos clínicos,
financeiro e indicadores reais.
