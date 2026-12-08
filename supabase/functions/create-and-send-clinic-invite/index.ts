import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "npm:@supabase/server@^1";

const BASE_URL = "https://sistema.dailygestao.com.br";
const FROM = "Daily <contato@dailygestao.com.br>";
const ROLES: Record<string, string> = {
  admin: "Administrador da clínica",
  reception: "Recepção",
  professional: "Profissional",
  finance: "Financeiro",
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function inviteHtml(clinic: string, role: string, link: string, expiry: string): string {
  return '<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f7f3f7;font-family:Arial,sans-serif;color:#2e2933">' +
    '<div style="max-width:560px;margin:auto;padding:28px 18px">' +
    '<div style="font-size:24px;font-weight:700;color:#6d466b;margin-bottom:20px">Daily</div>' +
    '<div style="background:#fff;border:1px solid #e9e1e8;border-radius:14px;padding:26px">' +
    '<h1 style="font-size:20px;margin:0 0 14px">Convite para ' + escapeHtml(clinic) + '</h1>' +
    '<p style="line-height:1.6">Você foi convidado(a) para participar da equipe como <strong>' + escapeHtml(role) + '</strong>.</p>' +
    '<p style="line-height:1.6">Para aceitar, entre ou crie sua conta usando o mesmo e-mail que recebeu esta mensagem.</p>' +
    '<p style="margin:26px 0"><a href="' + link + '" style="background:#6d466b;color:#fff;text-decoration:none;padding:13px 20px;border-radius:9px">Aceitar convite</a></p>' +
    '<p style="font-size:13px;color:#625967">Válido até ' + escapeHtml(expiry) + '. O convite só pode ser aceito uma vez.</p>' +
    '<p style="font-size:12px;color:#625967;word-break:break-all">Se o botão não abrir, copie este link:<br>' + link + '</p>' +
    '</div><p style="font-size:12px;color:#625967">Se você não esperava este convite, pode ignorar este e-mail.</p></div></body></html>';
}

type Input = {
  clinicId: string;
  email: string;
  role: string;
  professionalId?: string | null;
  moduleIds: string[];
  permissions: string[];
  requestId: string;
};

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") {
      return Response.json({ error: "Método não permitido." }, { status: 405 });
    }
    let input: Input;
    try {
      input = await req.json();
    } catch {
      return Response.json({ error: "Dados inválidos." }, { status: 400 });
    }
    if (!input || typeof input.clinicId !== "string" ||
        typeof input.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) ||
        !ROLES[input.role] || !Array.isArray(input.moduleIds) ||
        !Array.isArray(input.permissions) || typeof input.requestId !== "string") {
      return Response.json({ error: "Dados do convite incompletos." }, { status: 400 });
    }
    const args = {
      _clinic_id: input.clinicId,
      _email: input.email.trim().toLowerCase(),
      _role: input.role,
      _module_ids: input.moduleIds,
      _permissions: input.permissions,
      ...(input.professionalId ? { _professional_id: input.professionalId } : {}),
    };
    const { data: created, error: createError } = await ctx.supabase.rpc("create_clinic_invite", args);
    if (createError) {
      return Response.json({ error: createError.message }, { status: 403 });
    }
    const invite = created as { id?: string; token?: string; email?: string } | null;
    if (!invite?.id || !invite.token) {
      return Response.json({ error: "O convite não pôde ser criado." }, { status: 500 });
    }
    const link = BASE_URL + "/convite?token=" + encodeURIComponent(invite.token);
    const destination = invite.email || input.email.trim().toLowerCase();
    const { data: clinicRow } = await ctx.supabase.from("clinics")
      .select("name").eq("id", input.clinicId).maybeSingle();
    const { data: inviteRow } = await ctx.supabase.from("clinic_invites")
      .select("expires_at").eq("id", invite.id).maybeSingle();
    const clinicName = clinicRow?.name?.trim() || "sua clínica";
    const expiry = new Date(inviteRow?.expires_at || Date.now() + 7 * 86400000)
      .toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    const key = Deno.env.get("RESEND_API_KEY");
    let emailStatus: "enviado" | "falhou" = "falhou";
    let emailError: string | undefined;
    if (!key) {
      emailError = "Envio automático ainda não configurado.";
    } else {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key,
            "Idempotency-Key": invite.id,
          },
          body: JSON.stringify({
            from: FROM,
            to: [destination],
            subject: "Convite para a equipe de " + clinicName + " — Daily",
            html: inviteHtml(clinicName, ROLES[input.role], link, expiry),
          }),
        });
        if (response.ok) {
          emailStatus = "enviado";
        } else {
          emailError = "O serviço de e-mail recusou o envio (" + response.status + ").";
        }
      } catch {
        emailError = "Não foi possível contatar o serviço de e-mail.";
      }
    }
    return Response.json({
      inviteId: invite.id,
      email: destination,
      link,
      emailStatus,
      ...(emailError ? { emailError } : {}),
    });
  }),
};
