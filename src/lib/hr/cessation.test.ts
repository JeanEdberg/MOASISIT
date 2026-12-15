import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CESSATION_REASONS,
  ceaseEmployee,
  cessationsOf,
  effectiveEndDateOf,
  isRehire,
  lastCessationOf,
  rehireEmployee,
} from "@/lib/hr/cessation";
import { attachmentsOf, missingAttachments } from "@/lib/hr/attachment";
import { todayIso } from "@/lib/hr/format";
import type { Employee } from "@/lib/hr/types";

function emp(overrides: Partial<Employee> = {}): Employee {
  return {
    id: "e1",
    companyId: "c1",
    code: "INM-001",
    names: "Ana",
    paternal: "Quispe",
    maternal: "Rojas",
    dni: "12345678",
    email: "",
    phone: "",
    birthDate: "1995-01-01",
    address: "",
    hireDate: "2024-03-01",
    endDate: null,
    status: "activo",
    areaId: "a1",
    position: "Analista",
    managerId: null,
    contract: "indefinido",
    regime: "general",
    salary: 2000,
    familyAllowance: false,
    fifthCategory: true,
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

test("ceaseEmployee marca cesado, fija la fecha y guarda el histórico", () => {
  const patch = ceaseEmployee(emp(), { endDate: "2026-06-30", reason: "Renuncia voluntaria", registeredAt: "2026-06-30" });
  assert.equal(patch.status, "cesado");
  assert.equal(patch.endDate, "2026-06-30");
  assert.equal(patch.cessations?.length, 1);
  assert.equal(patch.cessations?.[0].reason, "Renuncia voluntaria");
});

test("ceaseEmployee conserva ceses previos (reincorporación)", () => {
  const previo = emp({
    status: "activo",
    cessations: [{ endDate: "2025-12-31", reason: "Fin de contrato", registeredAt: "2025-12-31" }],
  });
  const patch = ceaseEmployee(previo, { endDate: "2026-06-30" });
  assert.equal(patch.cessations?.length, 2);
  assert.equal(patch.cessations?.[0].endDate, "2025-12-31");
  assert.equal(patch.cessations?.[1].endDate, "2026-06-30");
});

test("rehireEmployee reactiva con fecha nueva y limpia el fin de contrato", () => {
  const cesado = emp({ status: "cesado", endDate: "2026-06-30", cessations: [{ endDate: "2026-06-30", reason: "Renuncia", registeredAt: "2026-06-30" }] });
  const patch = rehireEmployee(cesado, { hireDate: "2026-08-01" });
  assert.equal(patch.status, "activo");
  assert.equal(patch.hireDate, "2026-08-01");
  assert.equal(patch.endDate, null);
  // No borra el histórico.
  assert.equal(patch.cessations, undefined);
});

test("rehireEmployee reinicia los días gozados del vínculo anterior", () => {
  const cesado = emp({ status: "cesado", endDate: "2026-06-30", vacationHistory: 12 });
  assert.equal(rehireEmployee(cesado, { hireDate: "2026-08-01" }).vacationHistory, 0);
});

test("ceaseEmployee guarda el ingreso del periodo que termina", () => {
  const original = emp({ hireDate: "2025-03-01" });
  const cesado = { ...original, ...ceaseEmployee(original, { endDate: "2026-06-30" }) };
  assert.equal(cessationsOf(cesado).at(-1)?.hireDate, "2025-03-01");

  // Tras reincorporar, hireDate apunta al periodo nuevo y el cese conserva el
  // ingreso anterior para poder recalcular su liquidación.
  const reincorporado = { ...cesado, ...rehireEmployee(cesado, { hireDate: "2026-08-01" }) };
  assert.equal(reincorporado.hireDate, "2026-08-01");
  assert.equal(cessationsOf(reincorporado).at(-1)?.hireDate, "2025-03-01");
});

test("isRehire detecta colaboradores con ceses previos", () => {
  assert.equal(isRehire(emp()), false);
  assert.equal(isRehire(emp({ cessations: [{ endDate: "2025-01-01", reason: "x", registeredAt: "2025-01-01" }] })), true);
});

test("CESSATION_REASONS incluye los motivos frecuentes", () => {
  assert.ok(CESSATION_REASONS.includes("Renuncia voluntaria"));
  assert.ok(CESSATION_REASONS.includes("Fin de contrato"));
});

test("lastCessationOf toma el cese del histórico cuando existe", () => {
  const e = emp({
    status: "cesado",
    endDate: "2026-12-01",
    cessations: [
      { endDate: "2025-06-30", reason: "Fin de contrato", registeredAt: "2025-06-30", hireDate: "2024-03-01" },
      { endDate: "2026-12-01", reason: "Renuncia voluntaria", registeredAt: "2026-12-01", hireDate: "2025-08-01" },
    ],
  });
  assert.deepEqual(lastCessationOf(e), { endDate: "2026-12-01", hireDate: "2025-08-01" });
});

test("lastCessationOf usa la fecha de fin de la ficha si no hay histórico", () => {
  // El cese también puede fijarse desde el formulario ("Fin de contrato"), que
  // no crea registro en `cessations`. La liquidación debe seguir disponible para
  // poder registrar su pago.
  const e = emp({ status: "cesado", endDate: "2026-12-01", hireDate: "2025-12-01" });
  assert.deepEqual(lastCessationOf(e), { endDate: "2026-12-01", hireDate: "2025-12-01" });
});

test("lastCessationOf es null cuando no hubo cese", () => {
  assert.equal(lastCessationOf(emp()), null);
  assert.equal(lastCessationOf(emp({ endDate: null })), null);
});

test("attachmentsOf normaliza a objeto y missingAttachments avisa faltantes", () => {
  assert.deepEqual(attachmentsOf(emp()), {});
  const activo = missingAttachments(emp());
  assert.deepEqual(activo, ["tRegistroAlta", "contrato"]);
  const cesado = missingAttachments(emp({ status: "cesado" }));
  assert.ok(cesado.includes("tRegistroBaja"));
  const completo = missingAttachments(
    emp({
      attachments: {
        tRegistroAlta: { name: "a.pdf", dataUrl: "data:application/pdf;base64,AA", date: "2026-01-01" },
        contrato: { name: "c.pdf", dataUrl: "data:application/pdf;base64,AA", date: "2026-01-01" },
      },
    }),
  );
  assert.deepEqual(completo, []);
});

test("effectiveEndDateOf cierra el vínculo con el cese del histórico si falta la fecha de fin", () => {
  // Cese registrado y luego "Fin de contrato" borrado desde el formulario: la
  // ficha queda cesada sin fecha y el motor debe seguir viendo el cierre.
  const sinFecha = emp({
    status: "cesado",
    endDate: null,
    hireDate: "2024-01-01",
    cessations: [{ endDate: "2025-10-31", reason: "Fin de contrato", registeredAt: "2025-10-31", hireDate: "2024-01-01" }],
  });
  assert.equal(effectiveEndDateOf(sinFecha), "2025-10-31");
  // La fecha de la ficha manda sobre el histórico.
  assert.equal(effectiveEndDateOf({ ...sinFecha, endDate: "2025-11-15" }), "2025-11-15");
});

test("effectiveEndDateOf no recorta el período nuevo de un reincorporado", () => {
  const reincorporado = emp({
    status: "activo",
    endDate: null,
    hireDate: "2026-03-01",
    cessations: [{ endDate: "2025-10-31", reason: "Renuncia voluntaria", registeredAt: "2025-10-31", hireDate: "2024-01-01" }],
  });
  assert.equal(effectiveEndDateOf(reincorporado), null);
});

test("effectiveEndDateOf es null para un activo sin cese", () => {
  assert.equal(effectiveEndDateOf(emp()), null);
});

test("ceaseEmployee ignora una fecha vacía y usa la de la ficha o hoy", () => {
  // El formulario puede enviar "" si el usuario borra el campo: nunca debe
  // guardarse un cese sin fecha.
  const sinFechaPropia = emp({ endDate: null });
  assert.equal(ceaseEmployee(sinFechaPropia, { endDate: "" }).endDate, todayIso());
  assert.equal(ceaseEmployee(sinFechaPropia, { endDate: "   " }).endDate, todayIso());
  const conFin = emp({ endDate: "2026-10-31" });
  assert.equal(ceaseEmployee(conFin, { endDate: "" }).endDate, "2026-10-31");
});
