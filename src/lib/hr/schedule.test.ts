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

test("salir después de las 17:15 genera hora extra; hasta esa hora no", () => {
  assert.equal(isLateDeparture("17:15"), false);
  assert.equal(isLateDeparture("17:16"), true);
  assert.equal(overtimeHoursOf("08:00", "17:15").total, 0);
  assert.equal(overtimeHoursOf("08:00", "18:15").late, 1);
});

test("tolerancia de ingreso: hasta las 08:15 no es tardanza", () => {
  assert.equal(isLateArrival("08:15"), false);
  assert.equal(isLateArrival("08:16"), true);
  assert.equal(lateMinutesOf("08:15"), 0);
  // La tardanza se cuenta desde las 08:00, no desde el fin de la tolerancia.
  assert.equal(lateMinutesOf("08:30"), 30);
});

test("la marcación guarda los tramos 25% y 35% según las horas calculadas", () => {
  // 06:00 a 20:00 = 1 h de ingreso + 2.75 h de salida = 3.75 h extra.
  const row = save(mark({ checkIn: "06:00", checkOut: "20:00" }));
  assert.equal(row.extra25, 2);
  assert.equal(row.extra35, 1.8);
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
