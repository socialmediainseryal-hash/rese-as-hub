import { describe, it, expect, afterEach } from "vitest";
import {
  aggregateFichaStats,
  DEFAULT_FICHA_ORDER,
  fichaOrderHints,
  orderFichas,
  pickDefaultFichaId,
} from "../ficha-options";

const f = (id: string, name: string) => ({
  id,
  name,
  brand: "inseryal" as const,
});

const fichas = [
  f("v", "Inseryal Valencia"),
  f("z", "Zaragoza Centro"),
  f("c", "Marina d'Or Castellón"),
  f("a", "Albacete Centro"),
  f("o", "Inseryal Oropesa"),
];

afterEach(() => {
  delete process.env.CROSS_LOCATION_FICHA_ORDER;
  delete process.env.CROSS_LOCATION_DEFAULT_FICHA;
});

describe("fichaOrderHints", () => {
  it("por defecto: oropesa, castellon, valencia", () => {
    expect(DEFAULT_FICHA_ORDER).toBe("oropesa,castellon,valencia");
    expect(fichaOrderHints()).toEqual(["oropesa", "castellon", "valencia"]);
  });
  it("variable vacía o solo comas/espacios: usa el valor por defecto", () => {
    process.env.CROSS_LOCATION_FICHA_ORDER = "";
    expect(fichaOrderHints()).toEqual(["oropesa", "castellon", "valencia"]);
    process.env.CROSS_LOCATION_FICHA_ORDER = " , ,";
    expect(fichaOrderHints()).toEqual(["oropesa", "castellon", "valencia"]);
  });
  it("lee la variable, sin acentos ni mayúsculas y recortando espacios", () => {
    process.env.CROSS_LOCATION_FICHA_ORDER = " Valencia , CASTELLÓN";
    expect(fichaOrderHints()).toEqual(["valencia", "castellon"]);
  });
});

describe("orderFichas", () => {
  it("principal, preferentes en orden y otros alfabéticos", () => {
    const out = orderFichas(fichas);
    expect(out.map((x) => [x.id, x.tier])).toEqual([
      ["o", "principal"],
      ["c", "preferred"],
      ["v", "preferred"],
      ["a", "other"],
      ["z", "other"],
    ]);
  });

  it("la lista manda: otra principal con la variable", () => {
    process.env.CROSS_LOCATION_FICHA_ORDER = "valencia,oropesa";
    const out = orderFichas(fichas);
    expect(out.map((x) => x.id)).toEqual(["v", "o", "a", "c", "z"]);
    expect(out[0]!.tier).toBe("principal");
    expect(out.find((x) => x.id === "c")!.tier).toBe("other");
  });

  it("preferentes no conectadas se omiten sin romper nada", () => {
    // Sin Oropesa conectada: la principal pasa a ser la siguiente que exista.
    const sinOropesa = fichas.filter((x) => x.id !== "o");
    const out = orderFichas(sinOropesa);
    expect(out.map((x) => [x.id, x.tier])).toEqual([
      ["c", "principal"],
      ["v", "preferred"],
      ["a", "other"],
      ["z", "other"],
    ]);
  });

  it("ninguna preferente conectada: todo es 'other' alfabético y no hay principal", () => {
    const out = orderFichas([f("z", "Zaragoza"), f("a", "Albacete")]);
    expect(out.map((x) => [x.id, x.tier])).toEqual([
      ["a", "other"],
      ["z", "other"],
    ]);
  });

  it("sin fichas: lista vacía", () => {
    expect(orderFichas([])).toEqual([]);
  });

  it("un texto puede casar con varias fichas (alfabéticas entre sí) y ninguna se repite", () => {
    const dos = [f("c2", "Zeta Castellón"), f("c1", "Alfa Castellón"), f("o", "Oropesa")];
    const out = orderFichas(dos, ["castellon", "castell"]);
    expect(out.map((x) => [x.id, x.tier])).toEqual([
      ["c1", "principal"],
      ["c2", "preferred"],
      ["o", "other"],
    ]);
  });
});

describe("ficha por defecto del alta", () => {
  it("es la PRINCIPAL", () => {
    expect(pickDefaultFichaId(orderFichas(fichas))).toBe("o");
  });
  it("CROSS_LOCATION_DEFAULT_FICHA es un override opcional", () => {
    process.env.CROSS_LOCATION_DEFAULT_FICHA = "Valencia";
    expect(pickDefaultFichaId(orderFichas(fichas))).toBe("v");
  });
  it("un override que no casa con ninguna ficha conectada usa la principal", () => {
    process.env.CROSS_LOCATION_DEFAULT_FICHA = "madrid";
    expect(pickDefaultFichaId(orderFichas(fichas))).toBe("o");
  });
  it("sin principal ni override: null (selector sin preseleccionar)", () => {
    expect(pickDefaultFichaId(orderFichas([f("z", "Zaragoza")]))).toBeNull();
  });
});

describe("aggregateFichaStats", () => {
  it("cuenta y promedia por ficha conservando el orden y el tier", () => {
    const ordered = orderFichas(fichas);
    const out = aggregateFichaStats(ordered, [
      { location_id: "o", rating: 5 },
      { location_id: "o", rating: 4 },
      { location_id: "c", rating: 3 },
    ]);
    expect(out[0]).toMatchObject({ id: "o", tier: "principal", reviewCount: 2, averageRating: 4.5 });
    expect(out[1]).toMatchObject({ id: "c", tier: "preferred", reviewCount: 1, averageRating: 3 });
    expect(out[2]).toMatchObject({ id: "v", reviewCount: 0, averageRating: null });
  });
});
