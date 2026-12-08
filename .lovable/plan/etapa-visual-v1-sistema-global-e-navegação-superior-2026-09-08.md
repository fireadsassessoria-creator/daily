# Etapa visual V1 — sistema global e navegação superior

## Objetivo
Modernizar somente a identidade visual compartilhada e o cabeçalho existente, mantendo o menu no topo e preservando todas as rotas, comportamentos, permissões, dados e integrações.

## Implementação
1. **Sistema visual global**
   - Carregar Manrope no cabeçalho do documento, com fallback seguro.
   - Atualizar os tokens semânticos para fundo quente claro, superfícies brancas, texto grafite, vermelho de ação, verde-petróleo de sucesso, âmbar de pendência e cinzas neutros.
   - Ajustar raios, bordas, foco e sombras compartilhadas sem alterar as cores funcionais de módulos e profissionais.

2. **Barra superior premium**
   - Substituir a marca provisória por uma área neutra, vazia e acessível, reservada para a futura identidade.
   - Manter Agenda, Pacientes, Financeiro, Profissionais e Indicadores no topo, com ícones Lucide e a mesma filtragem por função.
   - Usar barra grafite, contraste claro, item ativo com sinal vermelho discreto e estados de foco/hover acessíveis.
   - Preservar administração da plataforma, configurações, e-mail e sair com seus comportamentos atuais.
   - Manter clínica e módulo em uma faixa contextual clara e compacta.
   - Em celular, trocar a rolagem horizontal por um menu recolhível acessível, sem esconder os seletores.

3. **Componentes compartilhados**
   - Refinar PageHeader, botões, inputs, selects, cards, badges e diálogos apenas em seus estilos globais/variantes existentes.
   - Não reestruturar páginas ou fluxos individuais.

## Validação
- Executar o build uma vez após as alterações.
- Abrir Agenda, Pacientes, Financeiro, Profissionais, Indicadores e Configurações.
- Conferir cabeçalho e seletores em desktop e celular, incluindo um cenário de menu reduzido por função quando disponível.
- Verificar navegação por teclado, foco, contraste e ausência de rolagem horizontal no menu móvel.
- Corrigir somente regressões visuais introduzidas nesta etapa.

## Fora do escopo
Nenhuma alteração de banco, migração, SQL, Supabase, autenticação, regra de negócio, permissão, papel, dados ou integração; nenhum redesenho interno das áreas e nenhuma nova biblioteca pesada.
