import { describe, it, expect } from "vitest";
import { attributeReview, type ShareLinkCandidate } from "../attribute-review";

/**
 * Productor multi-oficina ("escrituradora", mig 031).
 *
 * El matcher no sabe de fichas ni de `escrituracion_target`: el caller
 * (`loadCandidates` en lib/cron/process-reviews.ts) carga los share_links por
 * `share_links.location_id`, que es la ficha del CLIENTE (clients.location_id),
 * sea cual sea. Estos tests fijan que la atribución por nombre + tiempo
 * funciona con roster VACÍO: no depende del roster de la ficha.
 *
 * Atribución por MENCIÓN: sí necesita estar en el roster de la ficha
 * (`commercialsByLocation`). La escrituradora no tiene ficha fija, así que
 * `addCrossLocationToRosters` la añade al roster de cada ficha donde tenga
 * algún cliente; en una ficha donde no tiene clientes no está, y una mención
 * suya en el texto no la atribuye.
 */
const REVIEW_AT = "2026-11-20T12:00:00Z";

function link(p: Partial<ShareLinkCandidate>): ShareLinkCandidate {
  return {
    id: "share-1",
    sales_id: "escrituradora",
    client_id: "c-1",
    client_full_name: "María García López",
    opened_at: "2026-11-20T10:00:00Z",
    sales_full_name: "Victoria Ruano",
    ...p,
  };
}

describe("attributeReview — escrituradora (cualquier ficha, sin roster)", () => {
  it("atribuye por nombre + ventana con roster vacío", () => {
    const r = attributeReview(
      {
        google_review_id: "g-1",
        author_name: "María García López",
        google_created_at: REVIEW_AT,
      },
      [link({})],
      [],
    );
    expect(r.match_state).toBe("counted");
    expect(r.sales_id).toBe("escrituradora");
    expect(r.client_id).toBe("c-1");
  });

  it("una mención suya sin enlace en ventana y sin estar en el roster NO atribuye", () => {
    const r = attributeReview(
      {
        google_review_id: "g-2",
        author_name: "Zoe Nadie",
        text: "Gracias Victoria por todo",
        google_created_at: REVIEW_AT,
      },
      [],
      [{ sales_id: "otro", full_name: "Roberto Pérez", role: "sales" }],
    );
    expect(r.match_state).toBe("unmatched");
  });

  it("estando en el roster de la ficha, la mención sí atribuye", () => {
    const r = attributeReview(
      {
        google_review_id: "g-3",
        author_name: "Zoe Nadie",
        text: "Gracias Victoria por todo",
        google_created_at: REVIEW_AT,
      },
      [],
      [{ sales_id: "escrituradora", full_name: "Victoria Ruano", role: "sales" }],
    );
    expect(r.match_state).toBe("counted");
    expect(r.sales_id).toBe("escrituradora");
  });
});

/**
 * Roster de Oropesa con DOS comerciales parecidas:
 *   - Victoria Ruano (escrituradora, cross_location, con cliente en Oropesa)
 *   - Viktoria Milenova Doycheva (comercial de Oropesa)
 * La mención compara por TOKEN COMPLETO normalizado (sin acentos, minúsculas):
 * "victoria" y "viktoria" son tokens distintos, así que NO hay ambigüedad entre
 * ellas por la grafía. Estos tests documentan el comportamiento ACTUAL.
 */
describe("atribución por mención: Victoria Ruano vs Viktoria Doycheva (roster de Oropesa)", () => {
  const roster = [
    { sales_id: "ruano", full_name: "Victoria Ruano", role: "sales" as const },
    { sales_id: "doycheva", full_name: "Viktoria Milenova Doycheva", role: "sales" as const },
  ];
  const base = { google_review_id: "g-m", author_name: "Zoe Nadie", google_created_at: REVIEW_AT };

  it("«Victoria» (con c) SÍ cuenta hoy, para Victoria Ruano: no es ambigua", () => {
    const r = attributeReview({ ...base, text: "Gracias Victoria por todo" }, [], roster);
    expect(r.match_state).toBe("counted");
    expect(r.sales_id).toBe("ruano");
  });

  it("«Viktoria» (con k) cuenta para Viktoria Doycheva", () => {
    const r = attributeReview({ ...base, text: "Gracias Viktoria por todo" }, [], roster);
    expect(r.match_state).toBe("counted");
    expect(r.sales_id).toBe("doycheva");
  });

  it("si el texto nombra a las dos, no adivina: unmatched", () => {
    const r = attributeReview(
      { ...base, text: "Victoria y Viktoria fueron geniales" },
      [],
      roster,
    );
    expect(r.match_state).toBe("unmatched");
  });

  it("si la grafía SÍ coincide con dos comerciales del roster, no cuenta (ambiguo)", () => {
    const r = attributeReview(
      { ...base, text: "Gracias Victoria por todo" },
      [],
      [
        { sales_id: "ruano", full_name: "Victoria Ruano", role: "sales" },
        { sales_id: "otra", full_name: "Victoria Milenova", role: "sales" },
      ],
    );
    expect(r.match_state).toBe("unmatched");
  });

  it("sin la escrituradora en el roster de la ficha, «Victoria» no cuenta para nadie", () => {
    const r = attributeReview({ ...base, text: "Gracias Victoria por todo" }, [], [roster[1]!]);
    expect(r.match_state).toBe("unmatched");
  });
});
