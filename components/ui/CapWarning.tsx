"use client";

import type { WheelEvent } from "react";
import { isSuspiciousCap, SUSPICIOUS_CAP_MESSAGE } from "@/lib/commission";

/**
 * onWheel para <input type="number">: con el foco puesto, la rueda del ratón
 * cambia el valor sin que se note (así quedó un tope en 2 en vez de 5).
 * Quitar el foco cancela ese comportamiento.
 */
export function blurOnWheel(e: WheelEvent<HTMLInputElement>) {
  e.currentTarget.blur();
}

/**
 * Aviso visible (no bloquea el guardado) cuando el tope de reseñas
 * bonificables es 0 o menor que el objetivo mensual.
 */
export function CapWarning({
  cap,
  goal,
}: {
  cap: string | number | null | undefined;
  goal: string | number | null | undefined;
}) {
  if (!isSuspiciousCap(cap, goal)) return null;
  return (
    <div
      role="alert"
      style={{
        marginTop: 6,
        padding: "6px 10px",
        borderRadius: 6,
        fontSize: 12.5,
        lineHeight: 1.4,
        background: "var(--warn-bg, #fff4e0)",
        color: "var(--warn, #8a5300)",
        border: "1px solid var(--warn-border, #f0c36d)",
      }}
    >
      {SUSPICIOUS_CAP_MESSAGE}
    </div>
  );
}
