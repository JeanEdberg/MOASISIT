import type { Attendance, AttendanceKind } from "./types";

export type MarkAction = "entrada" | "salida";

/**
 * Construye la marca del día a partir de la que ya existe. Ingreso y salida son
 * marcas independientes: registrar la salida conserva la hora de ingreso y no
 * rellena la salida con una hora supuesta.
 */
export function buildMark(
  employeeId: string,
  companyId: string,
  date: string,
  kind: AttendanceKind,
  action: MarkAction,
  time: string,
  previous?: Pick<Attendance, "checkIn" | "checkOut">,
): Attendance {
  const checkIn = action === "entrada" ? time : (previous?.checkIn ?? "");
  const checkOut = action === "salida" ? time : (previous?.checkOut ?? "");

  return {
    id: `${employeeId}-${date}`,
    employeeId,
    companyId,
    date,
    kind,
    checkIn,
    checkOut,
    extra25: 0,
    extra35: 0,
  };
}

/**
 * Motivo por el que no se puede marcar, o null si la marca es válida. Evita
 * duplicar el ingreso, la salida, o marcar la salida sin haber ingresado.
 */
export function markBlockedReason(
  action: MarkAction,
  previous?: Pick<Attendance, "checkIn" | "checkOut">,
): string | null {
  if (action === "entrada" && previous?.checkIn) {
    return `Ya registraste tu ingreso hoy a las ${previous.checkIn}.`;
  }
  if (action === "salida" && !previous?.checkIn) {
    return "Primero marca tu ingreso del día.";
  }
  if (action === "salida" && previous?.checkOut) {
    return `Ya registraste tu salida hoy a las ${previous.checkOut}.`;
  }
  return null;
}
