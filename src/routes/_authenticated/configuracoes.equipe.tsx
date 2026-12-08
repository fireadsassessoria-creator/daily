import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { usePrototypeStore } from "@/lib/data/store";
import { PageHeader, EmptyState, RequireManage } from "@/components/app/Page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  CLINIC_PERMISSIONS,
  INVITABLE_ROLES,
  MODULE_PERMISSIONS,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
  permissionLabel,
  roleLabel,
  roleMaxPermissions,
  RECEPTION_FINANCE_EXTRA,
  type ClinicRole,
  type Permission,
} from "@/lib/data/roles";
import { isBuilderPreview, shareableUrl } from "@/lib/app-url";
import { colorCss } from "@/lib/data/types";

/** Situação do envio de e-mail, guardada apenas no navegador de quem convidou. */
const DELIVERY_KEY = "daily.convites.entrega.v1";

interface SendInviteInput {
  clinicId: string;
  email: string;
  role: string;
  professionalId?: string | null;
  moduleIds: string[];
  permissions: string[];
  requestId: string;
}

interface SendInviteResult {
  inviteId: string;
  email: string;
  link: string;
  emailStatus: "enviado" | "falhou";
  emailError?: string;
}

async function enviarConvite(input: SendInviteInput): Promise<SendInviteResult> {
  const { data, error } = await supabase.functions.invoke("create-and-send-clinic-invite", {
    body: input,
  });
  if (error) throw new Error(error.message);
  if (!data?.inviteId || !data?.link) {
    throw new Error(data?.error ?? "O convite não pôde ser criado.");
  }
  return data as SendInviteResult;
}
type DeliveryInfo = { status: "enviado" | "falhou"; em: string; erro?: string };

function readDelivery(): Record<string, DeliveryInfo> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(DELIVERY_KEY) ?? "{}") as Record<string, DeliveryInfo>;
  } catch {
    return {};
  }
}

function writeDelivery(v: Record<string, DeliveryInfo>) {
  try {
    window.localStorage.setItem(DELIVERY_KEY, JSON.stringify(v));
  } catch {
    /* armazenamento indisponível: a situação some ao recarregar */
  }
}

export const Route = createFileRoute("/_authenticated/configuracoes/equipe")({
  head: () => ({
    meta: [
      { title: "Equipe e acessos — Daily" },
      {
        name: "description",
        content:
          "Membros da clínica, funções fixas, módulos liberados, permissões por ação, convites por link e histórico de alterações de acesso.",
      },
      { property: "og:title", content: "Equipe e acessos — Daily" },
      {
        property: "og:description",
        content: "Defina função, módulos e permissões de cada pessoa e acompanhe o histórico de acessos.",
      },
    ],
  }),
  component: () => (
    <RequireManage perm="equipe.gerenciar">
      <Equipe />
    </RequireManage>
  ),
});

interface MemberRow {
  id: string;
  user_id: string;
  email: string;
  display_name: string | null;
  role: string;
  professional_id: string | null;
  active: boolean;
  created_at: string;
  is_self: boolean;
  module_ids: string[] | null;
  permissions: string[] | null;
}

interface InviteRow {
  id: string;
  email: string;
  role: string;
  professional_id: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface AuditRow {
  id: string;
  created_at: string;
  actor_email: string | null;
  action: string;
  target_email: string | null;
  before: unknown;
  after: unknown;
}

function inviteSituation(i: InviteRow): { label: string; tone: "pendente" | "encerrado" } {
  if (i.revoked_at) return { label: "Revogado", tone: "encerrado" };
  if (i.accepted_at) return { label: "Aceito", tone: "encerrado" };
  if (new Date(i.expires_at).getTime() <= Date.now()) return { label: "Expirado", tone: "encerrado" };
  return { label: "Pendente", tone: "pendente" };
}

const dataBr = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const dataHoraBr = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

const ACTION_LABEL: Record<string, string> = {
  "convite.criado": "Convite criado",
  "convite.aceito": "Convite aceito",
  "convite.revogado": "Convite revogado",
  "membro.alterado": "Acesso alterado",
  "membro.desativado": "Membro desativado",
  "membro.reativado": "Membro reativado",
  "membro.removido": "Acesso removido",
};

function resumoAcesso(v: unknown): string {
  if (!v || typeof v !== "object") return "—";
  const o = v as { role?: string; active?: boolean; modules?: unknown; permissions?: unknown };
  const mods = Array.isArray(o.modules) ? o.modules.length : 0;
  const perms = Array.isArray(o.permissions) ? (o.permissions as string[]) : [];
  const partes = [
    o.role ? roleLabel(o.role) : null,
    typeof o.active === "boolean" ? (o.active ? "ativo" : "desativado") : null,
    `${mods} módulo(s)`,
    `${perms.length} permissão(ões)`,
  ].filter(Boolean);
  return partes.join(" · ");
}

/** Seletor de módulos e permissões, limitado ao que o gestor realmente possui. */
function AccessEditor({
  role,
  moduleIds,
  permissions,
  onModules,
  onPermissions,
  idPrefix,
}: {
  role: ClinicRole;
  moduleIds: string[];
  permissions: string[];
  onModules: (v: string[]) => void;
  onPermissions: (v: string[]) => void;
  idPrefix: string;
}) {
  const { modules, isOwner, permissions: minhas, allowedModuleIds } = usePrototypeStore();

  const modulosDelegaveis = useMemo(
    () => (isOwner ? modules : modules.filter((m) => allowedModuleIds.includes(m.id))),
    [modules, isOwner, allowedModuleIds],
  );
  const teto = roleMaxPermissions(role);
  const podeDelegar = (p: Permission) => teto.includes(p) && (isOwner || minhas.includes(p));

  const toggle = (arr: string[], v: string, on: boolean, set: (x: string[]) => void) =>
    set(on ? Array.from(new Set([...arr, v])) : arr.filter((x) => x !== v));

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Módulos liberados</legend>
        <p className="text-xs text-muted-foreground">
          Módulos criados depois não são liberados automaticamente.
        </p>
        {modulosDelegaveis.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum módulo que você possa liberar.</p>
        ) : (
          <div className="grid gap-1.5">
            {modulosDelegaveis.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={`${idPrefix}-mod-${m.id}`}
                  checked={moduleIds.includes(m.id)}
                  onCheckedChange={(v) => toggle(moduleIds, m.id, Boolean(v), onModules)}
                />
                <span
                  aria-hidden
                  className="inline-block size-2.5 rounded-full"
                  style={{ backgroundColor: colorCss(m.color) }}
                />
                {m.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Permissões</legend>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Ações da clínica inteira</p>
          {CLINIC_PERMISSIONS.map((p) => (
            <label
              key={p.value}
              className={`flex items-center gap-2 text-sm ${podeDelegar(p.value) ? "" : "opacity-50"}`}
            >
              <Checkbox
                disabled={!podeDelegar(p.value)}
                checked={permissions.includes(p.value)}
                onCheckedChange={(v) => toggle(permissions, p.value, Boolean(v), onPermissions)}
              />
              {p.label}
            </label>
          ))}
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            Ações dentro dos módulos liberados acima
          </p>
          {MODULE_PERMISSIONS.filter(
            (p) => !(role === "reception" && (RECEPTION_FINANCE_EXTRA as string[]).includes(p.value)),
          ).map((p) => (
            <label
              key={p.value}
              className={`flex items-center gap-2 text-sm ${podeDelegar(p.value) ? "" : "opacity-50"}`}
            >
              <Checkbox
                disabled={!podeDelegar(p.value)}
                checked={permissions.includes(p.value)}
                onCheckedChange={(v) => toggle(permissions, p.value, Boolean(v), onPermissions)}
              />
              {p.label}
            </label>
          ))}
        </div>
        {role === "reception" ? (
          <div className="space-y-1.5 rounded-md border p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Checkbox
                id={`${idPrefix}-fin-extra`}
                disabled={!podeDelegar("financeiro.ver")}
                checked={permissions.includes("financeiro.ver")}
                onCheckedChange={(v) =>
                  onPermissions(
                    v
                      ? Array.from(new Set([...permissions, "financeiro.ver"]))
                      : permissions.filter((x) => !(RECEPTION_FINANCE_EXTRA as string[]).includes(x)),
                  )
                }
              />
              Acesso adicional ao Financeiro
            </label>
            <p className="text-xs text-muted-foreground">
              Mostra a área Financeiro nos módulos liberados acima. Desmarcar retira todas as ações abaixo.
            </p>
            {permissions.includes("financeiro.ver")
              ? MODULE_PERMISSIONS.filter(
                  (p) => p.value !== "financeiro.ver" && (RECEPTION_FINANCE_EXTRA as string[]).includes(p.value),
                ).map((p) => (
                  <label
                    key={p.value}
                    className={`ml-6 flex items-center gap-2 text-sm ${podeDelegar(p.value) ? "" : "opacity-50"}`}
                  >
                    <Checkbox
                      disabled={!podeDelegar(p.value)}
                      checked={permissions.includes(p.value)}
                      onCheckedChange={(v) => toggle(permissions, p.value, Boolean(v), onPermissions)}
                    />
                    {p.label}
                  </label>
                ))
              : null}
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Itens esmaecidos ultrapassam o limite da função escolhida ou os direitos que você mesmo tem. O banco
          rejeita qualquer tentativa de conceder além disso.
        </p>
      </fieldset>
    </div>
  );
}

function Equipe() {
  const { clinic, role: myRole, data, professionals, modules, refresh } = usePrototypeStore();
  const clinicId = clinic?.id ?? null;

  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [inviteScope, setInviteScope] = useState<Record<string, { modules: string[]; permissions: string[] }>>({});
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ClinicRole>("reception");
  const [professionalId, setProfessionalId] = useState<string>("");
  const [inviteModules, setInviteModules] = useState<string[]>([]);
  const [invitePerms, setInvitePerms] = useState<string[]>(["modulo.ver"]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastLink, setLastLink] = useState<
    { email: string; url: string; status: "enviado" | "falhou"; erro?: string } | null
  >(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [resending, setResending] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<Record<string, DeliveryInfo>>(() => readDelivery());

  const registrarEntrega = useCallback((inviteId: string, info: DeliveryInfo) => {
    setDelivery((prev) => {
      const next = { ...prev, [inviteId]: info };
      writeDelivery(next);
      return next;
    });
  }, []);

  const clinicProfessionals = data.professionals.filter((p) => p.clinicId === clinicId && p.active);
  const moduleName = (id: string) => modules.find((m) => m.id === id)?.name ?? "módulo sem acesso seu";

  const carregar = useCallback(async () => {
    if (!clinicId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [m, i, im, ip, a] = await Promise.all([
        supabase.rpc("list_clinic_members", { _clinic_id: clinicId }),
        supabase
          .from("clinic_invites")
          .select("id, email, role, professional_id, expires_at, accepted_at, revoked_at, created_at")
          .eq("clinic_id", clinicId)
          .order("created_at", { ascending: false }),
        supabase.from("clinic_invite_modules").select("invite_id, module_id").eq("clinic_id", clinicId),
        supabase.from("clinic_invite_permissions").select("invite_id, permission").eq("clinic_id", clinicId),
        supabase.rpc("list_clinic_access_audit", { _clinic_id: clinicId, _limit: 100 }),
      ]);
      if (m.error) throw new Error(m.error.message);
      if (i.error) throw new Error(i.error.message);
      setMembers((m.data ?? []) as unknown as MemberRow[]);
      setInvites((i.data ?? []) as InviteRow[]);

      const escopo: Record<string, { modules: string[]; permissions: string[] }> = {};
      for (const r of im.data ?? []) {
        (escopo[r.invite_id] ??= { modules: [], permissions: [] }).modules.push(r.module_id);
      }
      for (const r of ip.data ?? []) {
        (escopo[r.invite_id] ??= { modules: [], permissions: [] }).permissions.push(r.permission);
      }
      setInviteScope(escopo);
      // Histórico é opcional: exige a permissão de consultar histórico.
      setAudit(a.error ? [] : ((a.data ?? []) as unknown as AuditRow[]));
    } catch (e) {
      setMembers([]);
      setInvites([]);
      setAudit([]);
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [clinicId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function convidar(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !clinicId) return;
    setFormError(null);
    setLastLink(null);
    if (!email.trim()) {
      setFormError("Informe o e-mail da pessoa convidada.");
      return;
    }
    setBusy(true);
    try {
      const r = await enviarConvite({
          clinicId,
          email: email.trim(),
          role,
          professionalId: role === "professional" && professionalId ? professionalId : null,
          moduleIds: inviteModules,
          permissions: invitePerms,
          requestId: crypto.randomUUID(),
      });
      registrarEntrega(r.inviteId, {
        status: r.emailStatus,
        em: new Date().toISOString(),
        ...(r.emailError ? { erro: r.emailError } : {}),
      });
      setLastLink({
        email: r.email,
        url: r.link,
        status: r.emailStatus,
        ...(r.emailError ? { erro: r.emailError } : {}),
      });
      setEmail("");
      setProfessionalId("");
      if (r.emailStatus === "enviado") {
        toast.success("Convite criado e enviado", { description: `E-mail enviado para ${r.email}.` });
      } else {
        toast.warning("Convite criado, mas o e-mail não saiu", { description: "Compartilhe o link manualmente." });
      }
      await carregar();
    } catch (e2) {
      setFormError(
        `Não foi possível concluir o convite. Atualize a lista antes de repetir. (${
          e2 instanceof Error ? e2.message : String(e2)
        })`,
      );
    } finally {
      setBusy(false);
    }
  }

  /**
   * Reenviar: o token antigo não é recuperável, então geramos um convite novo
   * com a mesma função, módulos e permissões. A própria RPC revoga o anterior.
   */
  async function reenviar(i: InviteRow) {
    if (resending || !clinicId) return;
    setResending(i.id);
    try {
      const escopo = inviteScope[i.id];
      const r = await enviarConvite({
          clinicId,
          email: i.email,
          role: i.role,
          professionalId: i.professional_id,
          moduleIds: escopo?.modules ?? [],
          permissions: escopo?.permissions ?? [],
          requestId: crypto.randomUUID(),
      });
      registrarEntrega(r.inviteId, {
        status: r.emailStatus,
        em: new Date().toISOString(),
        ...(r.emailError ? { erro: r.emailError } : {}),
      });
      setLastLink({
        email: r.email,
        url: r.link,
        status: r.emailStatus,
        ...(r.emailError ? { erro: r.emailError } : {}),
      });
      if (r.emailStatus === "enviado") {
        toast.success("Convite reenviado", { description: `Novo link enviado para ${r.email}.` });
      } else {
        toast.warning("Novo convite criado, mas o e-mail não saiu", {
          description: "Use o link abaixo para compartilhar manualmente.",
        });
      }
      await carregar();
    } catch (e) {
      toast.error("Convite não reenviado", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setResending(null);
    }
  }

  async function revogar(id: string) {
    const { error } = await supabase.rpc("revoke_clinic_invite", { _invite_id: id });
    if (error) {
      toast.error("Convite não revogado", { description: error.message });
      return;
    }
    toast.success("Convite revogado");
    await carregar();
  }

  async function salvarAcesso(
    m: MemberRow,
    novo: ClinicRole,
    mods: string[],
    perms: string[],
    profId: string | null,
  ) {
    const { error } = await supabase.rpc("update_clinic_member", {
      _member_id: m.id,
      _role: novo,
      _professional_id: novo === "professional" ? profId : null,
      _module_ids: mods,
      _permissions: perms,
    } as never);
    if (error) {
      toast.error("Acesso não alterado", { description: error.message });
      return;
    }
    toast.success("Acesso atualizado");
    setEditing(null);
    await carregar();
    await refresh();
  }

  async function alternarAtivo(m: MemberRow) {
    const { error } = await supabase.rpc("set_clinic_member_active", {
      _member_id: m.id,
      _active: !m.active,
    });
    if (error) {
      toast.error("Situação não alterada", { description: error.message });
      return;
    }
    toast.success(m.active ? "Membro desativado" : "Membro reativado");
    await carregar();
  }

  async function remover(m: MemberRow) {
    const { error } = await supabase.rpc("remove_clinic_member", { _member_id: m.id });
    if (error) {
      toast.error("Membro não removido", { description: error.message });
      return;
    }
    toast.success("Acesso removido");
    await carregar();
  }

  async function copiar(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado");
    } catch {
      toast.warning("Não foi possível copiar automaticamente", {
        description: "Selecione o link e copie manualmente.",
      });
    }
  }

  const pendentes = invites.filter((i) => inviteSituation(i).tone === "pendente");
  const encerrados = invites.filter((i) => inviteSituation(i).tone === "encerrado");

  return (
    <>
      <PageHeader
        title="Equipe e acessos"
        description="Função, módulos liberados e permissões por ação."
      />


      {loadError ? (
        <EmptyState
          title="Não foi possível carregar a equipe"
          description={`${loadError} Por segurança, nenhuma lista anterior é exibida.`}
          action={
            <Button variant="outline" onClick={() => void carregar()}>
              Tentar novamente
            </Button>
          }
        />
      ) : null}

      <section className="mb-6 rounded-xl border border-border bg-card p-4 shadow-panel">
        <h2 className="text-base font-medium">Convidar pessoa</h2>
        <form onSubmit={convidar} className="mt-3 grid gap-3 md:grid-cols-[1fr_240px_auto] md:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="convite-email">E-mail</Label>
            <Input
              id="convite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="pessoa@exemplo.com"
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="convite-funcao">Função</Label>
            <Select
              value={role}
              onValueChange={(v) => {
                const novo = v as ClinicRole;
                setRole(novo);
                if (novo !== "professional") setProfessionalId("");
                const teto = roleMaxPermissions(novo) as string[];
                setInvitePerms((prev) => {
                  const filtrado = prev.filter((p) => teto.includes(p));
                  return filtrado.length > 0 ? filtrado : ["modulo.ver"];
                });
              }}
            >
              <SelectTrigger id="convite-funcao">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INVITABLE_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? "Criando…" : "Criar convite"}
          </Button>

          {role === "professional" ? (
            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="convite-profissional">Profissional já cadastrado (opcional)</Label>
              <Select value={professionalId || "__nenhum"} onValueChange={(v) => setProfessionalId(v === "__nenhum" ? "" : v)}>
                <SelectTrigger id="convite-profissional" className="md:w-[360px]">
                  <SelectValue placeholder="Não vincular agora" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__nenhum">Não vincular agora</SelectItem>
                  {clinicProfessionals.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Vincular apenas liga a conta a um cadastro existente. Nenhum profissional é criado ou duplicado por
                causa do convite.
              </p>
            </div>
          ) : null}

          <div className="md:col-span-3">
            <AccessEditor
              idPrefix="convite"
              role={role}
              moduleIds={inviteModules}
              permissions={invitePerms}
              onModules={setInviteModules}
              onPermissions={setInvitePerms}
            />
          </div>

          <p className="text-xs text-muted-foreground md:col-span-3">{ROLE_DESCRIPTION[role]}</p>

          {formError ? (
            <p role="alert" className="text-sm text-destructive md:col-span-3">
              {formError}
            </p>
          ) : null}
        </form>

        {lastLink ? (
          <div className="mt-4 rounded-md border border-border bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium">Link do convite para {lastLink.email}</p>
              <Badge variant={lastLink.status === "enviado" ? "secondary" : "outline"}>
                {lastLink.status === "enviado" ? "E-mail enviado" : "E-mail não enviado"}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Vale por 7 dias, só pode ser aceito por esta conta de e-mail e apenas uma vez.
            </p>
            {lastLink.status === "falhou" ? (
              <p role="alert" className="mt-1 text-xs text-destructive">
                O e-mail não pôde ser enviado ({lastLink.erro}). Compartilhe o link abaixo manualmente.
              </p>
            ) : null}
            {isBuilderPreview() ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Você está na pré-visualização do construtor, que exige conta Lovable. Por isso o link usa o endereço
                público: ele só funciona depois que o aplicativo estiver publicado. Para testar aqui dentro, abra{" "}
                <code className="font-mono">/convite?token=…</code> nesta mesma aba.
              </p>
            ) : null}
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <Input readOnly value={lastLink.url} aria-label="Link do convite" className="font-mono text-xs" />
              <Button type="button" variant="outline" onClick={() => void copiar(lastLink.url)}>
                Copiar link
              </Button>
              {isBuilderPreview() ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    void copiar(`${window.location.origin}${new URL(lastLink.url).pathname}${new URL(lastLink.url).search}`)
                  }
                >
                  Copiar link de teste local
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-base font-medium">Membros da clínica</h2>
        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : members.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum membro encontrado.</p>
        ) : (
          <ul className="grid gap-2">
            {members.map((m) => {
              const prof =
                professionals.find((p) => p.id === m.professional_id) ??
                data.professionals.find((p) => p.id === m.professional_id);
              const isOwnerRow = m.role === "owner";
              const podeAlterar = !isOwnerRow && !m.is_self;
              const mods = m.module_ids ?? [];
              const perms = m.permissions ?? [];
              return (
                <li key={m.id} className="rounded-lg border border-border bg-card p-3 shadow-panel">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {m.display_name?.trim() ? m.display_name : m.email}{" "}
                        {m.is_self ? <span className="text-muted-foreground">(você)</span> : null}
                        {!m.active ? <Badge variant="outline" className="ml-2">Desativado</Badge> : null}
                      </p>
                      {m.display_name?.trim() ? (
                        <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                      ) : null}
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {roleLabel(m.role)}
                        {prof ? ` · profissional vinculado: ${prof.name}` : ""} · desde {dataBr(m.created_at)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {isOwnerRow
                          ? "Clínica inteira"
                          : mods.length === 0
                            ? "Nenhum módulo liberado"
                            : `Módulos: ${mods.map(moduleName).join(", ")}`}
                        {!isOwnerRow && perms.length > 0
                          ? ` · ${perms.map(permissionLabel).join(", ")}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isOwnerRow ? (
                        <Badge variant="secondary">Proprietário — não pode ser alterado</Badge>
                      ) : podeAlterar ? (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEditing(editing === m.id ? null : m.id)}
                          >
                            {editing === m.id ? "Fechar" : "Editar acesso"}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => void alternarAtivo(m)}>
                            {m.active ? "Desativar" : "Reativar"}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => void remover(m)}>
                            Remover
                          </Button>
                        </>
                      ) : (
                        <Badge variant="outline">Você não edita os próprios privilégios</Badge>
                      )}
                    </div>
                  </div>
                  {editing === m.id && podeAlterar ? (
                    <MemberEditor member={m} onCancel={() => setEditing(null)} onSave={salvarAcesso} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mb-6">
        <h2 className="mb-2 text-base font-medium">Convites pendentes</h2>
        {pendentes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum convite pendente.</p>
        ) : (
          <ul className="grid gap-2">
            {pendentes.map((i) => {
              const escopo = inviteScope[i.id];
              return (
                <li
                  key={i.id}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 shadow-panel sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{i.email}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {roleLabel(i.role)} · válido até {dataBr(i.expires_at)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {escopo && escopo.modules.length > 0
                        ? `Módulos: ${escopo.modules.map(moduleName).join(", ")}`
                        : "Sem módulo no convite"}
                      {escopo && escopo.permissions.length > 0
                        ? ` · ${escopo.permissions.map(permissionLabel).join(", ")}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>Pendente</Badge>
                    {delivery[i.id] ? (
                      <Badge
                        variant={delivery[i.id]?.status === "enviado" ? "secondary" : "outline"}
                        title={delivery[i.id]?.erro ?? undefined}
                      >
                        {delivery[i.id]?.status === "enviado" ? "E-mail enviado" : "E-mail não enviado"}
                      </Badge>
                    ) : (
                      <Badge variant="outline">Envio não registrado</Badge>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={resending === i.id}
                      onClick={() => void reenviar(i)}
                    >
                      {resending === i.id ? "Reenviando…" : "Reenviar"}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void revogar(i.id)}>
                      Revogar
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          O código do convite não fica visível aqui: ele aparece uma única vez, logo após a criação. Criar um novo
          convite para o mesmo e-mail revoga o anterior.
        </p>
      </section>

      {encerrados.length > 0 ? (
        <section className="mb-6">
          <h2 className="mb-2 text-base font-medium">Convites encerrados</h2>
          <ul className="grid gap-2">
            {encerrados.map((i) => (
              <li key={i.id} className="rounded-lg border border-border bg-card p-3 text-sm">
                <span className="font-medium">{i.email}</span>{" "}
                <span className="text-muted-foreground">
                  · {roleLabel(i.role)} · {inviteSituation(i).label} · criado em {dataBr(i.created_at)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className="mb-2 text-base font-medium">Histórico de acessos</h2>
        {audit.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum registro disponível (ou a sua conta não tem permissão de consultar o histórico).
          </p>
        ) : (
          <ul className="grid gap-2">
            {audit.map((r) => (
              <li key={r.id} className="rounded-lg border border-border bg-card p-3 text-sm">
                <p className="font-medium">
                  {ACTION_LABEL[r.action] ?? r.action}
                  <span className="font-normal text-muted-foreground"> · {dataHoraBr(r.created_at)}</span>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Autor: {r.actor_email ?? "sistema"} · Afetado: {r.target_email ?? "—"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Antes: {resumoAcesso(r.before)} → Depois: {resumoAcesso(r.after)}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Registro somente leitura, gravado pelo próprio banco. Não guarda tokens nem senhas e não pode ser
          editado ou apagado pelo aplicativo.
        </p>
      </section>

      <p className="mt-6 text-xs text-muted-foreground">
        Sua função nesta clínica: {roleLabel(myRole)}. O administrador da clínica não altera nem remove o
        proprietário, não amplia os próprios direitos e só delega módulos e permissões que já possui.
      </p>
    </>
  );
}

function MemberEditor({
  member,
  onCancel,
  onSave,
}: {
  member: MemberRow;
  onCancel: () => void;
  onSave: (
    m: MemberRow,
    role: ClinicRole,
    mods: string[],
    perms: string[],
    profId: string | null,
  ) => Promise<void>;
}) {
  const { clinic, data } = usePrototypeStore();
  const [role, setRole] = useState<ClinicRole>(member.role as ClinicRole);
  const [mods, setMods] = useState<string[]>(member.module_ids ?? []);
  const [perms, setPerms] = useState<string[]>(member.permissions ?? []);
  const [profId, setProfId] = useState<string>(member.professional_id ?? "");
  const [busy, setBusy] = useState(false);
  const disponiveis = data.professionals.filter(
    (p) => p.clinicId === clinic?.id && (p.active || p.id === member.professional_id),
  );

  return (
    <div className="mt-3 space-y-3 rounded-md border border-border bg-surface p-3">
      <div className="space-y-1.5 sm:max-w-[280px]">
        <Label htmlFor={`funcao-${member.id}`}>Função</Label>
        <Select
          value={role}
          onValueChange={(v) => {
            const novo = v as ClinicRole;
            setRole(novo);
            const teto = roleMaxPermissions(novo) as string[];
            setPerms((prev) => prev.filter((p) => teto.includes(p)));
          }}
        >
          <SelectTrigger id={`funcao-${member.id}`} className="h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INVITABLE_ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABEL[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {role === "professional" ? (
        <div className="space-y-1.5 sm:max-w-[360px]">
          <Label htmlFor={`vinculo-${member.id}`}>Profissional vinculado</Label>
          <Select
            value={profId || "__nenhum"}
            onValueChange={(v) => setProfId(v === "__nenhum" ? "" : v)}
          >
            <SelectTrigger id={`vinculo-${member.id}`} className="h-9">
              <SelectValue placeholder="Sem vínculo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__nenhum">Sem vínculo</SelectItem>
              {disponiveis.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Sem vínculo, esta conta não enxerga agenda, pacientes nem prontuário. Vincular apenas liga a conta a um
            cadastro já existente, nos módulos liberados acima.
          </p>
        </div>
      ) : null}

      <AccessEditor
        idPrefix={`membro-${member.id}`}
        role={role}
        moduleIds={mods}
        permissions={perms}
        onModules={setMods}
        onPermissions={setPerms}
      />

      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onSave(member, role, mods, perms, profId || null).finally(() => setBusy(false));
          }}
        >
          {busy ? "Salvando…" : "Salvar acesso"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
