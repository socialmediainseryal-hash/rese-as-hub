import { describe, it, expect } from "vitest";
import { findPriorReviews } from "../prior-review";

const c = (
  author_name: string,
  d = "2026-10-01T10:00:00Z",
  sales_name: string | null = "Roberto Pérez",
) => ({ author_name, google_created_at: d, sales_name });

describe("findPriorReviews: aviso «ya opinó en esta ficha»", () => {
  it("avisa con fecha y comercial cuando el autor se parece al cliente", () => {
    const m = findPriorReviews("Ana Pérez Gil", [c("Ana Pérez Gil"), c("Luis Gómez")]);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ sales_name: "Roberto Pérez" });
  });

  it("no avisa con un nombre de una sola palabra (homónimos)", () => {
    expect(findPriorReviews("María", [c("María García")])).toEqual([]);
  });

  it("no avisa por autores anónimos aunque sameGoogleAuthor los daría por iguales", () => {
    expect(findPriorReviews("Ana Pérez", [c("Anónimo"), c("")])).toEqual([]);
  });

  it("no avisa por personas distintas", () => {
    expect(findPriorReviews("Ana Pérez", [c("Luis Gómez"), c("Eva Ruiz")])).toEqual([]);
  });

  it("transliteración cirílico→latino", () => {
    expect(findPriorReviews("Maksim Butakov", [c("Максим Бутаков")])).toHaveLength(1);
  });

  it("ordena de más reciente a más antigua", () => {
    const m = findPriorReviews("Ana Pérez", [
      c("Ana Pérez", "2026-01-01T00:00:00Z"),
      c("Ana Pérez", "2026-09-01T00:00:00Z"),
    ]);
    expect(m.map((x) => x.google_created_at)).toEqual([
      "2026-09-01T00:00:00Z",
      "2026-01-01T00:00:00Z",
    ]);
  });
});
