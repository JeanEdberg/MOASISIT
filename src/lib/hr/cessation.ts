/**
 * Cese y reincorporación de un colaborador.
 *
 * Módulo PURO (sin React ni base de datos). El cese cierra el vínculo: marca la
 * ficha como cesada, bloquea su acceso y guarda un registro en el histórico.
 * La reincorporación abre un periodo nuevo (fecha de ingreso nueva) sin borrar
 * el histórico, para conservar la trazabilidad de fin de contrato y nuevo
 * inicio.
 */

import { todayIso } from "@/lib/hr/format";
import type { CessationRecord, Employee } from "@/lib/hr/types";

/** Motivos de cese frecuentes, para el selector del formulario. */
export const CESSATION_REASONS = [
  "Renuncia voluntaria",
  "Fin de contrato",
  "Despido justificado",
  "Mutuo disenso",
  "Jubilación",
  "Fallecimiento",
  "Otro",
] as const;

export type CessationReason = (typeof CESSATION_REASONS)[number];

export type CessationInput = {
  /** Fecha de cese (ISO). Si falta, se usa hoy. */
  endDate?: string;
  reason?: string;
  /** Fecha en que se registra (ISO). Por defecto, hoy. */
  registeredAt?: string;
};

/** Histórico de ceses del colaborador (nunca undefined). */
export function cessationsOf(emp: Pick<Employee, "cessations">): CessationRecord[] {
  return emp.cessations ?? [];
}

/**
 * Parche para cesar a un colaborador: marca el estado, fija la fecha de fin y
 * agrega el registro al histórico. No toca `hireDate`, que se conserva como el
 * inicio del periodo vigente.
 */
export function ceaseEmployee(emp: Employee, input: CessationInput = {}): Partial<Employee> {
  const endDate = (input.endDate?.trim() || emp.endDate || todayIso()).slice(0, 10);
  const record: CessationRecord = {
    endDate,
    reason: (input.reason ?? "Fin de contrato").trim(),
    registeredAt: (input.registeredAt ?? todayIso()).slice(0, 10),
    hireDate: emp.hireDate.slice(0, 10),
  };
  return {
    status: "cesado",
    endDate,
    cessations: [...cessationsOf(emp), record],
  };
}

export type RehireInput = {
  /** Nueva fecha de ingreso (ISO). Si falta, se usa hoy. */
  hireDate?: string;
};

/**
 * Parche para reincorporar a un colaborador: lo reactiva con una fecha de
 * ingreso nueva y limpia la fecha de fin del periodo anterior. El histórico de
 * ceses se conserva íntegro.
 */
export function rehireEmployee(emp: Employee, input: RehireInput = {}): Partial<Employee> {
  const hireDate = (input.hireDate ?? todayIso()).slice(0, 10);
  return {
    status: "activo",
    hireDate,
    endDate: null,
    // Los días gozados del vínculo anterior quedaron liquidados al cese: el
    // periodo nuevo arranca sin historial de vacaciones.
    vacationHistory: 0,
  };
}

/** ¿El colaborador tiene ceses previos (es una reincorporación)? */
export function isRehire(emp: Pick<Employee, "cessations" | "status">): boolean {
  return cessationsOf(emp).length > 0;
}

/**
 * Datos del último cese del colaborador, provenga del histórico o de la propia
 * ficha. La fecha de fin de la ficha ("Fin de contrato", vacía si no hay cese)
 * también marca un cese: el formulario la guarda sin crear registro en
 * `cessations` ni cambiar el estado. Sin este respaldo, la liquidación de ese
 * cese no se mostraba y no se podía registrar su pago, dejando los beneficios
 * ya cancelados dentro de la planilla y del consolidado.
 */
export function lastCessationOf(
  emp: Pick<Employee, "cessations" | "endDate" | "hireDate" | "status">,
): { endDate: string; hireDate: string } | null {
  const last = cessationsOf(emp).at(-1);
  if (last) return { endDate: last.endDate.slice(0, 10), hireDate: (last.hireDate ?? emp.hireDate).slice(0, 10) };
  if (emp.endDate) return { endDate: emp.endDate.slice(0, 10), hireDate: emp.hireDate.slice(0, 10) };
  return null;
}

/**
 * Fecha de fin del vínculo vigente, para el motor de cálculo (ISO) o null si la
 * persona sigue activa.
 *
 * La ficha manda; si su fecha de fin quedó vacía pero hay un cese en el
 * histórico, ese cese cierra el período. Sin este respaldo, un colaborador
 * cesado al que se le borró "Fin de contrato" se calculaba como si siguiera
 * trabajando: seguía apareciendo en la planilla y en el consolidado de
 * gratificaciones y CTS de todos los períodos siguientes.
 *
 * Solo aplica al cese que cierra el vínculo vigente: un reincorporado conserva
 * el histórico de ceses anteriores y su fecha de ingreso nueva es posterior, así
 * que ese cese no debe recortar el período nuevo.
 */
export function effectiveEndDateOf(
  emp: Pick<Employee, "cessations" | "endDate" | "hireDate" | "status">,
): string | null {
  if (emp.endDate) return emp.endDate.slice(0, 10);
  if (emp.status !== "cesado") return null;
  const last = cessationsOf(emp).at(-1);
  if (!last) return null;
  const end = last.endDate.slice(0, 10);
  return end >= emp.hireDate.slice(0, 10) ? end : null;
}
