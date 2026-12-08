# Diagnóstico dos três commits marcados como "Build malsucedido"

## O que foi verificado (somente leitura)

No código atual (HEAD `3225b70`), dentro do ambiente do projeto:

- Compilação de produção (`vite build`): concluída com sucesso.
- Compilação da prévia (`vite build --mode development`): concluída com sucesso.
- Verificação de tipos (`tsgo --noEmit`): zero erros.
- Registro de erros de compilação do ambiente: vazio, sem nenhuma entrada de erro.
- Prévias dos três commits responderam normalmente:
  - `id-preview-89674dfb...` → 200
  - `id-preview-1ef4616e...` → 200
  - `id-preview-3225b70b...` → 200

Ou seja: o código dos três commits compila e a prévia deles serviu páginas com sucesso. Não existe, no código, um arquivo/linha que quebre a compilação.

## Observações relevantes encontradas

1. Commit `1ef4616` adicionou `supabase/functions/create-and-send-clinic-invite/index.ts`, um arquivo Deno (`jsr:`/`npm:` imports) que **não está registrado** em `supabase/config.toml` (o arquivo contém apenas `project_id`). Este projeto usa o modelo moderno, em que funções de borda do Supabase não fazem parte do fluxo suportado. Uma etapa de sincronização/implantação dessa pasta é a causa candidata mais provável para uma falha de pipeline que não é falha de compilação de código.
2. Formatação (`prettier`) acusa 77 arquivos fora do padrão, incluindo o novo arquivo Deno — mas isso é ruído pré-existente em todo o projeto e não há CI no repositório (`.github/workflows` não existe), então não é a causa.

## Conclusão honesta

Não consigo afirmar a mensagem exata do erro: o registro de compilação acessível aqui está vazio e todas as compilações que consigo executar passam. Declarar um arquivo/linha culpado seria inventar causa.

## Menor caminho para fechar o diagnóstico

1. Você abre o histórico do projeto, clica no commit marcado "Build malsucedido" e copia o texto do erro exibido. Com esse texto eu aponto arquivo/linha em minutos.
2. Se o texto mencionar função de borda / `supabase/functions` / implantação Supabase, a menor correção é remover do repositório a pasta `supabase/functions/create-and-send-clinic-invite` (o envio do convite volta a ser feito pelo servidor do próprio Daily, como antes do commit `89674df`), sem tocar em telas, banco ou no link manual.
3. Se o texto mencionar compilação de código, eu corrijo o arquivo/linha indicado — nada além disso.

Nenhuma alteração de código, publicação ou teste extra nesta rodada.
