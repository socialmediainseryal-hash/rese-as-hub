import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { buildSalesReport, type SalesReportReview } from "@/lib/reports/sales-report";

const rev = (author: string, iso: string, client: string, payable = true): SalesReportReview => ({
  payable,
  google_created_at: iso,
  client_name: client,
  rating: 5,
  author_name: author,
  place_id: null,
  maps_url: null,
});

async function cells(reviews: SalesReportReview[], cap: number | null) {
  const buf = await buildSalesReport({
    profile: {
      full_name: "Victoria Ruano",
      joined_at: null,
      department: null,
      location_name: null,
      role: "sales",
      commissionRate: 10,
      commissionCap: cap,
    },
    range: { from: "2026-11-01", to: "2026-11-30", label: "nov" },
    reviews,
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0]!;
  const rows: { author: string; commission: string }[] = [];
  let total = "";
  ws.eachRow((row) => {
    const author = String(row.getCell(3).value ?? "");
    const commission = String(row.getCell(6).value ?? "");
    if (String(row.getCell(5).value ?? "") === "TOTAL COMISIÓN") total = commission;
    if (author && author !== "Nombre en Google") rows.push({ author, commission });
  });
  return { rows, total };
}

describe("Excel individual: reseñas no pagables (misma persona en otra ficha)", () => {
  it("la reseña marcada no pagable sale «No pagable» y no suma", async () => {
    const { rows, total } = await cells(
      [
        rev("Ana Pérez", "2026-11-10T10:00:00Z", "Cliente B (Castellón)", false),
        rev("Ana Pérez", "2026-11-02T10:00:00Z", "Cliente A (Oropesa)"),
        rev("Luis Gómez", "2026-11-05T10:00:00Z", "Cliente C"),
      ],
      null,
    );
    // Orden de la hoja: más reciente primero.
    expect(rows[0]!.commission).toMatch(/No pagable: misma persona/i);
    expect(rows[1]!.commission).not.toMatch(/No pagable/i);
    expect(rows[2]!.commission).not.toMatch(/No pagable/i);
    // 2 pagables × 10 € (la columna Total sale formateada en euros).
    expect(total).toMatch(/^20/);
  });

  it("el tope cuenta sobre las pagables", async () => {
    const { rows, total } = await cells(
      [
        rev("Ana Pérez", "2026-11-01T10:00:00Z", "A"),
        rev("Ana Pérez", "2026-11-02T10:00:00Z", "B", false),
        rev("Luis Gómez", "2026-11-03T10:00:00Z", "C"),
        rev("Eva Ruiz", "2026-11-04T10:00:00Z", "D"),
      ],
      2,
    );
    // 3 pagables, tope 2: se abonan 2 (las más recientes: Eva y Luis); Ana-1 va
    // a «0 € (tope)» y Ana-2 es «No pagable».
    expect(total).toMatch(/^20/);
    expect(rows.filter((r) => /tope/.test(r.commission))).toHaveLength(1);
    expect(rows.filter((r) => /No pagable/i.test(r.commission))).toHaveLength(1);
  });
});
