/**
 * Reglas de jornada de INMOA (08:00–17:00).
 *
 * Módulo PURO, compartido por el reducer de marcaciones (`actions.ts`), el
 * cálculo de adicionales (`additionals.ts`) y las vistas de asistencia, para que
 * las tres no puedan discrepar de la misma regla.
 *
 * Horas extra (D.S. 007-2002-TR, art. 9: las dos primeras horas del día van al
 * 25% y las siguientes al 35%):
 * - Ingreso: cuenta como extra lo trabajado antes de las 07:00. Entrar entre
 *   07:00 y 08:00 es parte del margen normal de llegada.
 * - Salida: cuenta como extra lo trabajado después de las 17:00.
 *
 * Tardanza: se cuenta desde las 08:00, con 15 minutos de tolerancia. Entrar
 * hasta las 08:15 no es tardanza; a partir de ahí se descuentan los minutos
 * transcurridos desde las 08:00 (no desde las 08:15).
 */

/** Inicio de la jornada ordinaria (08:00). */
export const SHIFT_START_MIN = 8 * 60;
/** Fin de la jornada ordinaria (17:00). */
export const SHIFT_END_MIN = 17 * 60;
/** Tolerancia de ingreso: hasta las 08:15 no hay tardanza. */
export const ARRIVAL_TOLERANCE_MIN = 15;
/** Ingreso anterior a esta hora (07:00) cuenta como hora extra. */
export const EXTRA_IN_BEFORE_MIN = 7 * 60;
/** Salida posterior al fin de jornada (17:00) cuenta como hora extra. */
export const EXTRA_OUT_AFTER_MIN = SHIFT_END_MIN;

/** Convierte "HH:MM" a minutos desde medianoche; null si no es una hora válida. */
export function minutesOf(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm ?? ""));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (Number.isNaN(h) || Number.isNaN(min)) return null;
  return h * 60 + min;
}

/** ¿La hora de ingreso califica para hora extra (antes de las 07:00)? */
export function isEarlyArrival(checkIn: string): boolean {
  const inMin = minutesOf(checkIn);
  return inMin !== null && inMin < EXTRA_IN_BEFORE_MIN;
}

/** ¿La hora de salida califica para hora extra (después de las 17:00)? */
export function isLateDeparture(checkOut: string): boolean {
  const outMin = minutesOf(checkOut);
  return outMin !== null && outMin > EXTRA_OUT_AFTER_MIN;
}

/**
 * ¿La hora de ingreso configura tardanza? Se tolera hasta las 08:15.
 */
export function isLateArrival(checkIn: string): boolean {
  const inMin = minutesOf(checkIn);
  return inMin !== null && inMin > SHIFT_START_MIN + ARRIVAL_TOLERANCE_MIN;
}

/**
 * Minutos de tardanza de una marcación: se cuentan desde las 08:00 y solo si el
 * ingreso superó la tolerancia. Devuelve 0 si llegó a tiempo o no hay hora.
 */
export function lateMinutesOf(checkIn: string): number {
  if (!isLateArrival(checkIn)) return 0;
  const inMin = minutesOf(checkIn);
  return inMin === null ? 0 : inMin - SHIFT_START_MIN;
}

/**
 * Horas extra de una marcación, separadas por tramo. El tramo de ingreso suma
 * lo trabajado antes de las 07:00; el de salida, lo posterior a las 17:00. La
 * primera hora extra del día va al 25% y las siguientes al 35%, sin importar de
 * qué tramo provengan.
 *
 * Cada tramo se recorta a la presencia real: solo cuenta el tiempo que la
 * persona efectivamente estuvo marcada dentro de la ventana. Sin ese recorte,
 * entrar a las 17:59 y salir a las 18:00 acreditaba 45 minutos extra por un
 * minuto trabajado.
 */
export function overtimeHoursOf(checkIn: string, checkOut: string): { early: number; late: number; total: number } {
  const inMin = minutesOf(checkIn);
  const outMin = minutesOf(checkOut);
  // Sin ambas horas, o con la salida antes del ingreso, no hay jornada que medir.
  if (inMin === null || outMin === null || outMin < inMin) return { early: 0, late: 0, total: 0 };

  const earlyEnd = Math.min(EXTRA_IN_BEFORE_MIN, outMin);
  const early = earlyEnd > inMin ? (earlyEnd - inMin) / 60 : 0;

  const lateStart = Math.max(EXTRA_OUT_AFTER_MIN, inMin);
  const late = outMin > lateStart ? (outMin - lateStart) / 60 : 0;

  return { early, late, total: early + late };
}
