import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMark, markBlockedReason } from "@/lib/hr/attendanceMark";
import { nowTimeIso, todayIso } from "@/lib/hr/format";
import { isLateArrival } from "@/lib/hr/schedule";

test("marcar la salida conserva la hora de ingreso registrada", () => {
  const entrada = buildMark("e2", "inmoa", "2026-12-15", "presente", "entrada", "07:47");
  assert.equal(entrada.checkIn, "07:47");
  assert.equal(entrada.checkOut, "");

  const salida = buildMark("e2", "inmoa", "2026-12-15", "presente", "salida", "17:05", entrada);
  assert.equal(salida.checkIn, "07:47");
  assert.equal(salida.checkOut, "17:05");
});

test("una salida a las 17:05 no genera tardanza", () => {
  const entrada = buildMark("e2", "inmoa", "2026-12-15", "presente", "entrada", "07:47");
  const salida = buildMark("e2", "inmoa", "2026-12-15", "presente", "salida", "17:05", entrada);
  assert.equal(isLateArrival(salida.checkIn), false);
});

test("marcar el ingreso no inventa una hora de salida", () => {
  const entrada = buildMark("e2", "inmoa", "2026-12-15", "presente", "entrada", "07:47");
  assert.notEqual(entrada.checkOut, "18:00");
  assert.equal(entrada.checkOut, "");
});

test("no se puede marcar dos veces el ingreso ni la salida", () => {
  const entrada = buildMark("e2", "inmoa", "2026-12-15", "presente", "entrada", "07:47");
  assert.match(String(markBlockedReason("entrada", entrada)), /Ya registraste tu ingreso/);

  const salida = buildMark("e2", "inmoa", "2026-12-15", "presente", "salida", "17:05", entrada);
  assert.match(String(markBlockedReason("salida", salida)), /Ya registraste tu salida/);
  assert.match(String(markBlockedReason("entrada", salida)), /Ya registraste tu ingreso/);
});

test("no se puede marcar la salida sin ingreso", () => {
  assert.match(String(markBlockedReason("salida", undefined)), /Primero marca tu ingreso/);
  assert.equal(markBlockedReason("entrada", undefined), null);
});

test("la hora y la fecha de marcaje usan la zona horaria del Perú", () => {
  // 23:30 UTC del 15 de diciembre son las 18:30 en Lima (UTC-5), aún el día 15.
  const momento = new Date("2026-12-16T04:30:00.000Z");
  assert.equal(nowTimeIso(momento), "23:30");
  assert.equal(nowTimeIso(new Date("2026-12-15T12:47:00.000Z")), "07:47");
  assert.equal(todayIso(), new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date()));
});
