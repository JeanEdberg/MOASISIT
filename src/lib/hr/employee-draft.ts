/**
 * Borrador de la ficha del colaborador y validación previa al guardado.
 *
 * Módulo PURO (sin React), separado del formulario para poder probarlo sin
 * montar la interfaz.
 */

import type { Employee } from "@/lib/hr/types";

export type EmployeeDraft = Omit<Employee, "id" | "code" | "vacationHistory"> & {
  vacationHistory: number;
};

export function draftFromEmployee(e: Employee): EmployeeDraft {
  const { id: _id, code: _code, ...rest } = e;
  return rest;
}

/**
 * Campos de la ficha que edita el formulario.
 *
 * El borrador arranca de una copia completa del colaborador, así que guardarlo
 * entero reescribía datos que se gestionan en otros flujos: registrar un pago de
 * liquidación o anular uno y luego guardar la ficha desde un borrador abierto
 * antes borraba ese pago, y el cesado volvía al consolidado. Guardar solo lo que
 * el formulario muestra evita ese cruce.
 */
const FORM_FIELDS = [
  "companyId",
  "names",
  "paternal",
  "maternal",
  "dni",
  "email",
  "phone",
  "birthDate",
  "sex",
  "nationality",
  "address",
  "ubigeo",
  "educationLevel",
  "occupation",
  "dependents",
  "hireDate",
  "endDate",
  "status",
  "areaId",
  "position",
  "managerId",
  "contract",
  "regime",
  "salary",
  "salaryHistory",
  "familyAllowance",
  "fifthCategory",
  "sextoGratificacion",
  "pension",
  "cuspp",
  "healthInsurance",
  "healthHistory",
  "epsInsurerId",
  "sctrInsurerId",
  "vidaLeyInsurerId",
  "workMode",
  "salaryBank",
  "salaryAccount",
  "ctsBank",
  "ctsAccount",
  "children",
  "vacationHistory",
] as const satisfies readonly (keyof EmployeeDraft)[];

/**
 * Cambios que viajan al guardar la ficha: solo los campos del formulario.
 * Quedan fuera los que gestionan otros flujos (adjuntos, boletas, histórico de
 * ceses y pagos de liquidación).
 */
export function patchFromDraft(d: EmployeeDraft): Partial<Employee> {
  const patch: Record<string, unknown> = {};
  for (const key of FORM_FIELDS) patch[key] = d[key];
  return patch as Partial<Employee>;
}

export function validateDraft(d: EmployeeDraft): string | null {
  if (!d.names.trim() || !d.paternal.trim()) return "Indica nombres y apellido paterno.";
  if (!/^\d{8}$/.test(d.dni)) return "El DNI debe tener 8 dígitos.";
  if (!d.position.trim()) return "Indica el cargo.";
  if (!d.areaId) return "Elige un área.";
  if (!Number.isFinite(d.salary) || d.salary < 0) return "El sueldo no es válido.";
  for (const c of d.salaryHistory ?? []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.from)) return "Hay un cambio de sueldo sin fecha válida.";
    if (!Number.isFinite(c.salary) || c.salary < 0) return "Hay un cambio de sueldo con monto inválido.";
  }
  for (const c of d.healthHistory ?? []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.from)) return "Hay un cambio de cobertura sin fecha válida.";
    if (c.healthInsurance === "eps" && !c.epsInsurerId) return "Elige la EPS de un cambio de cobertura.";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.hireDate)) return "La fecha de ingreso no es válida.";
  if (d.contract === "plazo_fijo" && !d.endDate) return "Indica la fecha de fin para el contrato a plazo fijo.";
  // Un cesado sin fecha de fin no cierra ningún período: el motor lo seguiría
  // calculando en la planilla y en el consolidado de todos los meses siguientes.
  if (d.status === "cesado" && !d.endDate) return "Indica la fecha de cese del colaborador.";
  if (d.endDate && d.endDate < d.hireDate) return "La fecha de fin no puede ser anterior al ingreso.";
  if (d.healthInsurance === "eps" && !d.epsInsurerId) return "Elige la EPS del colaborador.";
  const esAfp = d.pension !== "onp" && d.pension !== "ninguno";
  if (esAfp && !(d.cuspp ?? "").trim()) return "Indica el CUSPP del colaborador (lo entrega su AFP).";
  return null;
}
