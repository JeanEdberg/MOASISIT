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
 *
 * `effectiveStartIso` es el inicio efectivo del mismo período. Cuando se indica,
 * también cuenta como pagado el período en cuyo transcurso cayó la fecha del
 * pago: esa liquidación ya cubrió la parte devengada hasta el cese y recalcular
 * el período completo lo pagaría dos veces (pasa si la fecha de fin de la ficha
 * se corrige después de registrar el pago). La comparación es estricta para no
 * cancelar un período nuevo que empieza el mismo día del pago —una
 * reincorporación—, que sí debe calcularse.
 */
export function benefitAlreadyPaid(
  emp: Pick<Employee, "liquidations">,
  concept: LiquidationConcept,
  effectiveEndIso: string,
  effectiveStartIso?: string,
): boolean {
  const end = effectiveEndIso.slice(0, 10);
  const start = effectiveStartIso?.slice(0, 10);
  return liquidationPaymentsOf(emp).some((payment) => {
    if (!payment.concepts.includes(concept)) return false;
    const paid = payment.asOf.slice(0, 10);
    return paid >= end || (start !== undefined && paid > start);
  });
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
