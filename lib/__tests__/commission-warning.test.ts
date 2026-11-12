import { describe, expect, it } from "vitest";
import {
  DEFAULT_COMMISSION_CAP,
  SUSPICIOUS_CAP_MESSAGE,
  cappedPaymentText,
  isSuspiciousCap,
} from "@/lib/commission";

// Casos que DEBEN avisar y casos que NO deben avisar (los segundos son los
// que evitan un aviso permanente que nadie lee).
describe("isSuspiciousCap · debe avisar", () => {
  it("tope 0 (no se paga nada)", () => {
    expect(isSuspiciousCap("0", "5")).toBe(true);
    expect(isSuspiciousCap(0, 5)).toBe(true);
  });
  it("tope 0 aunque el objetivo sea 0 o esté vacío", () => {
    expect(isSuspiciousCap("0", "0")).toBe(true);
    expect(isSuspiciousCap("0", "")).toBe(true);
  });
  it("tope menor que el objetivo: el caso de Gonzalo (2 frente a 5)", () => {
    expect(isSuspiciousCap("2", "5")).toBe(true);
    expect(isSuspiciousCap(2, 5)).toBe(true);
  });
  it("tolera espacios", () => {
    expect(isSuspiciousCap(" 2 ", " 5 ")).toBe(true);
  });
});

describe("isSuspiciousCap · NO debe avisar", () => {
  it("tope igual al objetivo (el alta por defecto: 5 y 5)", () => {
    expect(isSuspiciousCap("5", "5")).toBe(false);
    expect(isSuspiciousCap(DEFAULT_COMMISSION_CAP, 5)).toBe(false);
  });
  it("tope mayor que el objetivo", () => {
    expect(isSuspiciousCap("8", "5")).toBe(false);
  });
  it("sin tope (vacío, null, undefined) = se paga todo", () => {
    expect(isSuspiciousCap("", "5")).toBe(false);
    expect(isSuspiciousCap("   ", "5")).toBe(false);
    expect(isSuspiciousCap(null, 5)).toBe(false);
    expect(isSuspiciousCap(undefined, 5)).toBe(false);
  });
  it("objetivo ilegible: solo se puede detectar el 0", () => {
    expect(isSuspiciousCap("2", "")).toBe(false);
    expect(isSuspiciousCap("2", "abc")).toBe(false);
    expect(isSuspiciousCap("2", null)).toBe(false);
  });
  it("entradas no válidas las rechaza el schema al guardar, no avisan aquí", () => {
    expect(isSuspiciousCap("-1", "5")).toBe(false);
    expect(isSuspiciousCap("2.5", "5")).toBe(false);
    expect(isSuspiciousCap("abc", "5")).toBe(false);
  });
  it("el texto del aviso es el acordado", () => {
    expect(SUSPICIOUS_CAP_MESSAGE).toBe(
      "Atención: con este tope se pagan menos reseñas que el objetivo. ¿Es correcto?",
    );
  });
});

describe("cappedPaymentText", () => {
  it("dice cuántas se pagan y que el tope es por periodo", () => {
    expect(cappedPaymentText(4, 2)).toBe("Se pagan 2 de 4 (tope de 2 por periodo)");
  });
});
