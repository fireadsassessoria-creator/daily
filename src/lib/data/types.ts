/**
 * Modelo conceitual (etapa 2A).
 * Toda entidade pertence a uma clínica; módulos são departamentos criados
 * pela proprietária e especialidades pertencem ao módulo.
 * Os dados são persistidos no Supabase de testes (ver docs/etapa-2a.md).
 */

export type Id = string;

export interface Clinic {
  id: Id;
  name: string;
  createdAt: string;
  /** situação operacional definida pela plataforma: teste, ativa, suspensa, cancelada */
  lifecycleStatus: string;
}


export interface ClinicModule {
  id: Id;
  clinicId: Id;
  name: string;
  color: string; // token de cor (ver PALETTE)
  active: boolean;
  createdAt: string;
}

export interface Specialty {
  id: Id;
  clinicId: Id;
  moduleId: Id;
  name: string;
}

export interface CouncilInfo {
  type: string; // livre: CRO, CRM, CREFITO, ...
  uf: string;
  number: string;
}

export interface Professional {
  id: Id;
  clinicId: Id;
  name: string;
  moduleIds: Id[];
  specialtyIds: Id[];
  color: string;
  active: boolean;
  council?: CouncilInfo | undefined;
  createdAt: string;
}

/** Vínculo de equipe: identidade de login ligada a uma clínica com uma função. */
export interface Membership {
  id: Id;
  clinicId: Id;
  role: string;
  professionalId: Id | null;
  active: boolean;
  /** módulos explicitamente autorizados (vazio para proprietário: vale a clínica inteira) */
  moduleIds: Id[];
  /** permissões explicitamente concedidas (proprietário tem todas) */
  permissions: string[];
}

export interface AppData {
  clinics: Clinic[];
  modules: ClinicModule[];
  specialties: Specialty[];
  professionals: Professional[];
  memberships: Membership[];
}

export const emptyData = (): AppData => ({
  clinics: [],
  modules: [],
  specialties: [],
  professionals: [],
  memberships: [],
});


/** Paleta com propósito: cor do módulo e cor de agenda do profissional. */
export const PALETTE: { value: string; label: string; css: string }[] = [
  { value: "teal", label: "Verde-petróleo", css: "oklch(0.46 0.076 191)" },
  { value: "green", label: "Verde", css: "oklch(0.58 0.11 155)" },
  { value: "blue", label: "Azul", css: "oklch(0.55 0.11 245)" },
  { value: "violet", label: "Violeta", css: "oklch(0.55 0.12 300)" },
  { value: "amber", label: "Âmbar", css: "oklch(0.68 0.12 70)" },
  { value: "rose", label: "Rosa", css: "oklch(0.6 0.14 15)" },
  { value: "slate", label: "Grafite", css: "oklch(0.45 0.02 250)" },
];

export const DEFAULT_COLOR = "teal";
export const DEFAULT_COLOR_CSS = "oklch(0.46 0.076 191)";

export const colorCss = (value: string) =>
  PALETTE.find((c) => c.value === value)?.css ?? DEFAULT_COLOR_CSS;
