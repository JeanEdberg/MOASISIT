import { livePayslips } from "@/lib/hr/calc";
import { withDependents } from "@/lib/hr/dependents";
import { todayIso, uid } from "@/lib/hr/format";
import { reconcileHealth } from "@/lib/hr/health";
import { reconcileSalary } from "@/lib/hr/salary";
import { isLateArrival, overtimeHoursOf } from "@/lib/hr/schedule";
import { isDemoPerson } from "@/lib/hr/seed";
import type {
  AdditionalEntry,
  Area,
  Attendance,
  Company,
  DocItem,
  Employee,
  HrData,
  RequestStatus,
  Subscription,
  TimeRequest,
  ViewerMode,
} from "@/lib/hr/types";

/**
 * Every mutation the app can perform, as a serializable value. The server
 * applies these with `applyHrAction` (pure) after a role check, so the client
 * never holds authority over the dataset — it only requests a change.
 */
export type HrAction =
  | { type: "updateEmployee"; id: string; patch: Partial<Employee> }
  | { type: "addEmployee"; employee: Employee }
  | { type: "importPeople"; employees: Employee[]; areas: Area[] }
  | { type: "clearDemoPeople" }
  | { type: "addRequest"; request: TimeRequest }
  | { type: "decideRequest"; id: string; status: RequestStatus }
  | { type: "upsertAttendance"; row: Attendance }
  | { type: "removeAttendance"; date: string; employeeId?: string }
  | { type: "reviewRestMark"; id: string }
  | { type: "setFullMonth"; employeeId: string; period: string; fullMonth: boolean }
  | { type: "upsertAdditional"; row: AdditionalEntry }
  | { type: "addDocument"; doc: DocItem }
  | { type: "signDocument"; id: string }
  | { type: "closePeriod"; period: string }
  | { type: "reopenPeriod"; period: string }
  | { type: "updateCompany"; patch: Partial<Company>; companyId?: string }
  | { type: "addCompany"; company: Company }
  | { type: "updateCompanySubscription"; companyId: string; patch: Partial<Subscription> }
  | { type: "removeCompany"; companyId: string }
  | { type: "addArea"; name: string; companyId: string }
  | { type: "renameArea"; id: string; name: string };

/** Actions only RR.HH./superadmin may run (company config, payroll periods, bulk edits). */
const RRHH_ONLY = new Set<HrAction["type"]>([
  "updateEmployee",
  "addEmployee",
  "importPeople",
  "clearDemoPeople",
  "upsertAdditional",
  "removeAttendance",
  "reviewRestMark",
  "setFullMonth",
  "addDocument",
  "signDocument",
  "closePeriod",
  "reopenPeriod",
  "updateCompany",
  "addArea",
  "renameArea",
]);

/** Actions a jefatura may run on their own reports. */
const JEFATURA_OK = new Set<HrAction["type"]>(["decideRequest", "addRequest", "upsertAttendance"]);

/** Actions only the developer (superadmin) may run: alta y baja de empresas. */
const SUPERADMIN_ONLY = new Set<HrAction["type"]>(["addCompany", "updateCompanySubscription", "removeCompany"]);

/**
 * Role gate. `selfId` is the caller's own employee id (empty for the admin).
 * Returns null when allowed, or a message when the action is denied.
 */
export function authorizeAction(
  action: HrAction,
  role: ViewerMode,
  selfId: string,
  data: HrData,
): string | null {
  if (SUPERADMIN_ONLY.has(action.type) && role !== "superadmin") {
    return "Solo el superadministrador puede crear empresas.";
  }
  if (role === "rrhh" || role === "superadmin") return null;
  if (RRHH_ONLY.has(action.type)) return "Tu rol no permite esta acción.";

  if (role === "jefatura") {
    if (!JEFATURA_OK.has(action.type)) return "Tu rol no permite esta acción.";
    if (action.type === "decideRequest") {
      const req = data.requests.find((r) => r.id === action.id);
      if (!req || !isReport(data, selfId, req.employeeId)) return "Solo puedes decidir solicitudes de tu equipo.";
    }
    if (action.type === "upsertAttendance" && action.row.employeeId !== selfId && !isReport(data, selfId, action.row.employeeId)) {
      return "Solo puedes registrar asistencia de tu equipo.";
    }
    return null;
  }

  // colaborador: only their own records.
  if (action.type === "addRequest" && action.request.employeeId !== selfId) return "Solo puedes registrar tus propias solicitudes.";
  if (action.type === "upsertAttendance" && action.row.employeeId !== selfId) return "Solo puedes registrar tu propia asistencia.";
  return null;
}

function isReport(data: HrData, managerId: string, employeeId: string): boolean {
  return data.employees.some((e) => e.id === employeeId && e.managerId === managerId);
}

/** Pure reducer: returns the next dataset for an action. */
export function applyHrAction(data: HrData, action: HrAction): HrData {
  switch (action.type) {
    case "updateEmployee":
      return {
        ...data,
        employees: data.employees.map((e) =>
          e.id === action.id
            ? withDependents(reconcileHealth(reconcileSalary({ ...e, ...action.patch, id: e.id })))
            : e,
        ),
      };
    case "addEmployee": {
      const employee = withDependents(
        reconcileHealth(
          reconcileSalary({ ...action.employee, companyId: action.employee.companyId || data.company.id }),
        ),
      );
      // Al dar de alta a la persona se genera su contrato como documento del
      // legajo, pendiente de firma (el texto se arma solo en el visor).
      const contractDoc: DocItem = {
        id: `d-cto-${employee.id}`,
        employeeId: employee.id,
        companyId: employee.companyId,
        title: "Contrato de trabajo",
        kind: "contrato",
        date: employee.hireDate,
        status: "pendiente",
      };
      const hasDoc = data.documents.some((d) => d.id === contractDoc.id);
      return {
        ...data,
        employees: [...data.employees, employee],
        documents: hasDoc ? data.documents : [contractDoc, ...data.documents],
      };
    }
    case "importPeople":
      return {
        ...data,
        areas: [...data.areas, ...action.areas.filter((a) => !data.areas.some((x) => x.id === a.id))],
        employees: [
          ...data.employees.filter((e) => !action.employees.some((n) => n.dni === e.dni)),
          ...action.employees.map((e) =>
            reconcileHealth(reconcileSalary({ ...e, companyId: e.companyId || data.company.id })),
          ),
        ],
        documents: [
          ...action.employees
            .filter((e) => !data.documents.some((d) => d.id === `d-cto-${e.id}`))
            .map((e) => ({
              id: `d-cto-${e.id}`,
              employeeId: e.id,
              companyId: e.companyId || data.company.id,
              title: "Contrato de trabajo",
              kind: "contrato" as const,
              date: e.hireDate,
              status: "pendiente" as const,
            })),
          ...data.documents,
        ],
      };
    case "clearDemoPeople": {
      const demo = new Set(data.employees.filter(isDemoPerson).map((e) => e.id));
      const employees = data.employees.filter((e) => !demo.has(e.id));
      return {
        ...data,
        employees,
        requests: data.requests.filter((r) => !demo.has(r.employeeId)),
        attendance: data.attendance.filter((a) => !demo.has(a.employeeId)),
        documents: data.documents.filter((d) => !d.employeeId || !demo.has(d.employeeId)),
        additionals: (data.additionals ?? []).filter((a) => !demo.has(a.employeeId)),
        fullMonthOverrides: (data.fullMonthOverrides ?? []).filter((o) => !demo.has(o.employeeId)),
        snapshots: {},
      };
    }
    case "addRequest":
      return { ...data, requests: [action.request, ...data.requests] };
    case "decideRequest":
      return {
        ...data,
        requests: data.requests.map((r) => (r.id === action.id ? { ...r, status: action.status, decidedAt: todayIso() } : r)),
      };
    case "upsertAttendance": {
      const row = normalizeAttendance(action.row);
      const i = data.attendance.findIndex((a) => a.id === row.id);
      const attendance = [...data.attendance];
      if (i >= 0) attendance[i] = row;
      else attendance.push(row);
      // Si la marca se vuelve a registrar o editar, el aviso vuelve a quedar pendiente.
      const reviewed = (data.reviewedRestMarks ?? []).filter((id) => id !== row.id);
      return { ...data, attendance, reviewedRestMarks: reviewed };
    }
    case "removeAttendance": {
      const attendance = data.attendance.filter((a) =>
        action.employeeId ? !(a.date === action.date && a.employeeId === action.employeeId) : a.date !== action.date,
      );
      // Al borrar la marca se descarta también su aviso de revisión, si lo tenía.
      const removed = new Set(data.attendance.filter((a) => !attendance.includes(a)).map((a) => a.id));
      const reviewed = (data.reviewedRestMarks ?? []).filter((id) => !removed.has(id));
      return { ...data, attendance, reviewedRestMarks: reviewed };
    }
    case "reviewRestMark": {
      const reviewed = new Set(data.reviewedRestMarks ?? []);
      reviewed.add(action.id);
      return { ...data, reviewedRestMarks: [...reviewed] };
    }
    case "setFullMonth": {
      // El cálculo rápido de RR.HH. se guarda por persona y período: si se
      // activa, la boleta liquida el mes completo; si se desactiva, vuelve a
      // descontar los días sin justificar.
      const list = (data.fullMonthOverrides ?? []).filter(
        (o) => !(o.employeeId === action.employeeId && o.period === action.period),
      );
      if (action.fullMonth) {
        list.push({
          employeeId: action.employeeId,
          companyId: data.employees.find((e) => e.id === action.employeeId)?.companyId ?? data.company.id,
          period: action.period,
        });
      }
      return { ...data, fullMonthOverrides: list };
    }
    case "upsertAdditional": {
      const row: AdditionalEntry = {
        ...action.row,
        companyId: action.row.companyId || data.company.id,
        commission: Math.max(0, Number(action.row.commission) || 0),
        bonus: Math.max(0, Number(action.row.bonus) || 0),
      };
      const list = data.additionals ?? [];
      const i = list.findIndex((a) => a.employeeId === row.employeeId && a.period === row.period);
      const additionals = [...list];
      if (i >= 0) additionals[i] = row;
      else additionals.push(row);
      return { ...data, additionals };
    }
    case "addDocument":
      return { ...data, documents: [action.doc, ...data.documents] };
    case "signDocument":
      return {
        ...data,
        documents: data.documents.map((d) => (d.id === action.id ? { ...d, status: "firmado" } : d)),
      };
    case "closePeriod":
      return { ...data, snapshots: { ...data.snapshots, [action.period]: livePayslips(data, action.period) } };
    case "reopenPeriod": {
      const snapshots = { ...data.snapshots };
      delete snapshots[action.period];
      return { ...data, snapshots };
    }
    case "updateCompany": {
      // La fuente de verdad es `companies` (el snapshot `company` es solo la
      // empresa activa de la vista). Se edita la empresa indicada —o la activa—
      // y se refleja en `company` cuando coincide.
      const targetId = action.companyId || data.company.id;
      const companies = data.companies.map((c) =>
        c.id === targetId ? { ...c, ...action.patch, id: c.id } : c,
      );
      const company =
        data.company.id === targetId ? { ...data.company, ...action.patch, id: data.company.id } : data.company;
      return { ...data, company, companies };
    }
    case "addCompany": {
      if (data.companies.some((c) => c.id === action.company.id)) return data;
      const areas = ["Gerencia", "Administración"].map((name) => ({
        id: uid("a"),
        name,
        companyId: action.company.id,
      }));
      return { ...data, companies: [...data.companies, action.company], areas: [...data.areas, ...areas] };
    }
    case "updateCompanySubscription":
      return {
        ...data,
        companies: data.companies.map((c) =>
          c.id === action.companyId ? { ...c, subscription: { ...c.subscription, ...action.patch } } : c,
        ),
      };
    case "removeCompany": {
      // No se puede eliminar la última empresa: la app siempre necesita una activa.
      if (data.companies.length <= 1) return data;
      const companies = data.companies.filter((c) => c.id !== action.companyId);
      const employees = data.employees.filter((e) => e.companyId !== action.companyId);
      const goneIds = new Set(data.employees.filter((e) => e.companyId === action.companyId).map((e) => e.id));
      const company = data.company.id === action.companyId ? (companies[0] ?? data.company) : data.company;
      const snapshots: typeof data.snapshots = {};
      for (const [period, slips] of Object.entries(data.snapshots)) {
        const own = slips.filter((s) => !goneIds.has(s.employeeId));
        if (own.length) snapshots[period] = own;
      }
      return {
        ...data,
        company,
        companies,
        employees,
        areas: data.areas.filter((a) => a.companyId !== action.companyId),
        requests: data.requests.filter((r) => r.companyId !== action.companyId),
        attendance: data.attendance.filter((a) => a.companyId !== action.companyId),
        documents: data.documents.filter((d) => d.companyId !== action.companyId),
        additionals: (data.additionals ?? []).filter((a) => a.companyId !== action.companyId),
        fullMonthOverrides: (data.fullMonthOverrides ?? []).filter((o) => o.companyId !== action.companyId),
        snapshots,
      };
    }
    case "addArea":
      return { ...data, areas: [...data.areas, { id: uid("a"), name: action.name.trim(), companyId: action.companyId || data.company.id }] };
    case "renameArea":
      return { ...data, areas: data.areas.map((a) => (a.id === action.id ? { ...a, name: action.name.trim() } : a)) };
  }
}

/**
 * Jornada INMOA 08:00–17:00. Las horas extra se reconocen solo al ingreso antes
 * de las 07:00 y a la salida después de las 17:00 (ver `schedule.ts`); la
 * tardanza se marca al superar los 15 minutos de tolerancia.
 *
 * Si RR.HH. declaró horas extra a mano en la marcación, ese registro manda y no
 * se recalcula: el formulario de asistencia ya las reparte en sus dos tramos.
 */
function normalizeAttendance(row: Attendance): Attendance {
  let estado: Attendance["kind"] =
    row.kind === "falta" || row.kind === "vacaciones" ? row.kind : "presente";

  if (estado === "presente" && isLateArrival(row.checkIn)) estado = "tardanza";

  const declared = (row.extra25 || 0) + (row.extra35 || 0);
  const { total } = overtimeHoursOf(row.checkIn, row.checkOut);
  // Las dos primeras horas extra del día van al 25% y el resto al 35%.
  const extra25 = declared > 0 ? row.extra25 : Math.round(Math.min(2, total) * 10) / 10;
  const extra35 = declared > 0 ? row.extra35 : Math.round(Math.max(0, total - 2) * 10) / 10;

  return {
    ...row,
    id: `${row.employeeId}-${row.date}`,
    kind: estado,
    extra25,
    extra35,
  };
}
