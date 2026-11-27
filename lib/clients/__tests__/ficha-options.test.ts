import { describe, it, expect, afterEach } from "vitest";
import {
  aggregateFichaStats,
  defaultFichaHint,
  pickDefaultFichaId,
} from "../ficha-options";

const fichas = [
  { id: "1", name: "Inseryal Oropesa", brand: "inseryal" as const },
  { id: "2", name: "Marina d'Or Castellón", brand: "marina_dor_construcciones" as const },
  { id: "3", name: "Inseryal Valencia", brand: "inseryal" as const },
];

afterEach(() => {
  delete process.env.CROSS_LOCATION_DEFAULT_FICHA;
});

describe("ficha por defecto", () => {
  it("por defecto es Castellón, sin acentos ni mayúsculas", () => {
    expect(defaultFichaHint()).toBe("castellon");
    expect(pickDefaultFichaId(fichas)).toBe("2");
  });
  it("se cambia con CROSS_LOCATION_DEFAULT_FICHA, sin migración", () => {
    process.env.CROSS_LOCATION_DEFAULT_FICHA = "Valencia";
    expect(pickDefaultFichaId(fichas)).toBe("3");
  });
  it("null si ninguna ficha casa", () => {
    expect(pickDefaultFichaId(fichas, "madrid")).toBeNull();
  });
});

describe("aggregateFichaStats", () => {
  it("cuenta y promedia por ficha; sin reseñas → 0 y media null", () => {
    const out = aggregateFichaStats(fichas, [
      { location_id: "1", rating: 5 },
      { location_id: "1", rating: 4 },
      { location_id: "2", rating: 3 },
    ]);
    expect(out[0]).toMatchObject({ id: "1", reviewCount: 2, averageRating: 4.5 });
    expect(out[1]).toMatchObject({ id: "2", reviewCount: 1, averageRating: 3 });
    expect(out[2]).toMatchObject({ id: "3", reviewCount: 0, averageRating: null });
  });
});
