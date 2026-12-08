# Clínica Conecta

Vamos construir por etapas um novo SaaS comercial de gestão para clínicas de qualquer área. Implemente APENAS a etapa 1 descrita abaixo, entregando um protótipo funcional da estrutura e dos cadastros básicos. Nome temporário substituível: "Gestão de Clínicas". Não use nome de cliente como marca.

CONTEXTO PERMANENTE
O produto terá várias clínicas independentes (workspaces do produto), cada uma com módulos/departamentos criados pela proprietária: odontologia, medicina, estética, fisioterapia ou nomes livres. Todos os módulos terão as mesmas funcionalidades; especialidades pertencem ao módulo. Pacientes, prontuários, agendas e lançamentos financeiros pertencem a uma clínica e a um módulo. Não unir pacientes entre módulos. Profissional pode atuar em mais de um módulo da mesma clínica; cadastro de profissional é diferente de usuário com login.
Perfis planejados: proprietário, administrador da clínica, recepção, profissional, financeiro; administrador da plataforma é um acesso separado sem prontuários por padrão.
No produto final a agenda será a central: cadastrar paciente e agendar no mesmo painel, depois confirmar chegada, registrar pagamento e retorno sem trocar de área. Financeiro e prontuário completos virão depois. Não tente construir tudo agora.

ETAPA 1 — ENTREGAS
1. Estrutura visual com navegação consistente em português do Brasil. Barra superior com título, seletor da clínica e seletor do módulo. Navegação horizontal principal: Agenda, Pacientes, Financeiro, Profissionais, Indicadores; configuração acessível no cabeçalho. Não criar uma tela inicial que obrigue a voltar a um menu de cartões para trocar de área. No desktop priorizar espaço de trabalho, no celular adaptar cabeçalho e formulários.
2. Começar sem clínicas, pacientes ou números inventados. Onboarding simples permite criar a primeira clínica fictícia e seu primeiro módulo. Um botão secundário "Explorar demonstração" pode carregar SOMENTE "Clínica Exemplo" e "Consultório Exemplo", módulos e poucos profissionais claramente fictícios, sem pacientes, telefones ou documentos reais. Demos não são carregadas por padrão. Aviso discreto persistente: "Protótipo — use apenas dados fictícios".
3. Configurações da clínica: criar e editar nome da clínica; criar/editar/inativar módulos com nome e cor; criar nomes livres de especialidades dentro do módulo. Não gerar contas, convites, pagamento ou assinatura. Não exigir CNPJ, CPF ou endereço nesta etapa. Não excluir histórico ao inativar. Se houver registros vinculados impedir exclusão definitiva.
4. Cadastro de profissionais funcional: nome, módulos vinculados da clínica, especialidades compatíveis, cor da agenda, situação ativo/inativo; conselho profissional opcional com tipo livre/selecionável, UF e número (não fixar CRO). Lista em cartões compactos ou tabela alternável, busca, filtro de ativos, editar e inativar/reativar. Mudar módulo filtra profissionais; "visão da clínica" agrega apenas os da clínica atual. Alterar clínica limpa seleção de módulo/registro anterior. Um mesmo profissional em dois módulos mantém a mesma identidade, sem duplicação.
5. Página de configuração "Perfis de acesso" somente para documentar visualmente os cinco perfis previstos, mostrando suas atribuições sem botão fictício de salvar. Explicar que os controles reais de login e permissões entrarão na próxima etapa. Não construir um login falso nem afirmar que filtros de interface são segurança. Acesso de administradores da plataforma será implementado mais adiante, separado do da clínica.
6. Agenda com layout base: mini calendário à esquerda, filtro de profissionais e colunas por profissional à direita; data selecionável, Hoje e navegação de datas. Grade de horários e bloqueios só ilustram a estrutura nesta etapa; criação de agendamento permanece indisponível com texto claro "Agendamentos na próxima etapa". Sem profissionais, exibir ação que leva ao cadastro funcional. Sem números ou compromissos fictícios.
7. Pacientes, Financeiro e Indicadores: rotas com estados vazios honestos explicando brevemente o que virá; não criar dezenas de telas nem formulários sem efeito. Antes de existir clínica/módulo, conduzir ao onboarding. Nenhum erro ao navegar ou atualizar a página.

APRESENTAÇÃO
Visual de produto profissional: fundo claro levemente quente, texto grafite, acentos verde-petróleo, divisórias sutis, boa densidade e tipografia legível. A cor dos módulos e profissionais tem propósito. Dar personalidade pela organização e clareza, sem gradientes decorativos, imagens geradas, animações chamativas, ilustrações, gráficos falsos ou logomarca definitiva. Rótulos e acessibilidade por teclado; diálogos com salvar/cancelar, validação e indicação de sucesso. Botões disponíveis devem funcionar.

LIMITES TÉCNICOS E DE CUSTO
Este é só um protótipo, ainda sem infraestrutura definitiva. Não habilitar Lovable Cloud, banco externo, autenticação, integrações, envio de mensagens, cobranças ou publicação. Não importar os prints do cliente. Guardar apenas dados fictícios do protótipo localmente no navegador, com versão e separação por clínica/módulo; oferecer "Limpar demonstração" com confirmação que afete exclusivamente essa chave do protótipo. Estruturar acesso aos dados em uma camada substituível, para conectar a persistência segura na etapa 2 sem refazer telas. IDs estáveis, referências coerentes e filtragem centralizada do contexto.
Registrar no projeto um documento curto com modelo conceitual, decisões, entregas desta etapa e pendências; a marca fica parametrizada.
Utilizar a stack padrão e componentes existentes. Não instalar bibliotecas pesadas se os componentes disponíveis bastarem. Não ampliar escopo.
Verificar build e os fluxos criar clínica > criar módulo > cadastrar profissional > trocar módulo/clínica > editar/inativar. Corrigir erros da etapa antes de terminar. Relatar o que foi entregue, o que ainda é protótipo e quais pendências ficam para a etapa 2.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://med-module-manager.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/9cb85449-0ec1-460d-b57e-4d59bb665f29).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
