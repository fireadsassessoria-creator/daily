import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { ALL_PERMISSIONS, isClinicRole, type ClinicRole, type Permission } from "./roles";
import {
  emptyData,
  type AppData,
  type Clinic,
  type ClinicModule,
  type CouncilInfo,
  type Id,
  type Professional,
  type Specialty,
  type Membership,
} from "./types";

/**
 * Resultado honesto de uma gravação:
 * - "rejeitado": o servidor recusou; nada foi gravado.
 * - "incerto": a resposta se perdeu (rede/tempo); pode ou não ter gravado.
 * - "salvo": gravado e tela atualizada.
 * - "salvo-sem-atualizar": gravado, mas a releitura falhou.
 */
export type MutationOutcome = "salvo" | "rejeitado" | "incerto" | "salvo-sem-atualizar" | "ignorado";

export interface MutationResult {
  ok: boolean;
  outcome: MutationOutcome;
  reason?: string;
}

interface StoreValue {
  ready: boolean;
  loading: boolean;
  error: string | null;
  refresh(): Promise<boolean>;
  /** limpa dados e invalida respostas pendentes (usado ao sair) */
  resetSession(): void;
  data: AppData;
  clinic: Clinic | null;
  /** função da conta atual na clínica selecionada (null se não houver vínculo ativo) */
  role: ClinicRole | null;
  /** vínculo ativo da conta na clínica selecionada */
  membership: Membership | null;
  isOwner: boolean;
  /** permissões efetivas na clínica selecionada (proprietário tem todas) */
  permissions: string[];
  /** módulos explicitamente autorizados (vazio para proprietário: clínica inteira) */
  allowedModuleIds: Id[];
  /** ação da clínica inteira */
  can(p: Permission): boolean;
  /** ação dentro de um módulo específico */
  canInModule(p: Permission, moduleId: string | null | undefined): boolean;
  /** true quando a conta pode gerenciar equipe e convites desta clínica */
  canManage: boolean;


  module: ClinicModule | null;
  clinics: Clinic[];
  modules: ClinicModule[];
  activeModules: ClinicModule[];
  specialties: Specialty[];
  professionals: Professional[];
  selectClinic(id: Id | null): void;
  selectModule(id: Id | null): void;
  createClinicWithModule(input: { clinicName: string; moduleName: string; color: string }): Promise<MutationResult>;
  renameClinic(id: Id, name: string): Promise<MutationResult>;
  createModule(input: { name: string; color: string }): Promise<MutationResult>;
  updateModule(id: Id, input: { name: string; color: string }): Promise<MutationResult>;
  setModuleActive(id: Id, active: boolean): Promise<MutationResult>;
  deleteModule(id: Id): Promise<MutationResult>;
  createSpecialty(moduleId: Id, name: string): Promise<MutationResult>;
  renameSpecialty(id: Id, name: string): Promise<MutationResult>;
  deleteSpecialty(id: Id): Promise<MutationResult>;
  saveProfessional(input: {
    id?: Id | undefined;
    name: string;
    moduleIds: Id[];
    specialtyIds: Id[];
    color: string;
    council?: CouncilInfo | undefined;
    /** identificador da tentativa: reenviar não duplica o cadastro */
    requestId?: string | undefined;
  }): Promise<MutationResult>;
  setProfessionalActive(id: Id, active: boolean): Promise<MutationResult>;
}

const StoreContext = createContext<StoreValue | null>(null);

const FK_MSG = "Existem registros vinculados a este item. Inative-o em vez de excluir.";

function isNetworkFailure(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes("failed to fetch") ||
    m.includes("networkerror") ||
    m.includes("network request failed") ||
    m.includes("load failed") ||
    m.includes("aborted") ||
    m.includes("timeout") ||
    m.includes("fetch failed")
  );
}

function describeError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("violates foreign key") || m.includes("23503")) return FK_MSG;
  if (m.includes("especialidade fora dos módulos")) return "Especialidade fora dos módulos do profissional.";
  if (m.includes("remova as especialidades deste módulo"))
    return "Remova as especialidades deste módulo antes de desvincular o profissional.";
  if (m.includes("outra clínica") || m.includes("acesso negado para esta clínica"))
    return "Operação não permitida entre clínicas diferentes.";
  if (m.includes("row-level security") || m.includes("permission denied"))
    return "Acesso negado pelo servidor para esta clínica.";
  if (m.includes("duplicate key")) return "Este registro já existe.";
  if (isNetworkFailure(m)) return "Falha de conexão com o servidor.";
  return message;
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // Cada identidade recebe um estado novo antes de seus filhos renderizarem.
  // O estado de uma conta anterior nunca é reutilizado pela conta seguinte.
  return <SessionStoreProvider key={user?.id ?? "anonymous"}>{children}</SessionStoreProvider>;
}

function SessionStoreProvider({ children }: { children: ReactNode }) {
  const { user, resolved } = useAuth();
  const userId = user?.id ?? null;

  const [data, setData] = useState<AppData>(() => emptyData());
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clinicId, setClinicId] = useState<Id | null>(null);
  const [moduleId, setModuleId] = useState<Id | null>(null);

  /** identidade e geração vigentes: respostas antigas são descartadas */
  const identity = useRef<string | null>(null);
  const generation = useRef(0);
  /** sequência de leitura: consultas sobrepostas não retrocedem */
  const loadSeq = useRef(0);

  const invalidate = useCallback((nextIdentity: string | null) => {
    identity.current = nextIdentity;
    generation.current += 1;
    loadSeq.current += 1;
  }, []);

  useEffect(
    () => () => {
      // Invalida também mutações que terminarem depois da desmontagem.
      invalidate(null);
    },
    [invalidate],
  );

  const load = useCallback(async (): Promise<boolean> => {
    const uid = identity.current;
    const gen = generation.current;
    const seq = ++loadSeq.current;
    const stale = () => identity.current !== uid || generation.current !== gen || loadSeq.current !== seq;

    if (!uid) {
      setData(emptyData());
      setError(null);
      setReady(resolved);
      return true;
    }

    setLoading(true);
    setError(null);
    try {
      const [clinicsRes, modulesRes, specsRes, prosRes, proModsRes, proSpecsRes, membersRes, grantModsRes, grantPermsRes] =
        await Promise.all([
          supabase.from("clinics").select("id, name, created_at, lifecycle_status").order("created_at"),
          supabase.from("clinic_modules").select("id, clinic_id, name, color, active, created_at").order("created_at"),
          supabase.from("specialties").select("id, clinic_id, module_id, name").order("name"),
          supabase
            .from("professionals")
            .select("id, clinic_id, name, color, active, council_type, council_uf, council_number, created_at")
            .order("created_at"),
          supabase.from("professional_modules").select("professional_id, module_id"),
          supabase.from("professional_specialties").select("professional_id, specialty_id"),
          supabase
            .from("clinic_members")
            .select("id, clinic_id, role, professional_id, active")
            .eq("user_id", uid),
          supabase.from("clinic_member_modules").select("member_id, module_id"),
          supabase.from("clinic_member_permissions").select("member_id, permission"),
        ]);

      // Resposta de outra conta/geração nunca repovoa a tela.
      if (stale()) return false;

      const firstError =
        clinicsRes.error ??
        modulesRes.error ??
        specsRes.error ??
        prosRes.error ??
        proModsRes.error ??
        proSpecsRes.error ??
        membersRes.error ??
        grantModsRes.error ??
        grantPermsRes.error;
      if (firstError) throw new Error(firstError.message);

      const next: AppData = {
        clinics: (clinicsRes.data ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          createdAt: c.created_at,
          lifecycleStatus: c.lifecycle_status,
        })),
        memberships: (membersRes.data ?? []).map((m) => ({
          id: m.id,
          clinicId: m.clinic_id,
          role: m.role,
          professionalId: m.professional_id,
          active: m.active,
          moduleIds: (grantModsRes.data ?? []).filter((g) => g.member_id === m.id).map((g) => g.module_id),
          permissions: (grantPermsRes.data ?? []).filter((g) => g.member_id === m.id).map((g) => g.permission),
        })),
        modules: (modulesRes.data ?? []).map((m) => ({
          id: m.id,
          clinicId: m.clinic_id,
          name: m.name,
          color: m.color,
          active: m.active,
          createdAt: m.created_at,
        })),

        specialties: (specsRes.data ?? []).map((s) => ({
          id: s.id,
          clinicId: s.clinic_id,
          moduleId: s.module_id,
          name: s.name,
        })),
        professionals: (prosRes.data ?? []).map((p) => ({
          id: p.id,
          clinicId: p.clinic_id,
          name: p.name,
          color: p.color,
          active: p.active,
          createdAt: p.created_at,
          moduleIds: (proModsRes.data ?? []).filter((l) => l.professional_id === p.id).map((l) => l.module_id),
          specialtyIds: (proSpecsRes.data ?? []).filter((l) => l.professional_id === p.id).map((l) => l.specialty_id),
          council: p.council_type
            ? {
                type: p.council_type,
                uf: p.council_uf ?? "",
                number: p.council_number ?? "",
              }
            : undefined,
        })),
      };

      setData(next);
      setClinicId((prev) => (prev && next.clinics.some((c) => c.id === prev) ? prev : (next.clinics[0]?.id ?? null)));
      return true;
    } catch (e) {
      if (stale()) return false;
      // Sem fallback local: erro de conexão nunca vira sucesso.
      setError(describeError(messageOf(e)));
      return false;
    } finally {
      if (!stale()) {
        setLoading(false);
        setReady(true);
      }
    }
  }, [resolved]);

  // Trocar de conta (ou sair) limpa os dados e invalida respostas pendentes.
  useEffect(() => {
    if (identity.current !== userId) {
      invalidate(userId);
      setData(emptyData());
      setClinicId(null);
      setModuleId(null);
      setReady(false);
      setLoading(false);
      setError(null);
    }
    if (!resolved) return;
    void load();
  }, [userId, resolved, load, invalidate]);

  /**
   * Revalidação: o servidor é a fonte da verdade. Ao retomar o foco e a cada
   * 3 minutos com a aba visível, relemos os acessos. Se a releitura falhar,
   * `error` bloqueia a tela — nada antigo continua sendo exibido como válido.
   */
  const lastCheck = useRef(0);
  useEffect(() => {
    if (!userId || !resolved) return;
    const revalidar = () => {
      if (document.visibilityState !== "visible") return;
      const agora = Date.now();
      if (agora - lastCheck.current < 30_000) return;
      lastCheck.current = agora;
      void load();
    };
    const timer = window.setInterval(revalidar, 180_000);
    window.addEventListener("focus", revalidar);
    document.addEventListener("visibilitychange", revalidar);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", revalidar);
      document.removeEventListener("visibilitychange", revalidar);
    };
  }, [userId, resolved, load]);

  const clinic = useMemo(() => data.clinics.find((c) => c.id === clinicId) ?? null, [data.clinics, clinicId]);
  const membership = useMemo(
    () => (clinic ? (data.memberships.find((m) => m.clinicId === clinic.id && m.active) ?? null) : null),
    [data.memberships, clinic],
  );
  const role = useMemo<ClinicRole | null>(
    () => (isClinicRole(membership?.role) ? membership.role : null),
    [membership],
  );
  const isOwner = role === "owner";
  const permissions = useMemo<string[]>(
    () => (isOwner ? ALL_PERMISSIONS : (membership?.permissions ?? [])),
    [isOwner, membership],
  );
  const allowedModuleIds = useMemo<string[]>(() => membership?.moduleIds ?? [], [membership]);
  const can = useCallback((p: Permission) => isOwner || permissions.includes(p), [isOwner, permissions]);
  const canInModule = useCallback(
    (p: Permission, mId: string | null | undefined) =>
      isOwner || (!!mId && allowedModuleIds.includes(mId) && permissions.includes(p)),
    [isOwner, allowedModuleIds, permissions],
  );
  const canManage = can("equipe.gerenciar");


  const modules = useMemo(
    () => (clinic ? data.modules.filter((m) => m.clinicId === clinic.id) : []),
    [data.modules, clinic],
  );
  const activeModules = useMemo(() => modules.filter((m) => m.active), [modules]);
  const currentModule = useMemo(() => modules.find((m) => m.id === moduleId) ?? null, [modules, moduleId]);
  const specialties = useMemo(() => {
    if (!clinic) return [];
    const all = data.specialties.filter((s) => s.clinicId === clinic.id);
    return currentModule ? all.filter((s) => s.moduleId === currentModule.id) : all;
  }, [data.specialties, clinic, currentModule]);
  const professionals = useMemo(() => {
    if (!clinic) return [];
    const all = data.professionals.filter((p) => p.clinicId === clinic.id);
    return currentModule ? all.filter((p) => p.moduleIds.includes(currentModule.id)) : all;
  }, [data.professionals, clinic, currentModule]);

  /**
   * Executa uma gravação e classifica o resultado com honestidade.
   * `fn` devolve a mensagem de erro do servidor (rejeição) ou null.
   */
  const run = useCallback(
    async (fn: () => Promise<string | null>, after?: () => void): Promise<MutationResult> => {
      const uid = identity.current;
      const gen = generation.current;
      const stale = () => identity.current !== uid || generation.current !== gen;
      const ignored = (): MutationResult => ({
        ok: false,
        outcome: "ignorado",
        reason: "A sessão mudou durante a operação.",
      });
      if (!uid) return ignored();
      try {
        const failure = await fn();
        if (stale()) return ignored();
        if (failure) {
          // Erro devolvido pelo PostgREST: pedido chegou e foi recusado…
          if (isNetworkFailure(failure)) {
            return {
              ok: false,
              outcome: "incerto",
              reason:
                "Falha de conexão: não foi possível confirmar se a alteração foi gravada. Atualize e tente de novo.",
            };
          }
          return { ok: false, outcome: "rejeitado", reason: describeError(failure) };
        }
        after?.();
        const refreshed = await load();
        if (stale()) return ignored();
        if (!refreshed) {
          return {
            ok: true,
            outcome: "salvo-sem-atualizar",
            reason: "Alteração gravada, mas não foi possível recarregar a tela. Atualize a página.",
          };
        }
        return { ok: true, outcome: "salvo" };
      } catch (e) {
        if (stale()) return ignored();
        const msg = messageOf(e);
        if (isNetworkFailure(msg)) {
          void load();
          return {
            ok: false,
            outcome: "incerto",
            reason:
              "Falha de conexão: não foi possível confirmar se a alteração foi gravada. Confira a lista antes de repetir.",
          };
        }
        return { ok: false, outcome: "rejeitado", reason: describeError(msg) };
      }
    },
    [load],
  );

  const value: StoreValue = {
    ready,
    loading,
    error,
    refresh: load,
    resetSession() {
      invalidate(null);
      setData(emptyData());
      setClinicId(null);
      setModuleId(null);
      setReady(false);
      setLoading(false);
      setError(null);
    },
    data,
    clinic,
    role,
    membership,
    isOwner,
    permissions,
    allowedModuleIds,
    can,
    canInModule,
    canManage,
    module: currentModule,
    clinics: data.clinics,
    modules,
    activeModules,
    specialties,
    professionals,
    selectClinic(id) {
      setClinicId(id);
      setModuleId(null);
    },
    selectModule(id) {
      setModuleId(id);
    },
    async createClinicWithModule({ clinicName, moduleName, color }) {
      // Operação atômica no banco: clínica + vínculo de proprietário + módulo.
      let newId: string | null = null;
      const result = await run(
        async () => {
          const { data: created, error: err } = await supabase.rpc("create_clinic_with_first_module", {
            _clinic_name: clinicName.trim(),
            _module_name: moduleName.trim(),
            _module_color: color,
          });
          if (err) return err.message;
          newId = typeof created === "string" ? created : null;
          return null;
        },
        () => {
          if (newId) {
            setClinicId(newId);
            setModuleId(null);
          }
        },
      );
      return result;
    },
    renameClinic(id, name) {
      return run(async () => {
        const { error: err } = await supabase.from("clinics").update({ name: name.trim() }).eq("id", id);
        return err?.message ?? null;
      });
    },
    createModule({ name, color }) {
      return run(async () => {
        if (!clinic) return "Nenhuma clínica selecionada.";
        const { error: err } = await supabase
          .from("clinic_modules")
          .insert({ clinic_id: clinic.id, name: name.trim(), color });
        return err?.message ?? null;
      });
    },
    updateModule(id, input) {
      return run(async () => {
        const { error: err } = await supabase
          .from("clinic_modules")
          .update({ name: input.name.trim(), color: input.color })
          .eq("id", id);
        return err?.message ?? null;
      });
    },
    setModuleActive(id, active) {
      return run(
        async () => {
          const { error: err } = await supabase.from("clinic_modules").update({ active }).eq("id", id);
          return err?.message ?? null;
        },
        () => {
          if (!active && moduleId === id) setModuleId(null);
        },
      );
    },
    deleteModule(id) {
      return run(
        async () => {
          const { error: err } = await supabase.from("clinic_modules").delete().eq("id", id);
          return err?.message ?? null;
        },
        () => {
          if (moduleId === id) setModuleId(null);
        },
      );
    },
    createSpecialty(moduleIdArg, name) {
      return run(async () => {
        if (!clinic) return "Nenhuma clínica selecionada.";
        const { error: err } = await supabase
          .from("specialties")
          .insert({ clinic_id: clinic.id, module_id: moduleIdArg, name: name.trim() });
        return err?.message ?? null;
      });
    },
    renameSpecialty(id, name) {
      return run(async () => {
        const { error: err } = await supabase.from("specialties").update({ name: name.trim() }).eq("id", id);
        return err?.message ?? null;
      });
    },
    deleteSpecialty(id) {
      return run(async () => {
        const { error: err } = await supabase.from("specialties").delete().eq("id", id);
        return err?.message ?? null;
      });
    },
    saveProfessional(input) {
      // Operação única no banco: profissional + módulos + especialidades.
      // Qualquer erro de vínculo desfaz também a criação do profissional.
      return run(async () => {
        if (!clinic) return "Nenhuma clínica selecionada.";
        const council = input.council;
        const args: {
          _clinic_id: string;
          _name: string;
          _color: string;
          _module_ids: string[];
          _specialty_ids: string[];
          _professional_id?: string;
          _council_type?: string;
          _council_uf?: string;
          _council_number?: string;
          _request_id?: string;
        } = {
          _clinic_id: clinic.id,
          _name: input.name.trim(),
          _color: input.color,
          _module_ids: input.moduleIds,
          _specialty_ids: input.specialtyIds,
        };
        if (input.id) args._professional_id = input.id;
        if (council) {
          args._council_type = council.type;
          args._council_uf = council.uf;
          args._council_number = council.number;
        }
        if (input.requestId) args._request_id = input.requestId;
        const { error: err } = await supabase.rpc("save_professional", args);
        return err?.message ?? null;
      });
    },
    setProfessionalActive(id, active) {
      return run(async () => {
        const { error: err } = await supabase.from("professionals").update({ active }).eq("id", id);
        return err?.message ?? null;
      });
    },
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function usePrototypeStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("usePrototypeStore precisa estar dentro de AppStoreProvider");
  return ctx;
}
