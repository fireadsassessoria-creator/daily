/**
 * Base pública do aplicativo para links compartilhados (convites).
 *
 * O endereço de pré-visualização (`id-preview--….lovable.app`) é protegido pelo
 * login do construtor: quem recebe esse link cai numa tela de conta do Lovable,
 * e não no convite da clínica. Por isso os links compartilháveis usam sempre o
 * endereço público e estável do aplicativo publicado.
 */
const PROJECT_ID = "9cb85449-0ec1-460d-b57e-4d59bb665f29";

/** Endereço estável do aplicativo publicado (não muda se o projeto for renomeado). */
export const PUBLIC_APP_URL =
  (import.meta.env["VITE_APP_URL"] as string | undefined)?.replace(/\/+$/, "") ||
  `https://project--${PROJECT_ID}.lovable.app`;

/** true quando estamos no ambiente de construção/pré-visualização, não no site público. */
export function isBuilderPreview() {
  if (typeof window === "undefined") return false;
  const h = window.location.hostname;
  return h.startsWith("id-preview--") || h === "localhost" || h === "127.0.0.1";
}

/** Monta um link compartilhável, sempre com base pública quando estamos na pré-visualização. */
export function shareableUrl(path: string) {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (typeof window === "undefined" || isBuilderPreview()) return `${PUBLIC_APP_URL}${p}`;
  return `${window.location.origin}${p}`;
}
