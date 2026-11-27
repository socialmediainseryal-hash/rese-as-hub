import { describe, it, expect } from "vitest";
import { canSalesClaimInLocation } from "../claim-scope";

const cross = { crossLocation: true, locationId: null };
const normal = { crossLocation: false, locationId: "oropesa" };

describe("canSalesClaimInLocation (mig 032 + 034)", () => {
  it("escrituradora: puede reclamar en una ficha donde tiene un cliente suyo", () => {
    expect(
      canSalesClaimInLocation(cross, "valencia", {
        isEscrituracionTarget: false,
        hasOwnClientThere: true,
      }),
    ).toBe(true);
  });

  it("escrituradora: NO puede en una ficha sin clientes suyos ni de escrituración", () => {
    expect(
      canSalesClaimInLocation(cross, "madrid", {
        isEscrituracionTarget: false,
        hasOwnClientThere: false,
      }),
    ).toBe(false);
  });

  it("escrituradora: sigue pudiendo en las escrituracion_target (como antes)", () => {
    expect(
      canSalesClaimInLocation(cross, "castellon", {
        isEscrituracionTarget: true,
        hasOwnClientThere: false,
      }),
    ).toBe(true);
  });

  it("sales normal: solo su ficha; los flags no le abren nada", () => {
    const flags = { isEscrituracionTarget: true, hasOwnClientThere: true };
    expect(canSalesClaimInLocation(normal, "oropesa", flags)).toBe(true);
    expect(canSalesClaimInLocation(normal, "castellon", flags)).toBe(false);
  });
});
