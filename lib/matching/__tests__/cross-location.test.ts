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
