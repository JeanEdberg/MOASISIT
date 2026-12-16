import assert from "node:assert/strict";
import { test } from "node:test";
import { applyHrAction } from "@/lib/hr/actions";
import {
  isEarlyArrival,
  isLateArrival,
  isLateDeparture,
  lateMinutesOf,
  overtimeHoursOf,
} from "@/lib/hr/schedule";
import { createDemo } from "@/lib/hr/seed";
import type { Attendance } from "@/lib/hr/types";

function mark(overrides: Partial<Attendance> = {}): Attendance {
  return {
    id: "a1",
    employeeId: "e1",
    companyId: "inmoa",
    date: "2026-11-03",
    kind: "presente",
    checkIn: "08:00",
    checkOut: "17:00",
    extra25: 0,
    extra35: 0,
    ...overrides,
  };
}

function save(row: Attendance): Attendance {
  const data = applyHrAction(createDemo(), { type: "upsertAttendance", row });
  return data.attendance.find((a) => a.employeeId === row.employeeId && a.date === row.date)!;
}

test("entrar entre 07:00 y 08:00 no genera hora extra", () => {
  for (const checkIn of ["07:00", "07:20", "07:45", "08:00"]) {
    assert.equal(isEarlyArrival(checkIn), false, `${checkIn} no debe ser extra`);
    assert.equal(overtimeHoursOf(checkIn, "17:00").total, 0);
  }
});

test("entrar antes de las 07:00 sí genera hora extra", () => {
  assert.equal(isEarlyArrival("06:00"), true);
  assert.equal(overtimeHoursOf("06:00", "17:00").early, 1);
  assert.equal(overtimeHoursOf("06:30", "17:00").early, 0.5);
});

test("salir después de las 17:00 genera hora extra; hasta esa hora no", () => {
  assert.equal(isLateDeparture("17:00"), false);
  assert.equal(isLateDeparture("17:01"), true);
  assert.equal(overtimeHoursOf("08:00", "17:00").total, 0);
  assert.equal(overtimeHoursOf("08:00", "18:00").late, 1);
});

test("casos de la norma: 2 primeras horas al 25% y desde la tercera al 35%", () => {
  // D.S. 007-2002-TR, art. 9. Los cuatro casos del reglamento interno de INMOA.
  const tramos = (checkIn: string, checkOut: string) => {
    const { total } = overtimeHoursOf(checkIn, checkOut);
    return {
      total,
      extra25: Math.min(2, total),
      extra35: Math.max(0, total - 2),
    };
  };

  // 08:00–19:00: 2 h después de las 17:00, ambas al 25%.
  assert.deepEqual(tramos("08:00", "19:00"), { total: 2, extra25: 2, extra35: 0 });
  // 06:00–18:00: 1 h antes de las 07:00 + 1 h después de las 17:00 = 2 h al 25%.
  assert.deepEqual(tramos("06:00", "18:00"), { total: 2, extra25: 2, extra35: 0 });
  // 08:00–20:00: 3 h después de las 17:00 → 2 al 25% y 1 al 35%.
  assert.deepEqual(tramos("08:00", "20:00"), { total: 3, extra25: 2, extra35: 1 });
  // 06:00–19:00: 1 h antes de las 07:00 + 2 h después de las 17:00 → 2 al 25% y 1 al 35%.
  assert.deepEqual(tramos("06:00", "19:00"), { total: 3, extra25: 2, extra35: 1 });
});

test("tolerancia de ingreso: hasta las 08:15 no es tardanza", () => {
  assert.equal(isLateArrival("08:15"), false);
  assert.equal(isLateArrival("08:16"), true);
  assert.equal(lateMinutesOf("08:15"), 0);
  // La tardanza se cuenta desde las 08:00, no desde el fin de la tolerancia.
  assert.equal(lateMinutesOf("08:30"), 30);
});

test("la marcación guarda los tramos 25% y 35% según las horas calculadas", () => {
  // 06:00 a 20:00 = 1 h de ingreso + 3 h de salida = 4 h extra.
  const row = save(mark({ checkIn: "06:00", checkOut: "20:00" }));
  assert.equal(row.extra25, 2);
  assert.equal(row.extra35, 2);
  assert.equal(row.kind, "presente");
});

test("una llegada tarde queda como tardanza y sin horas extra", () => {
  const row = save(mark({ checkIn: "09:00", checkOut: "17:00" }));
  assert.equal(row.kind, "tardanza");
  assert.equal(row.extra25, 0);
  assert.equal(row.extra35, 0);
});

test("las horas extra declaradas a mano se conservan", () => {
  const row = save(mark({ checkIn: "08:00", checkOut: "17:00", extra25: 2, extra35: 1 }));
  assert.equal(row.extra25, 2);
  assert.equal(row.extra35, 1);
});

test("una falta no genera horas extra", () => {
  const row = save(mark({ kind: "falta", checkIn: "", checkOut: "", extra25: 0, extra35: 0 }));
  assert.equal(row.extra25, 0);
  assert.equal(row.extra35, 0);
});

test("las horas extra nunca superan el tiempo realmente marcado", () => {
  // Entrar 17:59 y salir 18:00 es un minuto de trabajo, no una hora de extra.
  assert.equal(overtimeHoursOf("17:59", "18:00").total, 1 / 60);
  // Entrar 06:00 y salir 06:05 son cinco minutos, no una hora.
  assert.equal(overtimeHoursOf("06:00", "06:05").early, 5 / 60);
  // Media jornada de mañana: 06:00–07:00 sí es una hora completa.
  assert.equal(overtimeHoursOf("06:00", "07:00").early, 1);
});

test("una marcación incompleta o invertida no genera horas extra", () => {
  assert.equal(overtimeHoursOf("08:00", "").total, 0);
  assert.equal(overtimeHoursOf("", "17:30").total, 0);
  assert.equal(overtimeHoursOf("18:00", "08:00").total, 0);
});

test("un turno largo suma solo el tiempo fuera de la jornada ordinaria", () => {
  // 06:00–20:00 = 1 h antes de las 07:00 + 3 h después de las 17:00.
  const { early, late, total } = overtimeHoursOf("06:00", "20:00");
  assert.equal(early, 1);
  assert.equal(late, 3);
  assert.equal(total, 4);
});

test("las marcaciones de muestra son coherentes con la regla de tardanza y extra", () => {
  const data = createDemo();
  // Normalizar el dataset completo una vez alcanza: el normalizador es por fila.
  const normalizado = applyHrAction(data, {
    type: "upsertAttendance",
    row: { ...data.attendance[0]!, checkIn: "08:00", checkOut: "17:00" },
  });
  // Las faltas no tienen horas que validar: la regla de tardanza y extra solo
  // aplica a las marcas trabajadas.
  for (const row of normalizado.attendance.filter((r) => r.kind !== "falta")) {
    const esperado = isLateArrival(row.checkIn) ? "tardanza" : "presente";
    assert.equal(row.kind, esperado, `${row.date} (${row.checkIn}) tiene un estado que no corresponde`);
    const { total } = overtimeHoursOf(row.checkIn, row.checkOut);
    assert.equal(
      row.extra25 + row.extra35,
      Math.round(total * 10) / 10,
      `${row.date} (${row.checkIn}–${row.checkOut}) muestra horas extra distintas a la regla`,
    );
  }
});
