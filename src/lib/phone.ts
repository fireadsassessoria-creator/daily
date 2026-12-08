/**
 * Telefone padrão do Daily: somente números, com DDD, 11 dígitos.
 * O valor real gravado é sempre a sequência de dígitos; a exibição é formatada.
 */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 11);
}

export function isValidPhone(value: string): boolean {
  return phoneDigits(value).length === 11;
}

export function formatPhone(value: string | null | undefined): string {
  const d = phoneDigits(value ?? "");
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
