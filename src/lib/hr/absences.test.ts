import assert from "node:assert/strict";
import { test } from "node:test";
import { absencesOf, dayBefore, marksWindow, periodBounds, workingDaysOf } from "@/lib/hr/absences";
import { applyHrAction } from "@/lib/hr/actions";
import { calcPayslip } from "@/lib/hr/calc";
import { buildCompany } from "@/lib/hr/company";
import { currentPeriod } from "@/lib/hr/format";
import { attendanceSummary } from "@/lib/hr/dashboard";
import { generarConsolidadoMensual } from "@/lib/hr/reporteAsistencia";
import { createDemo } from "@/lib/hr/seed";
import type { Attendance, Employee, TimeRequest } from "@/lib/hr/types";

const COMPANY = buildCompany(
  {
    ruc: "20614684772",
    name: "Test Logística E.I.R.L.",
    shortName: "Test",
    tradeName: "Test",
    city: "Lima",
    address: "Av. Siempre Viva 123",
    email: "rrhh@test.pe",
    regime: "general",
  },
  "test",
);

function emp(overrides: Partial<Employee> = {}): Employee {
  return {
    id: "e1",
    code: "TST-001",
    companyId: "test",
    names: "Ana",
    paternal: "Quispe",
    maternal: "Rojas",
    dni: "12345678",
    email: "",
    phone: "",
    birthDate: "1990-01-01",
    address: "",
    hireDate: "2024-03-15",
    endDate: null,
    status: "activo",
    areaId: "a1",
    position: "Analista",
    managerId: null,
    contract: "indefinido",
    regime: "general",
    salary: 3000,
    familyAllowance: false,
    fifthCategory: false,
    pension: "onp",
    cuspp: "",
    healthInsurance: "essalud",
    epsInsurerId: null,
    sctrInsurerId: null,
    vidaLeyInsurerId: null,
    workMode: "presencial",
    salaryBank: "BCP",
    salaryAccount: "",
    ctsBank: "BCP",
    ctsAccount: "",
    children: 0,
    vacationHistory: 0,
    ...overrides,
  };
}

function mark(employeeId: string, date: string, kind: Attendance["kind"] = "presente"): Attendance {
  return {
    id: `${employeeId}-${date}`,
    employeeId,
    companyId: "test",
    date,
    kind,
    checkIn: kind === "falta" ? "" : "08:00",
    checkOut: kind === "falta" ? "" : "17:00",
    extra25: 0,
    extra35: 0,
  };
}

test("workingDaysOf excluye domingos y feriados", () => {
  const days = workingDaysOf("2026-11");
  assert.equal(days.includes("2026-11-01"), false, "domingo no es día laborable");
  assert.equal(
    workingDaysOf("2026-12").includes("2026-12-25"),
    false,
    "Navidad no es día laborable",
  );
  assert.equal(days.includes("2026-11-02"), true, "lunes sí es día laborable");
  assert.equal(days.includes("2026-11-07"), true, "sábado se trabaja en INMOA");
});

test("periodBounds cubre el mes completo, incluido febrero bisiesto", () => {
  assert.deepEqual(periodBounds("2026-11"), { start: "2026-11-01", end: "2026-11-30" });
  assert.deepEqual(periodBounds("2028-02"), { start: "2028-02-01", end: "2028-02-29" });
});

test("dayBefore cruza el cambio de mes", () => {
  assert.equal(dayBefore("2026-11-01"), "2026-10-31");
});

test("marksWindow toma la primera y la última marca", () => {
  const rows = [mark("e1", "2026-11-05"), mark("e2", "2026-11-02"), mark("e1", "2026-11-09")];
  assert.deepEqual(marksWindow(rows), { since: "2026-11-02", until: "2026-11-09" });
  assert.deepEqual(marksWindow([]), { since: null, until: null });
});

test("una falta registrada descuenta un día de sueldo", () => {
  const attendance = [
    mark("e1", "2026-11-02"),
    mark("e1", "2026-11-03"),
    mark("e1", "2026-11-04", "falta"),
    mark("e1", "2026-11-05"),
  ];
  const slip = calcPayslip(emp(), COMPANY, "2026-11", attendance, { today: "2026-11-10" });
  const fal = slip.lines.find((l) => l.code === "FAL");
  assert.ok(fal, "la boleta debe traer el descuento por falta");
  assert.equal(fal.amount, 100, "3000 / 30 = 100 por día");
  assert.equal(slip.absentDays, 1);
  // El descuento baja la base afecta: la ONP (13 %) se calcula sobre 2 900.
  assert.equal(slip.net, 2523);
});

test("un día laborable sin marca también descuenta (no solo la falta explícita)", () => {
  // 2, 3, 4 y 5 de noviembre de 2026 son de lunes a jueves; falta el 4.
  const attendance = [mark("e1", "2026-11-02"), mark("e1", "2026-11-03"), mark("e1", "2026-11-05")];
  const slip = calcPayslip(emp(), COMPANY, "2026-11", attendance, { today: "2026-11-10" });
  assert.equal(slip.absentDays, 1);
  assert.equal(slip.lines.find((l) => l.code === "FAL")?.amount, 100);
});

test("el día de hoy no se descuenta: todavía se puede marcar", () => {
  const attendance = [mark("e1", "2026-11-02"), mark("e1", "2026-11-03")];
  const slip = calcPayslip(emp(), COMPANY, "2026-11", attendance, { today: "2026-11-04" });
  assert.equal(slip.absentDays, 0, "el 4 es hoy y aún no terminó");
});

test("los domingos no generan falta", () => {
  const attendance = [
    mark("e1", "2026-11-02"),
    mark("e1", "2026-11-03"),
    mark("e1", "2026-11-04"),
    mark("e1", "2026-11-05"),
    mark("e1", "2026-11-06"),
  ];
  const slip = calcPayslip(emp(), COMPANY, "2026-11", attendance, { today: "2026-11-07" });
  assert.equal(slip.absentDays, 0, "el domingo 1 no cuenta como falta");
});

test("una solicitud aprobada justifica los días que cubre", () => {
  const attendance = [mark("e1", "2026-11-02"), mark("e1", "2026-11-05")];
  const requests: TimeRequest[] = [
    {
      id: "r1",
      employeeId: "e1",
      companyId: "test",
      kind: "descanso_medico",
      start: "2026-11-03",
      end: "2026-11-04",
      status: "aprobada",
      note: "Gripe",
      createdAt: "2026-11-02",
    },
  ];
  const report = absencesOf(emp(), "2026-11", attendance, requests, { today: "2026-11-06" });
  assert.equal(report.unjustified.length, 0);
  assert.equal(report.justified, 2);
});

test("una solicitud pendiente todavía no justifica", () => {
  const attendance = [mark("e1", "2026-11-02")];
  const requests: TimeRequest[] = [
    {
      id: "r1",
      employeeId: "e1",
      companyId: "test",
      kind: "licencia",
      start: "2026-11-03",
      end: "2026-11-03",
      status: "pendiente",
      note: "Trámite",
      createdAt: "2026-11-02",
    },
  ];
  const report = absencesOf(emp(), "2026-11", attendance, requests, {
    today: "2026-11-04",
    window: { since: "2026-11-02", until: "2026-11-04" },
  });
  assert.equal(report.unjustified.length, 1);
});

test("no se evalúa un mes sin ninguna marca (la app no estaba en uso)", () => {
  const report = absencesOf(emp(), "2026-11", [], [], { today: "2026-11-30" });
  assert.equal(report.evaluated, 0);
  assert.equal(report.unjustified.length, 0);
});

test("la ventana de la empresa evita que un colaborador vea una boleta distinta", () => {
  // e1 marcó solo el 2; la empresa usó la app hasta el 6. Sin la ventana de la
  // empresa, sus marcas no darían ventana y no habría faltas.
  const company = [mark("e1", "2026-11-02"), mark("e2", "2026-11-02"), mark("e2", "2026-11-06")];
  const own = company.filter((a) => a.employeeId === "e1");
  const report = absencesOf(emp(), "2026-11", own, [], {
    today: "2026-11-07",
    window: marksWindow(company),
  });
  assert.equal(report.unjustified.length, 4, "3, 4, 5 y 6 quedan sin marca");
});

test("RR.HH. puede liquidar el mes completo e ignora las ausencias", () => {
  const attendance = [mark("e1", "2026-11-02"), mark("e1", "2026-11-03"), mark("e1", "2026-11-04")];
  const window = { since: "2026-11-02", until: "2026-11-05" };
  const conFalta = calcPayslip(emp(), COMPANY, "2026-11", attendance, {
    today: "2026-11-10",
    window,
  });
  const mesCompleto = calcPayslip(emp(), COMPANY, "2026-11", attendance, {
    today: "2026-11-10",
    window,
    ignoreAbsences: true,
  });
  assert.equal(conFalta.absentDays, 1);
  assert.equal(mesCompleto.absentDays, 0);
  assert.equal(mesCompleto.fullMonth, true);
  assert.equal(conFalta.lines.find((l) => l.code === "FAL")?.amount, 100);
  assert.equal(
    mesCompleto.lines.some((l) => l.code === "FAL"),
    false,
  );
  assert.equal(mesCompleto.net, 2610, "sin falta, la ONP se calcula sobre los 3000");
});

test("la acción setFullMonth se guarda por persona y período, y se puede revertir", () => {
  const base = createDemo();
  const conMesCompleto = applyHrAction(base, {
    type: "setFullMonth",
    employeeId: "e2",
    period: "2026-11",
    fullMonth: true,
  });
  assert.equal(conMesCompleto.fullMonthOverrides?.length, 1);
  assert.equal(conMesCompleto.fullMonthOverrides?.[0]?.employeeId, "e2");

  const revertido = applyHrAction(conMesCompleto, {
    type: "setFullMonth",
    employeeId: "e2",
    period: "2026-11",
    fullMonth: false,
  });
  assert.equal(revertido.fullMonthOverrides?.length, 0);
});

test("el seed deja una falta para e2 en el mes en curso", () => {
  const data = createDemo();
  const period = currentPeriod();
  const slip = calcPayslip(
    data.employees.find((e) => e.id === "e2")!,
    data.company,
    period,
    data.attendance,
    { window: marksWindow(data.attendance) },
  );
  assert.equal(slip.absentDays, 1);
});

test("una falta registrada deja de descontar cuando RR.HH. aprueba la justificación", () => {
  // El colaborador faltó el 3 y RR.HH. aprobó después su descanso médico. La
  // marca "falta" sigue en la asistencia, pero el día ya está justificado: la
  // boleta no puede seguir descontándolo.
  const attendance = [mark("e1", "2026-11-02"), mark("e1", "2026-11-03", "falta"), mark("e1", "2026-11-04")];
  const requests: TimeRequest[] = [
    {
      id: "r1",
      employeeId: "e1",
      companyId: "test",
      kind: "descanso_medico",
      start: "2026-11-03",
      end: "2026-11-03",
      status: "aprobada",
      note: "Gripe",
      createdAt: "2026-11-02",
    },
  ];
  const window = { since: "2026-11-02", until: "2026-11-04" };

  const report = absencesOf(emp(), "2026-11", attendance, requests, { today: "2026-11-05", window });
  assert.equal(report.unjustified.length, 0, "la falta aprobada ya no descuenta");
  assert.equal(report.justified, 1);

  const slip = calcPayslip(emp(), COMPANY, "2026-11", attendance, {
    today: "2026-11-05",
    window,
    requests,
  });
  assert.equal(slip.absentDays, 0);
  assert.equal(
    slip.lines.some((l) => l.code === "FAL"),
    false,
    "no debe quedar línea de descuento por falta",
  );
});

test("una falta sin justificación aprobada sigue descontando", () => {
  const attendance = [mark("e1", "2026-11-02"), mark("e1", "2026-11-03", "falta")];
  const window = { since: "2026-11-02", until: "2026-11-03" };
  const report = absencesOf(emp(), "2026-11", attendance, [], { today: "2026-11-04", window });
  assert.equal(report.unjustified.length, 1);
  assert.equal(report.unjustified[0]?.reason, "falta");
});

test("attendanceSummary y el consolidado no cuentan una falta ya justificada", () => {
  const attendance = [
    mark("e1", "2026-11-02"),
    mark("e1", "2026-11-03", "falta"),
    mark("e1", "2026-11-04", "falta"),
  ];
  const requests: TimeRequest[] = [
    {
      id: "r1",
      employeeId: "e1",
      companyId: "test",
      kind: "licencia",
      start: "2026-11-03",
      end: "2026-11-03",
      status: "aprobada",
      note: "Trámite",
      createdAt: "2026-11-02",
    },
  ];
  assert.equal(attendanceSummary(attendance, "2026-11", requests).falta, 1);
  assert.equal(attendanceSummary(attendance, "2026-11").falta, 2, "sin solicitudes cuentan las dos");
  assert.equal(generarConsolidadoMensual([emp()], attendance, "2026-11", requests)[0]?.faltas, 1);
});
