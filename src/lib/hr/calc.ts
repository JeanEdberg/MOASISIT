import { addMonths, differenceInCalendarDays, differenceInMonths } from "date-fns";
import { absencesOf, marksWindow, type AbsenceDay } from "@/lib/hr/absences";
import { benefitAlreadyPaid, vacationPaidThrough } from "@/lib/hr/benefits-paid";
import { effectiveEndDateOf } from "@/lib/hr/cessation";
import { fifthCategoryParamsOf, projectFifthCategory } from "@/lib/hr/fifth";
import { todayIso, inclusiveDays, parseDay, round2, fullName } from "@/lib/hr/format";
import { benefitShare, employeeRegimeFor, gratificationsPerYear, gratuityBonusRate, normalizeCompanyRegime } from "@/lib/hr/regime";
import { healthForDate, healthForPeriod } from "@/lib/hr/health";
import { rmvForDate, rmvForPeriod } from "@/lib/hr/rmv";
import { salaryForDate, salaryForPeriod } from "@/lib/hr/salary";
import { uitForPeriod } from "@/lib/hr/uit";
import type {
  Attendance,
  AttendanceWindow,
  Company,
  Employee,
  FullMonthOverride,
  PayLine,
  Payslip,
  Regime,
  TimeRequest,
} from "@/lib/hr/types";

/** Cálculo referencial de planilla peruana bajo D. Leg. 650 y Ley 27735. */

/**
 * Régimen efectivo del colaborador para el cálculo. La empresa manda: la MYPE de
 * control tributario se calcula como régimen general, y si el colaborador quedó
 * con un régimen distinto al de su empresa (por ejemplo, migrado), se usa el de
 * la empresa para no aplicar un beneficio que no corresponde.
 */
export function effectiveRegime(company: Company, emp: Employee): Regime {
  const companyRegime = normalizeCompanyRegime(company.regime);
  // Prácticas es una condición del colaborador, no de la empresa.
  if (emp.regime === "practicante") return "practicante";
  return employeeRegimeFor(companyRegime);
}

/** Resuelve una aseguradora vigente de la empresa por su id (null si no aplica). */
export function activeInsurer(company: Company, insurerId: string | null | undefined) {
  if (!insurerId) return null;
  const found = company.insurers?.find((i) => i.id === insurerId && i.active);
  return found ?? null;
}

export function payFactor(emp: Employee, period: string): number {
  const [y, m] = period.split("-").map(Number);
  const start = new Date(y, (m ?? 1) - 1, 1);
  const end = new Date(y, m ?? 1, 0);
  const hire = parseDay(emp.hireDate);
  const endIso = effectiveEndDateOf(emp);
  const exit = endIso ? parseDay(endIso) : null;
  if (emp.status === "cesado" && exit && exit < start) return 0;
  const from = hire > start ? hire : start;
  const to = exit && exit < end ? exit : end;
  if (to < from) return 0;
  if (from.getTime() === start.getTime() && to.getTime() === end.getTime()) return 1;
  const days = differenceInCalendarDays(to, from) + 1;
  return Math.min(1, days / 30);
}

function monthIndex(period: string): number {
  return Number(period.slice(5, 7));
}

/**
 * Cómputo legal de meses comerciales y días computables según D. Leg. 650.
 * Cada mes calendario completo laborado equivale a 1 mes comercial (30 días).
 */
export function getCommercialMonthsAndDays(from: Date, to: Date): { months: number; days: number } {
  if (to < from) return { months: 0, days: 0 };
  let months = 0;
  let days = 0;

  const cur = new Date(from.getFullYear(), from.getMonth(), 1);
  const endLimit = new Date(to.getFullYear(), to.getMonth(), 1);

  while (cur <= endLimit) {
    const dim = new Date(cur.getFullYear(), cur.getMonth() + 1, 0).getDate();
    const mStart = new Date(cur.getFullYear(), cur.getMonth(), 1);
    const mEnd = new Date(cur.getFullYear(), cur.getMonth(), dim);

    const effStart = from > mStart ? from : mStart;
    const effEnd = to < mEnd ? to : mEnd;
    const daysWorked = differenceInCalendarDays(effEnd, effStart) + 1;

    if (daysWorked >= dim || (effStart.getDate() === 1 && effEnd.getDate() === dim)) {
      months++;
    } else {
      days += daysWorked;
    }
    cur.setMonth(cur.getMonth() + 1);
  }

  return { months, days };
}

/**
 * 1/6 de la gratificación que se incluye en la remuneración computable de la
 * CTS. Se toma el valor que RR.HH. registró (el que se pagó realmente) o, si
 * falta, se estima como la sexta parte de sueldo + asignación familiar con la
 * bonificación extraordinaria (9% EsSalud / 6.75% EPS) que acompaña a la
 * gratificación (Ley 29351 / 30334). La cobertura de salud es la vigente a la
 * fecha del cierre del semestre cuya gratificación alimenta el sexto.
 */
export function sixthOfGratuity(emp: Employee, ordinary: number, asOf: string = todayIso()): number {
  // Si esa gratificación ya se pagó en la liquidación, no alimenta el 1/6.
  const endOfLink = effectiveEndDateOf(emp);
  const effectiveEnd = endOfLink && endOfLink < asOf.slice(0, 10) ? endOfLink : asOf;
  if (benefitAlreadyPaid(emp, "gratificacion", effectiveEnd)) return 0;
  if (emp.sextoGratificacion != null) return round2(emp.sextoGratificacion);
  const rate = gratuityBonusRate(healthForDate(emp, asOf).healthInsurance);
  return round2((ordinary * (1 + rate)) / 6);
}

/** Asignación familiar: 10% de la RMV vigente (Ley 25129). */
function familyAllowanceFor(emp: Employee, rmv: number): number {
  return emp.familyAllowance ? rmv * 0.1 : 0;
}

/**
 * Remuneración computable (sueldo + asignación familiar) vigente al cierre de un
 * período. El sueldo sale del histórico de remuneraciones y la asignación
 * familiar, de la RMV vigente a esa fecha. Si el colaborador cesó antes del
 * cierre, se usa la remuneración a la fecha de cese.
 */
function computableAt(emp: Employee, closeIso: string): number {
  const endIso = effectiveEndDateOf(emp);
  const day = endIso && endIso < closeIso ? endIso : closeIso;
  return salaryForDate(emp, day) + familyAllowanceFor(emp, rmvForDate(day));
}

/** Fecha de cierre del semestre cuya gratificación alimenta el 1/6 de la CTS. */
function gratuityCloseIso(year: number, which: "may" | "nov"): string {
  return which === "nov" ? `${year}-06-30` : `${year - 1}-12-31`;
}

export function ctsSemester(
  emp: Employee,
  company: Company,
  year: number,
  which: "may" | "nov",
): number {
  const regime = effectiveRegime(company, emp);
  if (regime === "practicante" || regime === "micro") return 0;
  const closeIso = which === "nov" ? `${year}-10-31` : `${year}-04-30`;
  const start = which === "nov" ? parseDay(`${year}-05-01`) : parseDay(`${year - 1}-11-01`);
  const end = parseDay(closeIso);
  const hire = parseDay(emp.hireDate);
  const endOfLink = effectiveEndDateOf(emp);
  const exit = endOfLink ? parseDay(endOfLink) : null;
  const from = hire > start ? hire : start;
  const to = exit && exit < end ? exit : end;
  // Si la liquidación al cese ya pagó esta CTS, no se vuelve a calcular.
  const ctsFrom = from.toISOString().slice(0, 10);
  const ctsTo = to.toISOString().slice(0, 10);
  if (benefitAlreadyPaid(emp, "cts", ctsTo, ctsFrom)) return 0;

  const { months, days } = getCommercialMonthsAndDays(from, to);
  if (months === 0 && days === 0) return 0;

  // Remuneración computable: sueldo + AF vigentes al cierre del semestre.
  const ordinary = computableAt(emp, closeIso);

  // Validación de percepción de gratificación en el semestre anterior (para el sexto de CTS)
  let percibeSextoGratifi = true;
  if (which === "nov") {
    const limiteGratiJulio = parseDay(`${year}-07-01`);
    if (hire >= limiteGratiJulio) percibeSextoGratifi = false;
  } else {
    const limiteGratiNavidad = parseDay(`${year - 1}-12-01`);
    if (hire >= limiteGratiNavidad) percibeSextoGratifi = false;
  }

  // 1/6 de la gratificación percibida, calculada con la remuneración vigente al
  // cierre del semestre anterior (no la de hoy, que pudo subir). La bonificación
  // usa la cobertura de salud vigente a ese cierre.
  const sextoClose = gratuityCloseIso(year, which);
  const sextoGratificacion = percibeSextoGratifi
    ? sixthOfGratuity(emp, computableAt(emp, sextoClose), sextoClose)
    : 0;

  const computable = ordinary + sextoGratificacion;
  const share = benefitShare(normalizeCompanyRegime(company.regime));

  const montoMeses = computable * (months / 12);
  const montoDias = computable * (days / 360);

  return round2((montoMeses + montoDias) * share);
}

// Cálculo de Gratificación: Estrictamente por meses completos calendario (Ley 27735)
export function gratuityAmount(
  emp: Employee,
  company: Company,
  year: number,
  which: "julio" | "navidad",
): { grat: number; bonif: number } {
  const regime = effectiveRegime(company, emp);
  if (regime === "practicante" || regime === "micro") return { grat: 0, bonif: 0 };

  const start = which === "julio" ? parseDay(`${year}-01-01`) : parseDay(`${year}-07-01`);
  const closeIso = which === "julio" ? `${year}-06-30` : `${year}-12-31`;
  const end = parseDay(closeIso);
  const hire = parseDay(emp.hireDate);
  const endOfLink = effectiveEndDateOf(emp);
  const exit = endOfLink ? parseDay(endOfLink) : null;
  const from = hire > start ? hire : start;
  const to = exit && exit < end ? exit : end;
  // Si la liquidación al cese ya pagó esta gratificación, no se vuelve a calcular.
  const periodFrom = from.toISOString().slice(0, 10);
  const periodTo = to.toISOString().slice(0, 10);
  if (benefitAlreadyPaid(emp, "gratificacion", periodTo, periodFrom)) return { grat: 0, bonif: 0 };

  if (to < from) return { grat: 0, bonif: 0 };

  const { months } = getCommercialMonthsAndDays(from, to);
  const monthsWorked = Math.min(6, months);
  if (monthsWorked <= 0) return { grat: 0, bonif: 0 };

  // Remuneración computable: sueldo + AF vigentes al cierre del semestre.
  const baseMonthly = computableAt(emp, closeIso);
  const share = benefitShare(normalizeCompanyRegime(company.regime));

  const rawGrat = (baseMonthly * (monthsWorked / 6)) * share;
  const grat = round2(rawGrat);
  // Bonificación extraordinaria (Ley 29351 / 30334): 9% con EsSalud, 6.75% con
  // EPS. La cobertura es la vigente al cierre del semestre de esta gratificación.
  const rate = gratuityBonusRate(healthForDate(emp, closeIso).healthInsurance);
  const bonif = round2(grat * rate);

  return { grat, bonif };
}

// ----------------------------------------------------------------------
// CONSOLIDADO MASIVO DE BENEFICIOS SOCIALES POR EMPRESA
// ----------------------------------------------------------------------
export interface ConsolidadoBeneficioItem {
  dni: string;
  nombre: string;
  name: string;
  regimen: string;
  fechaIngreso: string;
  sueldoComputable: number;
  detalleCalculo: string;
  totalPagar: number;
  salaryBank?: string;
  salaryAccount?: string;
  ctsBank?: string;
  ctsAccount?: string;
}

export function calcularConsolidadoMasivo(
  employees: Employee[],
  company: Company,
  tipo: "cts-may" | "cts-nov" | "grati-julio" | "grati-navidad",
  year: number
): ConsolidadoBeneficioItem[] {
  return employees.map((emp) => {
    let monto = 0;
    let detalle = "";
    // Remuneración computable vigente al cierre del período calculado.
    const closeIso =
      tipo === "cts-nov" ? `${year}-10-31`
      : tipo === "cts-may" ? `${year}-04-30`
      : tipo === "grati-julio" ? `${year}-06-30`
      : `${year}-12-31`;
    const ordinary = computableAt(emp, closeIso);

    if (tipo === "cts-may" || tipo === "cts-nov") {
      const which = tipo === "cts-nov" ? "nov" : "may";
      monto = ctsSemester(emp, company, year, which);
      const hire = parseDay(emp.hireDate);
      const incluyeSexto = which === "nov" ? hire < parseDay(`${year}-07-01`) : hire < parseDay(`${year - 1}-12-01`);
      
      let sextoVal = 0;
      if (incluyeSexto) {
        const sextoClose = gratuityCloseIso(year, which);
        sextoVal = sixthOfGratuity(emp, computableAt(emp, sextoClose), sextoClose);
      }
      
      detalle = `Sueldo + AF: S/. ${ordinary.toFixed(2)} | 1/6 Grati: ${incluyeSexto ? `S/. ${sextoVal.toFixed(2)}` : "No"}`;
    } else {
      const which = tipo === "grati-julio" ? "julio" : "navidad";
      const res = gratuityAmount(emp, company, year, which);
      monto = res.grat + res.bonif;
      const bonifPct = (gratuityBonusRate(healthForDate(emp, closeIso).healthInsurance) * 100).toFixed(2).replace(/\.?0+$/, "");
      detalle = `Grati: S/. ${res.grat.toFixed(2)} + Bono ${bonifPct}%: S/. ${res.bonif.toFixed(2)}`;
    }

    const nombreCompleto = fullName(emp);

    return {
      dni: emp.dni,
      nombre: nombreCompleto,
      name: nombreCompleto,
      regimen: effectiveRegime(company, emp),
      fechaIngreso: emp.hireDate,
      sueldoComputable: round2(ordinary),
      detalleCalculo: detalle,
      totalPagar: monto,
      salaryBank: emp.salaryBank || emp.bank || "BCP",
      salaryAccount: emp.salaryAccount || emp.account || "Sin registrar",
      ctsBank: emp.ctsBank || "BCP",
      ctsAccount: emp.ctsAccount || "Sin registrar",
    };
  }).filter((item) => item.totalPagar > 0);
}

export function vacationRate(regime: Regime): number {
  if (regime === "general") return 2.5;
  return 1.25;
}

/**
 * Días de vacaciones ganados por meses completos y días sueltos de servicio
 * (D. Leg. 713): cada mes calendario completo vale su tasa, y los días que
 * sobran al último aniversario se pagan proporcionalmente (días / 30).
 */
export function vacationDaysEarned(hireDate: string, asOf: string, regime: Regime): number {
  const start = parseDay(hireDate);
  const end = parseDay(asOf);
  if (end < start) return 0;
  const months = Math.max(0, differenceInMonths(end, start));
  const anniversary = addMonths(start, months);
  const days = Math.max(0, differenceInCalendarDays(end, anniversary));
  return round2((months + days / 30) * vacationRate(regime));
}

export function vacationEarned(emp: Employee, asOf = todayIso(), company?: Company): number {
  const regime = company ? effectiveRegime(company, emp) : emp.regime;
  // El cese detiene el devengo: consultar el saldo meses después no debe
  // sumarle días que ya no genera.
  const endOfLink = effectiveEndDateOf(emp);
  const until = endOfLink && endOfLink < asOf.slice(0, 10) ? endOfLink : asOf;
  return vacationDaysEarned(emp.hireDate, until, regime);
}

export function vacationTaken(emp: Employee, requests: TimeRequest[]): number {
  // Solo cuentan las vacaciones del periodo vigente: las tomadas antes del
  // ingreso actual pertenecen a un vínculo anterior ya cerrado.
  const hire = emp.hireDate.slice(0, 10);
  const approved = requests
    .filter(
      (r) =>
        r.employeeId === emp.id &&
        r.kind === "vacaciones" &&
        r.status === "aprobada" &&
        r.end.slice(0, 10) >= hire,
    )
    .reduce((sum, r) => sum + Math.max(0, inclusiveDays(r.start, r.end)), 0);
  return round2(emp.vacationHistory + approved);
}

export function vacationPending(emp: Employee, requests: TimeRequest[]): number {
  return round2(
    requests
      .filter((r) => r.employeeId === emp.id && r.kind === "vacaciones" && r.status === "pendiente")
      .reduce((sum, r) => sum + Math.max(0, inclusiveDays(r.start, r.end)), 0),
  );
}

export function vacationBalance(emp: Employee, requests: TimeRequest[], asOf = todayIso(), company?: Company): number {
  // El saldo liquidado al cese ya se pagó: se descuenta para no pagarlo dos
  // veces. Solo cuentan las vacaciones tomadas HASTA ese cese; las de un
  // periodo posterior a una reincorporación se descuentan aparte, con el
  // `vacationTaken` de abajo.
  const paidThrough = vacationPaidThrough(emp);
  const alreadyPaid = paidThrough
    ? Math.max(0, vacationEarned(emp, paidThrough, company) - vacationTakenThrough(emp, requests, paidThrough))
    : 0;
  return round2(vacationEarned(emp, asOf, company) - vacationTaken(emp, requests) - alreadyPaid);
}

/** Vacaciones tomadas con fecha de fin hasta `asOf` (inclusive). */
function vacationTakenThrough(emp: Employee, requests: TimeRequest[], asOf: string): number {
  const limit = asOf.slice(0, 10);
  const approved = requests
    .filter(
      (r) =>
        r.employeeId === emp.id &&
        r.kind === "vacaciones" &&
        r.status === "aprobada" &&
        r.end.slice(0, 10) <= limit,
    )
    .reduce((sum, r) => sum + Math.max(0, inclusiveDays(r.start, r.end)), 0);
  return round2(emp.vacationHistory + approved);
}

export type PayrollInput = {
  employees: Employee[];
  company: Company;
  attendance: Attendance[];
  snapshots: Record<string, Payslip[]>;
  requests?: TimeRequest[];
  /** RR.HH. puede asumir mes completo para una persona y período (ver `fullMonthOverrides`). */
  fullMonthOverrides?: FullMonthOverride[];
  /** Ventana de uso de la app según las marcas de la empresa (ver `absences.ts`). */
  attendanceWindow?: AttendanceWindow;
};

export type PayslipOptions = {
  /** Solicitudes aprobadas: justifican la ausencia de esos días. */
  requests?: TimeRequest[];
  /** Ignora las ausencias y liquida el mes completo (cálculo rápido de RR.HH.). */
  ignoreAbsences?: boolean;
  /** Hoy, para no juzgar el día en curso (se inyecta en pruebas). */
  today?: string;
  /** Ventana de uso de la app; si falta, se deriva de `attendance`. */
  window?: AttendanceWindow;
};

export function calcPayslip(
  emp: Employee,
  company: Company,
  period: string,
  attendance: Attendance[],
  options: PayslipOptions = {},
): Payslip {
  const factor = payFactor(emp, period);
  const empty: Payslip = {
    employeeId: emp.id,
    period,
    factor,
    lines: [],
    gross: 0,
    discounts: 0,
    net: 0,
    essalud: 0,
    eps: 0,
    sctr: 0,
    sctrSalud: 0,
    sctrPension: 0,
    vidaLey: 0,
    pensionBase: 0,
    fifth: 0,
    cts: null,
    cappedPension: false,
  };
  if (factor <= 0) return empty;

  const regime = effectiveRegime(company, emp);
  const month = monthIndex(period);
  const year = Number(period.slice(0, 4));
  
  // Integración automática de asistencias: cada día laborable sin justificar
  // (sin marca, o marcado como falta) se descuenta, y el cálculo se rehace con
  // cada marcación. Los domingos y feriados no son días laborables: si se
  // trabajan, se pagan aparte en Adicionales.
  const absences = options.ignoreAbsences
    ? { evaluated: 0, worked: 0, justified: 0, unjustified: [] as AbsenceDay[] }
    : absencesOf(emp, period, attendance, options.requests ?? [], {
        today: options.today,
        window: options.window,
      });

  // El sueldo es el vigente en el mes de la boleta (histórico de remuneraciones).
  const salary = salaryForPeriod(emp, period);

  const basic = round2(salary * factor);
  // La asignación familiar usa la RMV vigente en el mes de la boleta.
  const af = emp.familyAllowance ? round2(rmvForPeriod(period) * 0.1 * factor) : 0;

  // Descuento por días no justificados (proporcional a 30 días). Las horas
  // extra, tardanzas y el trabajo en feriado/domingo NO entran a la planilla:
  // se pagan y descuentan aparte, en la pestaña Adicionales.
  const faltas = absences.unjustified.length;
  const faltaDiscount = Math.min(basic, round2((salary / 30) * faltas));
  const paidBasic = round2(basic - faltaDiscount);

  let grat = 0;
  let bonif = 0;
  if (month === 7) {
    const resGrati = gratuityAmount(emp, company, year, "julio");
    grat = resGrati.grat;
    bonif = resGrati.bonif;
  } else if (month === 12) {
    const resGrati = gratuityAmount(emp, company, year, "navidad");
    grat = resGrati.grat;
    bonif = resGrati.bonif;
  }

  const lines: PayLine[] = [];
  const push = (code: string, name: string, amount: number, kind: PayLine["kind"]) => {
    if (amount > 0.004) lines.push({ code, name, amount: round2(amount), kind });
  };

  push("BAS", "Remuneración básica", basic, "ingreso");
  push("AF", "Asignación familiar", af, "ingreso");
  push("GRA", "Gratificación legal", grat, "ingreso");
  push("BON", "Bonificación extraordinaria", bonif, "ingreso");
  push("FAL", faltas === 1 ? "Falta injustificada (1 día)" : `Faltas injustificadas (${faltas} días)`, faltaDiscount, "descuento");

  const afecto = round2(paidBasic + af);
  let pensionBase = 0;
  let cappedPension = false;
  if (emp.pension !== "ninguno" && regime !== "practicante") {
    pensionBase = afecto;
    if (emp.pension !== "onp" && afecto > company.topeAfp) {
      pensionBase = round2(company.topeAfp);
      cappedPension = true;
    }
    if (emp.pension === "onp") {
      push("ONP", "Aporte ONP", pensionBase * company.onp, "descuento");
    } else {
      const com = company.afpComision[emp.pension];
      push("AFP", "Aporte obligatorio AFP", pensionBase * company.afpAporte, "descuento");
      push("COMI", "Comisión AFP", pensionBase * com, "descuento");
      push("SEGU", "Prima de seguro AFP", pensionBase * company.afpSeguro, "descuento");
    }
  }

  const ordinary = round2(paidBasic + af);
  const gratTimes = gratificationsPerYear(normalizeCompanyRegime(company.regime));
  // La retención de quinta categoría solo aplica si el colaborador está marcado
  // como afecto. Se proyecta su renta anual y se descuenta la doceava parte. La
  // UIT es la vigente en el año de la boleta (cambia cada 1 de enero).
  const fifthParams = fifthCategoryParamsOf(company);
  const projection = projectFifthCategory({
    ordinaryMonthly: ordinary,
    extrasMonthly: 0,
    gratificationsPerYear: gratTimes,
    params: fifthParams,
    uit: uitForPeriod(period),
  });
  const fifth = emp.fifthCategory ? projection.monthlyTax : 0;
  push("5TA", "Renta de quinta categoría", fifth, "descuento");

  const gross = round2(lines.filter((l) => l.kind === "ingreso").reduce((s, l) => s + l.amount, 0));
  const discounts = round2(lines.filter((l) => l.kind === "descuento").reduce((s, l) => s + l.amount, 0));

  // Base de aportes del empleador (remuneración afecta: básico pagado + AF).
  const essaludBase = round2(paidBasic + af);

  // Salud: EsSalud (9%) o EPS. La EPS se financia dentro del 9% de EsSalud, con
  // una porción (2.25% referencial) que se muestra aparte como aporte informativo.
  // La cobertura es la vigente en el mes de la boleta (histórico de seguros).
  const esPracticante = regime === "practicante";
  const health = healthForPeriod(emp, period);
  const epsInsurer = activeInsurer(company, health.epsInsurerId);
  const usingEps = health.healthInsurance === "eps" && Boolean(epsInsurer);
  const essalud = esPracticante ? 0 : round2(essaludBase * company.essalud);
  push(
    "ESS",
    esPracticante ? "Cobertura de salud practicante" : usingEps ? "EsSalud empleador (EPS)" : "EsSalud empleador",
    essalud,
    "aporte",
  );
  const eps = usingEps ? round2(essaludBase * ((epsInsurer?.rate ?? company.epsAporteTrabajador * 100) / 100)) : 0;
  if (eps > 0) push("EPS", `Aporte EPS ${epsInsurer?.name ?? ""}`.trim(), eps, "aporte");

  // SCTR (Seguro Complementario de Trabajo de Riesgo): la prima se compone de
  // un componente de salud y otro de pensión. SUNAT los exige desglosados, así
  // que se calculan y muestran por separado.
  const sctrInsurer = activeInsurer(company, emp.sctrInsurerId);
  const sctrSalud = sctrInsurer ? round2(essaludBase * ((sctrInsurer.healthRate ?? 0) / 100)) : 0;
  const sctrPension = sctrInsurer ? round2(essaludBase * ((sctrInsurer.pensionRate ?? 0) / 100)) : 0;
  const sctr = round2(sctrSalud + sctrPension);
  const sctrName = sctrInsurer?.name ?? "";
  if (sctrSalud > 0) push("SCTR-SAL", `SCTR Salud ${sctrName}`.trim(), sctrSalud, "aporte");
  if (sctrPension > 0) push("SCTR-PEN", `SCTR Pensión ${sctrName}`.trim(), sctrPension, "aporte");

  // Seguro de Vida Ley: prima a cargo del empleador.
  const vidaInsurer = activeInsurer(company, emp.vidaLeyInsurerId);
  const vidaLey = vidaInsurer ? round2(essaludBase * ((vidaInsurer.rate ?? 0) / 100)) : 0;
  if (vidaLey > 0) push("VIDALEY", `Seguro Vida Ley ${vidaInsurer?.name ?? ""}`.trim(), vidaLey, "aporte");

  const cts =
    month === 5 ? ctsSemester(emp, company, year, "may") : month === 11 ? ctsSemester(emp, company, year, "nov") : null;

  return {
    employeeId: emp.id,
    period,
    factor,
    lines,
    gross,
    discounts,
    net: round2(gross - discounts),
    essalud,
    eps,
    sctr,
    sctrSalud,
    sctrPension,
    vidaLey,
    pensionBase: round2(pensionBase),
    fifth,
    cts,
    cappedPension,
    evaluatedDays: absences.evaluated,
    absentDays: faltas,
    fullMonth: Boolean(options.ignoreAbsences),
  };
}

export function livePayslips(
  data: Pick<
    PayrollInput,
    "employees" | "company" | "attendance" | "requests" | "fullMonthOverrides" | "attendanceWindow"
  >,
  period: string,
): Payslip[] {
  const overrides = new Set(
    (data.fullMonthOverrides ?? [])
      .filter((o) => o.period === period)
      .map((o) => o.employeeId),
  );
  // Ventana de uso de la app: la que trae el dataset si viene calculada por el
  // servidor (visión de la empresa) o, si no, la de estas marcas. Nunca la de
  // las marcas de un solo colaborador, que dejaría su boleta fuera de sintonía.
  const ids = new Set(data.employees.map((e) => e.id));
  const window = data.attendanceWindow ?? marksWindow(data.attendance.filter((a) => ids.has(a.employeeId)));
  return data.employees
    .map((e) =>
      calcPayslip(e, data.company, period, data.attendance, {
        requests: data.requests ?? [],
        window,
        ignoreAbsences: overrides.has(e.id),
      }),
    )
    .filter((p) => p.factor > 0);
}

export function payslipsFor(data: PayrollInput, period: string): Payslip[] {
  const frozen = data.snapshots[period];
  if (frozen) return frozen;
  return livePayslips(data, period);
}

export function payslipFor(data: PayrollInput, employeeId: string, period: string): Payslip | null {
  return payslipsFor(data, period).find((p) => p.employeeId === employeeId) ?? null;
}