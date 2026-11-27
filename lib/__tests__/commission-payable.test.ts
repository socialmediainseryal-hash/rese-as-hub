import { describe, it, expect } from "vitest";
import {
  computePayability,
  countPayable,
  loadPayability,
  samePersonNote,
} from "../commission-payable";
import { payableCount } from "../commission";

let n = 0;
const r = (author_name: string, google_created_at: string, location_id: string) => ({
  id: `r${++n}`,
  author_name,
  google_created_at,
  location_id,
});

describe("computePayability: una reseña pagable por persona entre fichas distintas", () => {
  it("mismo nombre en la MISMA ficha = 2 pagables (Google solo deja una por cuenta y ficha)", () => {
    const a = r("Ana Pérez", "2026-11-01T10:00:00Z", "castellon");
    const b = r("Ana Pérez", "2026-11-05T10:00:00Z", "castellon");
    const p = computePayability([a, b]);
    expect([p.get(a.id), p.get(b.id)]).toEqual([true, true]);
  });

  it("mismo nombre en fichas DISTINTAS = 1 pagable (la primera por fecha)", () => {
    const nueva = r("Ana Pérez", "2026-11-10T10:00:00Z", "oropesa");
    const vieja = r("Ana Pérez", "2026-11-02T10:00:00Z", "castellon");
    const p = computePayability([nueva, vieja]); // orden de entrada irrelevante
    expect(p.get(vieja.id)).toBe(true);
    expect(p.get(nueva.id)).toBe(false);
  });

  it("anónimos de clientes distintos (y de fichas distintas) = todos pagables", () => {
    const rows = [
      r("Anónimo", "2026-11-01T10:00:00Z", "castellon"),
      r("", "2026-11-02T10:00:00Z", "oropesa"),
      r("Anónimo", "2026-11-03T10:00:00Z", "valencia"),
      r("A Google user", "2026-11-04T10:00:00Z", "castellon"),
    ];
    const p = computePayability(rows);
    expect(countPayable(rows, p)).toBe(4);
  });

  it("un anónimo no anula a una persona con nombre", () => {
    const rows = [
      r("Anónimo", "2026-11-01T10:00:00Z", "castellon"),
      r("Ana Pérez", "2026-11-02T10:00:00Z", "oropesa"),
    ];
    expect(countPayable(rows, computePayability(rows))).toBe(2);
  });

  it("repetición en periodo anterior: la nueva (otra ficha) es no pagable", () => {
    // Historial completo: la de octubre (periodo previo) y la de noviembre.
    const octubre = r("Ana Pérez", "2026-10-03T10:00:00Z", "castellon");
    const noviembre = r("Ana Pérez", "2026-11-10T10:00:00Z", "oropesa");
    const p = computePayability([octubre, noviembre]);
    expect(p.get(octubre.id)).toBe(true);
    expect(p.get(noviembre.id)).toBe(false);
    // Solo el periodo de noviembre se paga y la no pagable no cuenta:
    expect(countPayable([noviembre], p)).toBe(0);
  });

  it("solo se compara con anteriores PAGABLES: A(f1) pagable, B(f2) no, C(f1) sí (misma ficha que A)", () => {
    const a = r("Ana Pérez", "2026-11-01T10:00:00Z", "f1");
    const b = r("Ana Pérez", "2026-11-02T10:00:00Z", "f2");
    const c = r("Ana Pérez", "2026-11-03T10:00:00Z", "f1");
    const p = computePayability([a, b, c]);
    // C choca con A solo si son fichas distintas: misma ficha → pagable.
    expect([p.get(a.id), p.get(b.id), p.get(c.id)]).toEqual([true, false, true]);
  });

  it("autores distintos en fichas distintas: todas pagables", () => {
    const rows = [
      r("Ana Pérez", "2026-11-01T10:00:00Z", "f1"),
      r("Luis Gómez", "2026-11-02T10:00:00Z", "f2"),
    ];
    expect(countPayable(rows, computePayability(rows))).toBe(2);
  });

  it("transliteración: «Максим Бутаков» y «Maksim Butakov» en fichas distintas = misma persona", () => {
    const a = r("Максим Бутаков", "2026-11-01T10:00:00Z", "f1");
    const b = r("Maksim Butakov", "2026-11-05T10:00:00Z", "f2");
    expect(computePayability([a, b]).get(b.id)).toBe(false);
  });

  it("el tope se aplica sobre las pagables, no sobre las counted", () => {
    const rows = [
      r("Ana Pérez", "2026-11-01T10:00:00Z", "f1"),
      r("Ana Pérez", "2026-11-02T10:00:00Z", "f2"),
      r("Luis Gómez", "2026-11-03T10:00:00Z", "f1"),
      r("Eva Ruiz", "2026-11-04T10:00:00Z", "f2"),
    ];
    const unique = countPayable(rows, computePayability(rows));
    expect(unique).toBe(3);
    expect(payableCount(unique, 5)).toBe(3);
    expect(payableCount(unique, 2)).toBe(2);
  });
});

describe("loadPayability: una consulta paginada por comercial", () => {
  it("pagina de 1.000 en 1.000 y cuenta las llamadas (no una por reseña)", async () => {
    const total = 1500;
    const all = Array.from({ length: total }, (_, i) => ({
      id: `x${i}`,
      author_name: `Persona ${i} Apellido`,
      google_created_at: new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString(),
      location_id: "f1",
    }));
    let calls = 0;
    const builder = (): any => {
      const b: any = {};
      for (const m of ["select", "eq", "is", "lt", "order"]) b[m] = () => b;
      b.range = (from: number, to: number) => {
        calls++;
        return { returns: async () => ({ data: all.slice(from, to + 1), error: null }) };
      };
      return b;
    };
    const client: any = { from: () => builder() };
    const p = await loadPayability(client, "s1", "2027-01-01T00:00:00Z");
    expect(p.size).toBe(total);
    expect(calls).toBe(2); // 1.000 + 500
  });
});

describe("samePersonNote", () => {
  it("null si no hay descartadas", () => expect(samePersonNote(3, 3)).toBeNull());
  it("singular y plural", () => {
    expect(samePersonNote(4, 3)).toBe("1 reseña no pagable: misma persona");
    expect(samePersonNote(5, 3)).toBe("2 reseñas no pagables: misma persona");
  });
});
