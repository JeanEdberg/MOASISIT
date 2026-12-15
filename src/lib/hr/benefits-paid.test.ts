import assert from "node:assert/strict";
import { test } from "node:test";
import {
  benefitAlreadyPaid,
  hasLiquidationPayment,
  liquidationPaymentsOf,
  vacationPaidThrough,
} from "@/lib/hr/benefits-paid";
import { buildCompany } from "@/lib/hr/company";
import {
  calcularConsolidadoMasivo,
  ctsSemester,
  gratuityAmount,
  vacationBalance,
} from "@/lib/hr/calc";
import { liquidationOf, liquidationPaymentOf } from "@/lib/hr/liquidacion";
import type { Employee, TimeRequest } from "@/lib/hr/types";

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

/** Colaborador cesado el 01/12/2026, con la liquidación ya pagada. */
function ceasedWithPaidLiquidation(): Employee {
  const ceased = emp({ endDate: "2026-12-01", status: "cesado" });
  const liq = liquidationOf(ceased, COMPANY, [], "2026-12-01");
  const payment = liquidationPaymentOf(liq, { paidAt: "2026-12-05" });
  return { ...ceased, liquidations: [payment] };
}

test("cese 01/12/2026: la gratificación deja de calcularse tras registrar el pago", () => {
  const ceased = emp({ endDate: "2026-12-01", status: "cesado" });

  // Antes del pago: la gratificación de Navidad 2026 sí se calcula (trunca).
  const before = gratuityAmount(ceased, COMPANY, 2026, "navidad");
  assert.ok(before.grat > 0, "debe calcular gratificación trunca antes del pago");

  // Después del pago: cero, porque ya se pagó en la liquidación.
  const after = gratuityAmount(ceasedWithPaidLiquidation(), COMPANY, 2026, "navidad");
  assert.equal(after.grat, 0);
  assert.equal(after.bonif, 0);
});

test("cese 01/12/2026: la CTS y las vacaciones tampoco se vuelven a calcular", () => {
  const paid = ceasedWithPaidLiquidation();
  assert.equal(ctsSemester(paid, COMPANY, 2027, "may"), 0);
  assert.equal(vacationBalance(paid, [], "2026-12-01", COMPANY), 0);
});

test("el consolidado masivo ya no incluye al colaborador con liquidación pagada", () => {
  const paid = ceasedWithPaidLiquidation();
  const grati = calcularConsolidadoMasivo([paid], COMPANY, "grati-navidad", 2026);
  const cts = calcularConsolidadoMasivo([paid], COMPANY, "cts-may", 2027);
  assert.equal(grati.length, 0, "no debe aparecer en gratificación de Navidad 2026");
  assert.equal(cts.length, 0, "no debe aparecer en CTS de mayo 2027");
});

test("una reincorporación posterior sí vuelve a calcular sus beneficios", () => {
  // Cesó 01/12/2026 con liquidación pagada y volvió a ingresar el 01/03/2027:
  // la gratificación de julio 2027 es de un período nuevo y debe calcularse.
  const rehired: Employee = {
    ...ceasedWithPaidLiquidation(),
    status: "activo",
    hireDate: "2027-03-01",
    endDate: null,
  };
  const grat = gratuityAmount(rehired, COMPANY, 2027, "julio");
  assert.ok(grat.grat > 0, "la gratificación del período nuevo debe calcularse");
});

test("el consolidado excluye al cesado aunque la fecha de la ficha no coincida con la del pago", () => {
  // La fecha de fin de la ficha se corrige después de registrar el pago: el
  // período liquidado ya se canceló y no debe recalcularse.
  const ceased = emp({ endDate: "2026-12-15", status: "cesado" });
  const liq = liquidationOf(ceased, COMPANY, [], "2026-12-01");
  const patched: Employee = { ...ceased, liquidations: [liquidationPaymentOf(liq, { paidAt: "2026-12-05" })] };

  assert.equal(gratuityAmount(patched, COMPANY, 2026, "navidad").grat, 0);
  assert.equal(calcularConsolidadoMasivo([patched], COMPANY, "grati-navidad", 2026).length, 0);
  assert.equal(ctsSemester(patched, COMPANY, 2026, "nov"), 0);
});

test("el consolidado excluye al cesado aunque la ficha haya perdido la fecha de fin", () => {
  const ceased = emp({ endDate: "2026-12-01", status: "cesado" });
  const liq = liquidationOf(ceased, COMPANY, [], "2026-12-01");
  const sinFecha: Employee = {
    ...ceased,
    endDate: null,
    liquidations: [liquidationPaymentOf(liq, { paidAt: "2026-12-05" })],
  };

  assert.equal(gratuityAmount(sinFecha, COMPANY, 2026, "navidad").grat, 0);
  assert.equal(calcularConsolidadoMasivo([sinFecha], COMPANY, "grati-navidad", 2026).length, 0);
});

test("un período nuevo que empieza el mismo día del pago se sigue calculando", () => {
  // Reincorporación el mismo día en que se registró el pago del cese anterior.
  const ceased = emp({ endDate: "2026-12-01", status: "cesado" });
  const liq = liquidationOf(ceased, COMPANY, [], "2026-12-01");
  const rehired: Employee = {
    ...ceased,
    status: "activo",
    hireDate: "2026-12-05",
    endDate: null,
    liquidations: [liquidationPaymentOf(liq, { paidAt: "2026-12-05" })],
  };

  const grat = gratuityAmount(rehired, COMPANY, 2027, "julio");
  assert.ok(grat.grat > 0, "la gratificación del período nuevo debe calcularse");
});

test("helpers de lectura del pago", () => {
  const paid = ceasedWithPaidLiquidation();
  assert.equal(hasLiquidationPayment(paid), true);
  assert.equal(hasLiquidationPayment(emp()), false);
  assert.equal(liquidationPaymentsOf(emp()).length, 0);
  assert.equal(vacationPaidThrough(emp()), null);
  assert.equal(vacationPaidThrough(paid), "2026-12-01");
  // El fin efectivo del período trunco es el cese (01/12/2026), no el cierre
  // natural del semestre, porque el vínculo terminó antes.
  assert.equal(benefitAlreadyPaid(paid, "gratificacion", "2026-12-01"), true);
  assert.equal(benefitAlreadyPaid(paid, "gratificacion", "2027-06-30"), false);
  assert.equal(benefitAlreadyPaid(paid, "cts", "2026-12-01"), true);
  assert.equal(benefitAlreadyPaid(paid, "cts", "2026-10-31"), true);
  assert.equal(benefitAlreadyPaid(paid, "cts", "2027-04-30"), false);
  assert.equal(benefitAlreadyPaid(paid, "vacaciones", "2026-12-01"), true);
});

test("el pago guarda monto, fecha y conceptos de la liquidación", () => {
  const ceased = emp({ endDate: "2026-12-01", status: "cesado" });
  const liq = liquidationOf(ceased, COMPANY, [], "2026-12-01");
  const payment = liquidationPaymentOf(liq, {
    paidAt: "2026-12-05",
    note: "  transferencia 0012  ",
  });
  assert.equal(payment.amount, liq.total);
  assert.equal(payment.asOf, "2026-12-01");
  assert.equal(payment.paidAt, "2026-12-05");
  assert.deepEqual(payment.concepts, ["cts", "gratificacion", "vacaciones"]);
  assert.equal(payment.note, "transferencia 0012");

  // Pagar solo la gratificación no cancela la CTS.
  const onlyGrat: Employee = {
    ...ceased,
    liquidations: [liquidationPaymentOf(liq, { concepts: ["gratificacion"] })],
  };
  assert.equal(gratuityAmount(onlyGrat, COMPANY, 2026, "navidad").grat, 0);
  assert.ok(
    ctsSemester(onlyGrat, COMPANY, 2027, "may") > 0,
    "la CTS no se pagó y sigue calculándose",
  );
});

test("reincorporado: las vacaciones que toma después del reingreso sí descuentan saldo", () => {
  // Cesó 01/12/2026 con las vacaciones ya pagadas y volvió a ingresar el
  // 01/03/2027. Las vacaciones que tome en el periodo nuevo deben restar de su
  // saldo; antes se restaban dos veces y el saldo quedaba inflado.
  const rehired: Employee = {
    ...ceasedWithPaidLiquidation(),
    status: "activo",
    hireDate: "2027-03-01",
    endDate: null,
  };
  const taken: TimeRequest[] = [
    {
      id: "r1",
      employeeId: rehired.id,
      kind: "vacaciones",
      companyId: rehired.companyId,
      start: "2027-06-01",
      end: "2027-06-15",
      status: "aprobada",
      note: "",
      createdAt: "2027-05-20",
    },
  ];
  const without = vacationBalance(rehired, [], "2027-09-01", COMPANY);
  const withTaken = vacationBalance(rehired, taken, "2027-09-01", COMPANY);
  assert.ok(without > 0, "el periodo nuevo genera saldo");
  assert.ok(withTaken < without, "tomar vacaciones debe reducir el saldo");
});

test("el consolidado excluye al cesado sin fecha de fin aunque tenga cese en el histórico", () => {
  // Cese registrado con el botón y luego "Fin de contrato" borrado en el
  // formulario: la ficha queda `cesado` sin `endDate`. El motor debe seguir
  // cerrando el vínculo en la fecha del histórico, o el colaborador reaparece
  // en la gratificación y la CTS de todos los períodos siguientes.
  const sinFecha: Employee = emp({
    status: "cesado",
    endDate: null,
    hireDate: "2024-01-01",
    cessations: [{ endDate: "2025-10-31", reason: "Fin de contrato", registeredAt: "2025-10-31", hireDate: "2024-01-01" }],
  });

  assert.equal(gratuityAmount(sinFecha, COMPANY, 2026, "navidad").grat, 0);
  assert.equal(calcularConsolidadoMasivo([sinFecha], COMPANY, "grati-navidad", 2026).length, 0);
  assert.equal(calcularConsolidadoMasivo([sinFecha], COMPANY, "cts-nov", 2026).length, 0);
  // El semestre en que ocurrió el cese sí corresponde pagarlo.
  assert.ok(gratuityAmount(sinFecha, COMPANY, 2025, "navidad").grat > 0);
});

test("el consolidado no recorta el período de un reincorporado con ceses previos", () => {
  const reincorporado: Employee = emp({
    status: "activo",
    hireDate: "2026-03-01",
    endDate: null,
    cessations: [{ endDate: "2025-10-31", reason: "Renuncia voluntaria", registeredAt: "2025-10-31", hireDate: "2024-01-01" }],
  });

  assert.ok(gratuityAmount(reincorporado, COMPANY, 2026, "navidad").grat > 0);
  assert.equal(calcularConsolidadoMasivo([reincorporado], COMPANY, "grati-navidad", 2026).length, 1);
});
