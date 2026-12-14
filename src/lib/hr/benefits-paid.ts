/**
 * Beneficios sociales ya cancelados en una liquidación al cese.
 *
 * Módulo PURO (sin React ni base de datos) para que lo usen tanto el motor de
 * cálculo (`calc.ts`) como la liquidación (`liquidacion.ts`) sin importarse
 * entre sí.
 *
 * Al registrar el pago de la liquidación, los beneficios devengados hasta el
 * cese quedan cancelados: un colaborador cesado deja de aparecer en la planilla
 * y en el consolidado de beneficios. El criterio compara el fin EFECTIVO del
 * período de cada beneficio (ya recortado por la fecha de cese) con la fecha de
 * cese del pago. Así, si la persona se reincorpora, los períodos nuevos
 * terminan después de ese cese y se siguen calculando.
 */

import type { Employee, LiquidationConcept, LiquidationPayment } from "@/lib/hr/types";

/** Pagos de liquidación registrados en la ficha (nunca undefined). */
export function liquidationPaymentsOf(emp: Pick<Employee, "liquidations">): LiquidationPayment[] {
  return emp.liquidations ?? [];
}

/** ¿La ficha tiene algún pago de liquidación registrado? */
export function hasLiquidationPayment(emp: Pick<Employee, "liquidations">): boolean {
  return liquidationPaymentsOf(emp).length > 0;
}

/**
 * ¿El beneficio terminó en un período ya cancelado por una liquidación?
 *
 * `effectiveEndIso` es el fin efectivo del período del beneficio: el cierre del
 * semestre o del depósito, recortado por la fecha de cese cuando la persona
 * cesó antes. Si ese fin no pasa de la fecha de cese de un pago registrado, el
 * beneficio ya se pagó en la liquidación.
 */
export function benefitAlreadyPaid(
  emp: Pick<Employee, "liquidations">,
  concept: LiquidationConcept,
  effectiveEndIso: string,
): boolean {
  const end = effectiveEndIso.slice(0, 10);
  return liquidationPaymentsOf(emp).some(
    (payment) => payment.concepts.includes(concept) && payment.asOf.slice(0, 10) >= end,
  );
}

/**
 * Fecha del último cese cuya liquidación incluyó vacaciones (ISO), o null.
 *
 * El saldo de vacaciones ganado hasta esa fecha ya se pagó, así que se
 * descuenta para no liquidarlo dos veces.
 */
export function vacationPaidThrough(emp: Pick<Employee, "liquidations">): string | null {
  const dates = liquidationPaymentsOf(emp)
    .filter((p) => p.concepts.includes("vacaciones"))
    .map((p) => p.asOf.slice(0, 10));
  if (dates.length === 0) return null;
  return dates.sort().at(-1) ?? null;
}
