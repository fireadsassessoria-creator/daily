# Gestão de Clínicas — Etapa 1 (protótipo)

Nome temporário e parametrizável ("Gestão de Clínicas"): aparece apenas no cabeçalho
(`src/components/app/AppShell.tsx`) e nos títulos das rotas. Nenhuma marca de cliente é usada.

## Modelo conceitual

```text
Clinic (clínica) 1─* ClinicModule (módulo/departamento)
ClinicModule 1─* Specialty (nome livre, pertence ao módulo)
Clinic 1─* Professional  ── *─* ClinicModule (um profissional atua em vários módulos)
Professional *─* Specialty (apenas especialidades dos módulos vinculados)
Futuro: Patient, Appointment, Record, FinanceEntry -> sempre (clinicId, moduleId)
```

- Pacientes/prontuários/agenda/financeiro pertencerão a clínica **e** módulo; nunca unidos entre módulos.
- Profissional é cadastro, não usuário com login. Mesmo profissional em dois módulos = mesma identidade (um único registro com `moduleIds[]`).

## Decisões

- Persistência local, versionada, em chave única `gestao-clinicas.prototipo.v1`.
- Acesso a dados isolado em `src/lib/data/repository.ts` (interface `PrototypeRepository`) e consumido
  somente via `usePrototypeStore()` (`src/lib/data/store.tsx`). Na etapa 2 basta trocar a implementação.
- Filtragem centralizada de contexto no store: `clinic`, `module`, `professionals`, `specialties`
  já vêm filtrados. Trocar clínica limpa a seleção de módulo.
- IDs estáveis com prefixo (`cli_`, `mod_`, `esp_`, `pro_`).
- Cor com propósito: identidade do módulo e coluna do profissional na agenda (paleta em `types.ts`).
- Inativar nunca apaga histórico; exclusão definitiva é bloqueada quando há vínculos.
- Sem Cloud, banco, autenticação, integrações, envios ou cobrança.

## Entregue nesta etapa

- Estrutura visual pt-BR: cabeçalho com título, seletor de clínica e de módulo, navegação horizontal
  (Agenda, Pacientes, Financeiro, Profissionais, Indicadores) e configurações no cabeçalho.
- Aviso persistente "Protótipo — use apenas dados fictícios".
- Onboarding: primeira clínica + primeiro módulo; botão secundário "Explorar demonstração"
  (somente Clínica Exemplo, Consultório Exemplo, módulos e poucos profissionais fictícios; sem pacientes).
- Configurações: nome da clínica; criar/editar/inativar/excluir módulos com cor; especialidades livres por módulo.
- Profissionais: cadastro funcional completo, cartões/tabela alternáveis, busca, filtro de ativos,
  editar e inativar/reativar, conselho opcional (tipo livre, UF, número).
- Perfis de acesso: documentação visual dos cinco perfis, sem salvar e sem login falso.
- Agenda: mini calendário, filtro de profissionais, colunas por profissional, Hoje e navegação de datas;
  criação de agendamento indisponível com aviso claro.
- Pacientes, Financeiro e Indicadores: estados vazios honestos, sem números inventados.
- Dados do protótipo: chave, versão, contagens e "Limpar demonstração" com confirmação.

## Pendências para a etapa 2

- Persistência segura e multiusuário; login, contas, convites e permissões reais por perfil.
- Acesso separado do administrador da plataforma (sem prontuários por padrão).
- Agenda central operante: cadastrar paciente e agendar no mesmo painel, chegada, pagamento, retorno.
- Cadastro de pacientes, prontuário e financeiro completos; indicadores calculados de dados reais.
- Horários de atendimento, bloqueios e regras de disponibilidade por profissional/módulo.
