# Etapa 4A — prontuário e evolução clínica

Escopo fechado: linha do tempo clínica e registro de evolução textual dentro da
ficha do paciente e a partir de um agendamento. Nada de anexos, documentos,
exames, anamnese, odontograma, prescrições, assinatura digital ou IA (4B).

## Modelo de dados

- `clinical_notes` — clínica, módulo, paciente, agendamento opcional, tipo
  (`evolucao` ou `adendo`), evolução-mãe do adendo, título opcional (≤120),
  conteúdo obrigatório (≤20000, texto simples), data clínica, autor autenticado,
  data/hora real da gravação e `request_id` para idempotência.
  - Chaves compostas garantem que paciente e agendamento pertencem à mesma
    clínica, módulo e pessoa.
  - Restrição de forma: evolução nunca tem pai; adendo sempre tem, e o pai só
    pode ser uma evolução (adendo de adendo é impossível).
  - Gatilho `clinical_notes_immutable`: UPDATE e DELETE são recusados sempre,
    inclusive para proprietário e administrador. Correção é adendo.
  - RLS ligada e sem policies: nenhuma leitura ou escrita direta pelo aplicativo.
- `clinical_note_templates` — modelos por módulo: nome obrigatório (≤80),
  texto-base opcional, ativo/inativo. Alterar modelo não altera evolução gravada.

Operações apenas por RPC `SECURITY DEFINER`: `save_clinical_note`,
`add_clinical_note_addendum`, `list_clinical_notes` (20 por página),
`list_note_templates`, `save_note_template`. O auxiliar
`can_see_clinical_patient` não é executável pelo cliente.

## Acessos

Permissões novas: `prontuario.ver`, `prontuario.evoluir`,
`prontuario.modelos_gerenciar`.

- Proprietário e administrador ativos: as três, na própria clínica e nos módulos
  autorizados. Concessão idempetente aplicada aos membros já existentes.
- Profissional: ver e evoluir nos módulos concedidos, restrito aos pacientes com
  atendimento seu.
- Recepção e financeiro: nenhuma permissão de prontuário; nenhum dado clínico.
- Autor é sempre a conta autenticada; nenhum conteúdo clínico entra em auditoria,
  mensagens de erro ou histórico de acessos.

## Testes executados

Bateria única em transação desfeita, com papel `authenticated` (sem
service_role), dados fictícios:

1. Gravação pelo proprietário e reenvio do mesmo pedido → um único registro.
2. UPDATE e DELETE diretos recusados (42501).
3. Adendo criado; adendo sobre adendo recusado; texto original preservado.
4. Vínculo com agendamento de outro paciente recusado; identificador inventado recusado.
5. Modelo criado e listado pelo proprietário.
6. Profissional com atendimento: leu e evoluiu; paciente sem atendimento seu recusado;
   gestão de modelos recusada.
7. Profissional de outro atendimento: leitura e gravação recusadas.
8. Recepção, financeiro, membro inativo e conta de outra clínica: recusados.
9. Consulta direta às tabelas recusada; auxiliar não executável pelo cliente.
10. Financeiro da 3B continua funcionando (cobrança criada) e pacientes seguem visíveis.

Verificação de tipos e compilação limpas. Não executado: conferência visual na
prévia com a sessão real (depende do usuário) e publicação.

## Pendências para 4B

Anexos e documentos, exames, anamnese estruturada, odontograma, prescrições,
assinatura digital, exportação do prontuário e impressão.
