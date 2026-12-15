import assert from "node:assert/strict";
import { test } from "node:test";
import { applyHrAction } from "@/lib/hr/actions";
import { draftFromEmployee, patchFromDraft, validateDraft } from "@/lib/hr/employee-draft";
import { liquidationOf, liquidationPaymentOf } from "@/lib/hr/liquidacion";
import { createDemo } from "@/lib/hr/seed";
import type { Employee, HrData } from "@/lib/hr/types";

function demo(): { data: HrData; emp: Employee } {
  const data = createDemo();
  return { data, emp: data.employees.find((e) => e.id === "e2")! };
}

/** Cesa al colaborador y registra el pago de su liquidación. */
function payLiquidation(data: HrData, emp: Employee, paidAt: string, note?: string): HrData {
  const ceased: Employee = { ...emp, status: "cesado", endDate: "2026-10-31" };
  const liq = liquidationOf(ceased, data.companies[0]!, [], "2026-10-31");
  return applyHrAction(data, {
    type: "updateEmployee",
    id: emp.id,
    patch: { status: "cesado", endDate: "2026-10-31", liquidations: [liquidationPaymentOf(liq, { paidAt, note })] },
  });
}

test("guardar la ficha no borra el pago de liquidación registrado", () => {
  const { data, emp } = demo();
  let next = payLiquidation(data, emp, "2026-11-05");
  const pagado = next.employees.find((e) => e.id === emp.id)!;

  // RR.HH. abre "Editar ficha" con el pago ya registrado...
  const draft = draftFromEmployee(pagado);
  // ...y mientras tanto corrige el pago desde la ficha de documentos.
  next = payLiquidation(next, pagado, "2026-11-20", "pago corregido");

  // Al guardar el formulario solo deben viajar sus campos.
  next = applyHrAction(next, { type: "updateEmployee", id: emp.id, patch: patchFromDraft({ ...draft, phone: "999888777" }) });
  const tras = next.employees.find((e) => e.id === emp.id)!;

  assert.equal(tras.phone, "999888777");
  assert.equal(tras.liquidations?.[0]?.note, "pago corregido");
  assert.equal(tras.cessations, pagado.cessations);
});

test("guardar la ficha conserva adjuntos y boletas subidas", () => {
  const { data, emp } = demo();
  const draft = draftFromEmployee(emp);
  const conArchivos: Employee = {
    ...emp,
    attachments: { contrato: { name: "contrato.pdf", dataUrl: "data:application/pdf;base64,AA", date: "2026-01-01" } },
  };
  const next = applyHrAction({ ...data, employees: [conArchivos] }, {
    type: "updateEmployee",
    id: emp.id,
    patch: patchFromDraft(draft),
  });

  assert.equal(next.employees[0]!.attachments?.contrato?.name, "contrato.pdf");
});

test("el borrador no arrastra los campos de otros flujos al guardar", () => {
  const { emp } = demo();
  const patch = patchFromDraft(draftFromEmployee(emp));
  assert.equal("liquidations" in patch, false);
  assert.equal("cessations" in patch, false);
  assert.equal("attachments" in patch, false);
  assert.equal("payslipFiles" in patch, false);
  assert.equal("id" in patch, false);
  assert.equal("code" in patch, false);
});

test("un cesado sin fecha de cese no se puede guardar", () => {
  const { emp } = demo();
  const draft = { ...draftFromEmployee(emp), status: "cesado" as const, endDate: null };
  assert.equal(validateDraft(draft), "Indica la fecha de cese del colaborador.");
});

test("un cesado con fecha de cese sí se guarda", () => {
  const { emp } = demo();
  const draft = { ...draftFromEmployee(emp), status: "cesado" as const, endDate: "2026-10-31" };
  assert.equal(validateDraft(draft), null);
});
