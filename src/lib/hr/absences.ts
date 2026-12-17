/**
 * Ausencias por período a partir de la asistencia registrada día por día.
 *
 * La planilla se calcula con lo que realmente pasó, no con una suposición de
 * mes completo: cada día laborable sin marca (o marcado como falta) descuenta,
 * y se vuelve a calcular con cada marcación. Los domingos y feriados no son
 * días laborables: si se trabajan, se pagan aparte en Adicionales.
 *
 * La ventana de evaluación es la del registro en uso, para no descontar días
 * anteriores a que la empresa empezara a marcar:
 * - inicio: el mayor entre el día 1 del mes, la fecha de ingreso y la primera
 *   marca de la empresa;
 * - fin: el menor entre el último día del mes, la fecha de cese, el día de ayer
 *   (un día se juzga recién cuando terminó) y la última marca de la empresa.
 * Así un mes en que nadie usó la app no genera faltas inventadas, y un
 * colaborador que no marcó nada mientras el resto sí, sí las genera.
 *
 * Módulo PURO (sin React ni base de datos), para poder probarlo sin servidor.
 */

import { effectiveEndDateOf } from "@/lib/hr/cessation";
import { isoDay, parseDay, todayIso } from "@/lib/hr/format";
import { isRestDay } from "@/lib/hr/holidays";
import type { Attendance, AttendanceWindow, Employee, TimeRequest } from "@/lib/hr/types";

/** Marcas que acreditan el día trabajado. */
const WORKED_KINDS = new Set<Attendance["kind"]>(["presente", "tardanza", "remoto"]);

/** Marcas que justifican la ausencia (no descuentan). */
const JUSTIFIED_KINDS = new Set<Attendance["kind"]>(["vacaciones", "licencia", "descanso"]);

export type AbsenceDay = {
  date: string;
  /** `sin-marca`: nunca fichó. `falta`: RR.HH. lo registró como falta. */
  reason: "sin-marca" | "falta";
};

export type AbsenceReport = {
  /** Días laborables dentro de la ventana evaluada. */
  evaluated: number;
  /** Días trabajados (presente, tardanza o remoto). */
  worked: number;
  /** Días justificados (vacaciones, licencia, descanso o permiso aprobado). */
  justified: number;
  /** Días sin justificar: descuentan en la planilla. */
  unjustified: AbsenceDay[];
};

const EMPTY: AbsenceReport = { evaluated: 0, worked: 0, justified: 0, unjustified: [] };

/** Día anterior a una fecha ISO. */
export function dayBefore(isoDate: string): string {
  const d = parseDay(isoDate);
  return isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
}

/** Todos los días `YYYY-MM-DD` entre dos fechas, inclusive. */
export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  const last = parseDay(end);
  for (
    let d = parseDay(start);
    d <= last;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  ) {
    out.push(isoDay(d));
  }
  return out;
}

/** Primer y último día del período `YYYY-MM`. */
export function periodBounds(period: string): { start: string; end: string } {
  const [y, m] = period.split("-").map(Number);
  const lastDay = new Date(y, m ?? 1, 0).getDate();
  return { start: `${period}-01`, end: `${period}-${String(lastDay).padStart(2, "0")}` };
}

/** Días laborables del período: de lunes a sábado, sin domingos ni feriados. */
export function workingDaysOf(period: string): string[] {
  const { start, end } = periodBounds(period);
  return eachDay(start, end).filter((d) => !isRestDay(d));
}

/** Primera y última marca de un conjunto (ventana en la que la app estuvo en uso). */
export function marksWindow(attendance: Attendance[]): AttendanceWindow {
  return attendance.reduce<AttendanceWindow>(
    (acc, a) => ({
      since: acc.since === null || a.date < acc.since ? a.date : acc.since,
      until: acc.until === null || a.date > acc.until ? a.date : acc.until,
    }),
    { since: null, until: null },
  );
}

/**
 * ¿Hay una solicitud aprobada que cubra esa fecha?
 *
 * Es la fuente única de verdad para "ese día ya no descuenta": la usan tanto
 * la planilla como los contadores de asistencia, para que RR.HH. y el
 * colaborador nunca vean cifras distintas.
 */
export function isJustifiedByRequest(
  requests: TimeRequest[],
  employeeId: string,
  date: string,
): boolean {
  return requests.some(
    (r) =>
      r.employeeId === employeeId && r.status === "aprobada" && r.start <= date && date <= r.end,
  );
}

/** Fechas `YYYY-MM-DD` cubiertas por solicitudes aprobadas de un colaborador. */
export function approvedDatesOf(requests: TimeRequest[], employeeId: string): Set<string> {
  const dates = new Set<string>();
  for (const r of requests) {
    if (r.employeeId !== employeeId || r.status !== "aprobada") continue;
    for (const date of eachDay(r.start.slice(0, 10), r.end.slice(0, 10))) dates.add(date);
  }
  return dates;
}

/**
 * Reporte de ausencias de un colaborador en un período.
 *
 * `attendance` debe venir acotada a la empresa (o al equipo) del colaborador:
 * de ahí sale la ventana del registro en uso.
 */
export function absencesOf(
  emp: Employee,
  period: string,
  attendance: Attendance[],
  requests: TimeRequest[] = [],
  options: { today?: string; window?: AttendanceWindow } = {},
): AbsenceReport {
  const today = options.today ?? todayIso();
  const { start: periodStart, end: periodEnd } = periodBounds(period);

  // La ventana es la de la EMPRESA: la vista del colaborador recibe solo sus
  // propias marcas, así que sin este dato calcularía distinto que RR.HH. y vería
  // una boleta que no coincide con la que liquida la empresa.
  const window = options.window ?? marksWindow(attendance);
  if (!window.since || !window.until || window.since > periodEnd) return EMPTY;

  const hire = emp.hireDate || periodStart;
  const exit = effectiveEndDateOf(emp) || periodEnd;
  const yesterday = dayBefore(today);

  const start = [periodStart, hire, window.since].sort().at(-1)!;
  const end = [periodEnd, exit, yesterday, window.until].sort()[0]!;
  if (end < start) return EMPTY;

  const byDate = new Map(attendance.filter((a) => a.employeeId === emp.id).map((a) => [a.date, a]));

  let worked = 0;
  let justified = 0;
  const unjustified: AbsenceDay[] = [];

  for (const date of eachDay(start, end)) {
    if (isRestDay(date)) continue;
    const mark = byDate.get(date);
    // La justificación aprobada manda sobre la marca: si RR.HH. aprobó el
    // descanso, la falta registrada deja de descontar aunque la marca siga ahí.
    const approved = isJustifiedByRequest(requests, emp.id, date);
    if (mark) {
      if (WORKED_KINDS.has(mark.kind)) worked += 1;
      else if (JUSTIFIED_KINDS.has(mark.kind) || approved) justified += 1;
      else if (mark.kind === "falta") unjustified.push({ date, reason: "falta" });
      continue;
    }
    if (approved) justified += 1;
    else unjustified.push({ date, reason: "sin-marca" });
  }

  return { evaluated: worked + justified + unjustified.length, worked, justified, unjustified };
}
