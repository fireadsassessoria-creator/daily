import { describe, it, expect } from "vitest";
import { friendlyPaymentError } from "./finance";

describe("friendlyPaymentError", () => {
  it("hides database errors", () => {
    expect(friendlyPaymentError('duplicate key value violates unique constraint "charge_payments_request_idx"'))
      .toMatch(/^Não foi possível registrar o pagamento/);
  });
  it("keeps balance message", () => {
    expect(friendlyPaymentError("Valor acima do saldo pendente")).toBe("Valor acima do saldo pendente");
  });
});
