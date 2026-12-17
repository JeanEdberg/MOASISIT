import { createFileRoute } from "@tanstack/react-router";
import { BellRing, CalendarOff, Clock, RotateCcw, Trash2, UserX, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Shell } from "@/components/shell";
import { Badge, Button, Card, Field, fieldClass, Modal, PageHeader, StatCard } from "@/components/ui";
import { isCompanyAdmin, visibleEmployees } from "@/lib/hr/access";
import { approvedDatesOf } from "@/lib/hr/absences";
import { pendingRestDayMarks } from "@/lib/hr/dashboard";
import { ATTENDANCE_LABEL, fullName, shortDate, todayIso } from "@/lib/hr/format";
import { holidayName, isRestDay, isSunday } from "@/lib/hr/holidays";
import { useHr } from "@/lib/hr/store";
import type { AttendanceKind } from "@/lib/hr/types";
import { AttendanceView } from "@/lib/hr/AttendanceView";

export const Route = createFileRoute("/asistencia")({ component: AttendancePage });

const KINDS = Object.keys(ATTENDANCE_LABEL) as AttendanceKind[];

/** Etiqueta del día de descanso: el feriado manda sobre el domingo. */
function restDayLabel(iso: string): string | null {
  const holiday = holidayName(iso);
  if (holiday) return `Feriado: ${holiday}`;
  if (isSunday(iso)) return "Domingo";
  return null;
}

function AttendancePage() {
  const data = useHr();
  const upsert = useHr((s) => s.upsertAttendance);
  const removeAttendance = useHr((s) => s.removeAttendance);
  const reviewRestMark = useHr((s) => s.reviewRestMark);
  const admin = isCompanyAdmin(data.viewer.mode);
  // El colaborador ve su propia asistencia sin las etiquetas de domingo/feriado.
  const isSelf = data.viewer.mode === "colaborador";
  const people = useMemo(
    () => visibleEmployees(data.employees, data.viewer).filter((e) => e.status === "activo"),
    [data.employees, data.viewer],
  );
  const marks = useMemo(() => {
    const ids = new Set(people.map((e) => e.id));
    return data.attendance
      .filter((a) => ids.has(a.employeeId))
      .sort((a, b) => b.date.localeCompare(a.date) || a.employeeId.localeCompare(b.employeeId));
  }, [data.attendance, people]);
  const [open, setOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetForm, setResetForm] = useState({ date: todayIso(), employeeId: "" });
  const [form, setForm] = useState({
    employeeId: data.viewer.employeeId || people[0]?.id || "",
    date: todayIso(),
    kind: "presente" as AttendanceKind,
    checkIn: "08:00",
    checkOut: "17:00",
    extra: "0",
  });

  // Una falta justificada por RR.HH. ya no descuenta en la planilla: deja de
  // contarse como falta aquí para no mostrar cifras que no cuadran con la boleta.
  const justified = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const m of marks) {
      if (m.kind !== "falta" || map.has(m.employeeId)) continue;
      map.set(m.employeeId, approvedDatesOf(data.requests, m.employeeId));
    }
    return map;
  }, [marks, data.requests]);
  const isJustified = (m: (typeof marks)[number]) =>
    m.kind === "falta" && (justified.get(m.employeeId)?.has(m.date) ?? false);

  const faltas = marks.filter((m) => m.kind === "falta" && !isJustified(m)).length;
  const tardanzas = marks.filter((m) => m.kind === "tardanza").length;
  const extras = marks.reduce((s, m) => s + m.extra25 + m.extra35, 0);
  // Avisos de asistencia en domingo/feriado sin verificar (alerta real a RR.HH.).
  const restAlerts = useMemo(
    () =>
      data.viewer.mode === "colaborador"
        ? []
        : pendingRestDayMarks(data.attendance, people, data.reviewedRestMarks ?? []),
    [data.attendance, people, data.reviewedRestMarks, data.viewer.mode],
  );
  const closed = Boolean(data.snapshots[form.date.slice(0, 7)]);
  // La lista de colaboradores llega después del primer render (sesión + dataset),
  // así que el colaborador por defecto se resuelve aquí, no en el useState inicial.
  const employeeId = form.employeeId || data.viewer.employeeId || people[0]?.id || "";

  const save = () => {
    if (!employeeId || !form.date) return;
    if (data.snapshots[form.date.slice(0, 7)]) {
      toast.error("Ese periodo ya está cerrado");
      return;
    }
    const hours = Math.max(0, Number(form.extra) || 0);
    const extra25 = Math.min(2, hours);
    const extra35 = Math.max(0, hours - 2);
    const absent = form.kind === "falta";
    upsert({
      id: `${employeeId}-${form.date}`,
      employeeId,
      companyId: data.company.id,
      date: form.date,
      kind: form.kind,
      checkIn: absent ? "" : form.checkIn,
      checkOut: absent ? "" : form.checkOut,
      extra25: absent ? 0 : extra25,
      extra35: absent ? 0 : extra35,
    });
    setOpen(false);
    toast.success("Marcación guardada");
  };

  const borrarMarca = (date: string, employeeId: string) => {
    removeAttendance(date, employeeId);
    toast.success(`Se restableció el ${shortDate(date)}`);
  };

  const restablecerDia = () => {
    if (!resetForm.date) return;
    const cuantas = data.attendance.filter(
      (a) => a.date === resetForm.date && (!resetForm.employeeId || a.employeeId === resetForm.employeeId),
    ).length;
    if (cuantas === 0) {
      toast.error("Ese día no tiene marcas que restablecer");
      return;
    }
    removeAttendance(resetForm.date, resetForm.employeeId || undefined);
    setResetOpen(false);
    toast.success(`Se restableció el día ${shortDate(resetForm.date)} (${cuantas} marca(s))`);
  };

  return (
    <Shell>
      <PageHeader
        kicker="Jornada"
        title="Asistencia"
        lede={
          data.viewer.mode === "colaborador"
            ? undefined
            : "Jornada de 08:00 a 17:00 con 15 minutos de tolerancia. Las horas extra se reconocen al ingresar antes de las 07:00 o al salir después de las 17:00: las dos primeras del día van al 25% y a partir de la tercera al 35%. El domingo y los feriados se reconocen solos."
        }
        actions={
          data.viewer.mode !== "colaborador" ? (
            <div className="flex flex-wrap gap-2">
              {admin ? (
                <Button tone="line" onClick={() => setResetOpen(true)}>
                  <RotateCcw className="size-4" aria-hidden />
                  Restablecer día
                </Button>
              ) : null}
              <Button onClick={() => setOpen(true)}>Registrar día</Button>
            </div>
          ) : undefined
        }
      />

      {/* Si el usuario actual navega en modo colaborador, mostramos su panel personal de fichaje GPS */}
      {data.viewer.mode === "colaborador" && (
        <div className="mb-6">
          <AttendanceView />
        </div>
      )}

      {/* Alerta real a RR.HH./jefatura: asistencia marcada en domingo o feriado. */}
      {restAlerts.length > 0 ? (
        <Card className="mb-4 border-warn-line bg-warn-soft p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-warn-soft text-warn" aria-hidden>
              <BellRing className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-warn">
                {restAlerts.length === 1
                  ? "1 asistencia registrada en día de descanso"
                  : `${restAlerts.length} asistencias registradas en día de descanso`}
              </p>
              <p className="text-sm text-muted">Revísalas y confirma si corresponden (domingo o feriado).</p>
            </div>
          </div>
          <ul className="mt-3 divide-y divide-warn-line/60">
            {restAlerts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">
                    {fullName(a.employee)} <span className="font-normal text-muted">· {a.employee.position}</span>
                  </p>
                  <p className="text-sm text-muted">
                    <Badge tone="danger">
                      <CalendarOff className="mr-1 size-3.5" aria-hidden />
                      {a.label}
                    </Badge>
                    <span className="ml-2">
                      {shortDate(a.date)} · {a.checkIn ? `${a.checkIn} – ${a.checkOut}` : "sin horario"}
                    </span>
                  </p>
                </div>
                <Button tone="line" className="min-h-9" onClick={() => reviewRestMark(a.id)}>
                  Marcar como revisado
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="Faltas" value={String(faltas)} hint="en el periodo visible" icon={UserX} tone={faltas ? "danger" : "neutral"} />
        <StatCard label="Tardanzas" value={String(tardanzas)} hint="en el periodo visible" icon={Clock} tone={tardanzas ? "warn" : "neutral"} />
        <StatCard label="Horas extra" value={`${extras} h`} hint="acumuladas" icon={Zap} tone="info" />
      </div>
      {marks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line bg-surface px-4 py-8 text-center text-sm text-muted">
          No hay marcas en esta vista.
        </p>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Fecha</th>
                {!isSelf ? <th className="px-4 py-3 font-medium">Día</th> : null}
                <th className="px-4 py-3 font-medium">Colaborador</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium">Horario</th>
                <th className="px-4 py-3 font-medium">Extra</th>
                {admin ? <th className="px-4 py-3" /> : null}
              </tr>
            </thead>
            <tbody>
              {marks.map((m) => {
                const who = data.employees.find((e) => e.id === m.employeeId);
                const rest = !isSelf && isRestDay(m.date);
                const restLabel = isSelf ? null : restDayLabel(m.date);
                return (
                  <tr
                    key={m.id}
                    className={`border-t border-line ${rest ? "bg-danger-soft" : ""}`}
                  >
                    <td className={`px-4 py-3 ${rest ? "font-semibold text-danger" : ""}`}>{shortDate(m.date)}</td>
                    {!isSelf ? (
                      <td className="px-4 py-3">
                        {restLabel ? (
                          <Badge tone="danger">
                            <CalendarOff className="mr-1 size-3.5" aria-hidden />
                            {restLabel}
                          </Badge>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    ) : null}
                    <td className="px-4 py-3">{who ? fullName(who) : "—"}</td>
                    <td className="px-4 py-3">
                      {isJustified(m) ? (
                        <Badge tone="ok">Justificada</Badge>
                      ) : (
                        <Badge tone={m.kind === "falta" ? "danger" : m.kind === "tardanza" ? "warn" : "ok"}>
                          {ATTENDANCE_LABEL[m.kind]}
                        </Badge>
                      )}
                    </td>
                    <td className="num px-4 py-3">{m.checkIn ? `${m.checkIn} – ${m.checkOut}` : "—"}</td>
                    <td className="num px-4 py-3">{m.extra25 + m.extra35 || "—"}</td>
                    {admin ? (
                      <td className="px-4 py-3 text-right">
                        <Button
                          tone="ghost"
                          className="min-h-9 px-2 text-danger"
                          title="Restablecer esta marca"
                          onClick={() => borrarMarca(m.date, m.employeeId)}
                        >
                          <Trash2 className="size-4" aria-hidden />
                          Restablecer
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={open} title="Registrar marcación" onClose={() => setOpen(false)}>
        <div className="grid gap-3">
          <Field label="Colaborador">
            <select className={fieldClass} value={employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
              {people.map((e) => (
                <option key={e.id} value={e.id}>
                  {fullName(e)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fecha">
            <input className={fieldClass} type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          {form.date && isRestDay(form.date) ? (
            <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
              {restDayLabel(form.date)}: si marcas asistencia, se pagará con recargo del 100% en Adicionales.
            </p>
          ) : null}
          <Field label="Estado">
            <select className={fieldClass} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as AttendanceKind })}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {ATTENDANCE_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Entrada">
              <input className={fieldClass} value={form.checkIn} onChange={(e) => setForm({ ...form, checkIn: e.target.value })} />
            </Field>
            <Field label="Salida">
              <input className={fieldClass} value={form.checkOut} onChange={(e) => setForm({ ...form, checkOut: e.target.value })} />
            </Field>
          </div>
          <Field
            label="Horas extra del día"
            hint="Las 2 primeras al 25%, el resto al 35%. Si se deja en 0, se calculan solas: cuenta el ingreso antes de las 07:00 y la salida después de las 17:00."
          >
            <input className={fieldClass} inputMode="decimal" value={form.extra} onChange={(e) => setForm({ ...form, extra: e.target.value })} />
          </Field>
          {closed ? <p className="text-sm text-clay">La planilla de ese mes está cerrada. Reábrela para corregir marcas.</p> : null}
          <Button onClick={save} disabled={closed}>
            Guardar marca
          </Button>
        </div>
      </Modal>

      <Modal open={resetOpen} title="Restablecer un día" onClose={() => setResetOpen(false)}>
        <div className="grid gap-3">
          <p className="text-sm text-muted">
            Borra las marcas de una fecha para volver a registrarla. Útil si marcaste un día por error (por ejemplo, un día que
            todavía no llega). Solo RR.HH. y el administrador pueden hacerlo.
          </p>
          <Field label="Fecha a restablecer">
            <input
              className={fieldClass}
              type="date"
              value={resetForm.date}
              onChange={(e) => setResetForm({ ...resetForm, date: e.target.value })}
            />
          </Field>
          <Field label="Colaborador" hint="Déjalo en «Todos» para limpiar el día completo.">
            <select
              className={fieldClass}
              value={resetForm.employeeId}
              onChange={(e) => setResetForm({ ...resetForm, employeeId: e.target.value })}
            >
              <option value="">Todos</option>
              {people.map((e) => (
                <option key={e.id} value={e.id}>
                  {fullName(e)}
                </option>
              ))}
            </select>
          </Field>
          <Button onClick={restablecerDia}>
            <RotateCcw className="size-4" aria-hidden />
            Restablecer día
          </Button>
        </div>
      </Modal>
    </Shell>
  );
}
