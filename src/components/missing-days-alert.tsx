import { AlertTriangle } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, Field, fieldClass, Modal } from "@/components/ui";
import { absencesOf, type AbsenceDay } from "@/lib/hr/absences";
import { currentPeriod, periodLabel, shortDate, todayIso, uid } from "@/lib/hr/format";
import { useHr } from "@/lib/hr/store";
import type { RequestKind } from "@/lib/hr/types";

/**
 * Aviso al colaborador de que tiene días sin justificar (faltó o no marcó) y
 * esos días descuentan en su boleta. Desde aquí mismo envía la justificación a
 * RR.HH.; mientras no esté aprobada, el descuento sigue aplicándose.
 */
export function MissingDaysAlert({ className }: { className?: string }) {
  const data = useHr();
  const addRequest = useHr((s) => s.addRequest);
  const me = data.employees.find((e) => e.id === data.viewer.employeeId);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<{ kind: RequestKind; note: string }>({
    kind: "licencia",
    note: "",
  });

  const period = currentPeriod();
  const missing = useMemo(() => {
    if (!me) return [];
    return absencesOf(me, period, data.attendance, data.requests, { window: data.attendanceWindow })
      .unjustified;
  }, [me, period, data.attendance, data.requests, data.attendanceWindow]);

  if (!me || data.viewer.mode !== "colaborador" || missing.length === 0) return null;

  const dates = missing.map((m) => m.date);
  const days = missing.length;

  const submit = () => {
    if (form.note.trim().length < 5) {
      toast.error("Cuéntale a RR.HH. el motivo (mínimo 5 caracteres).");
      return;
    }
    // Una solicitud por bloque de días seguidos: así el rango no justifica de
    // paso días que sí se trabajaron.
    for (const block of contiguousBlocks(missing)) {
      addRequest({
        id: uid("r"),
        employeeId: me.id,
        companyId: data.company.id,
        kind: form.kind,
        start: block[0]!,
        end: block[block.length - 1]!,
        status: "pendiente",
        note: form.note.trim(),
        createdAt: todayIso(),
      });
    }
    setOpen(false);
    setForm({ kind: "licencia", note: "" });
    toast.success("Justificación enviada a RR.HH.");
  };

  const rango =
    days === 1
      ? shortDate(dates[0]!)
      : `${shortDate(dates[0]!)} – ${shortDate(dates[dates.length - 1]!)}`;

  return (
    <>
      <div
        className={`flex flex-wrap items-center gap-3 rounded-lg border border-warn-line bg-warn-soft p-3 ${className ?? ""}`}
        role="alert"
      >
        <AlertTriangle className="size-5 shrink-0 text-warn" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">
            {days === 1 ? "Tienes 1 día sin justificar" : `Tienes ${days} días sin justificar`} en{" "}
            {periodLabel(period)}
          </p>
          <p className="text-sm text-muted">
            {rango} · {days === 1 ? "ese día descuenta" : "esos días descuentan"} en tu boleta hasta
            que RR.HH. apruebe la justificación.
          </p>
        </div>
        <Button tone="line" onClick={() => setOpen(true)}>
          Justificar falta
        </Button>
      </div>

      <Modal open={open} title="Justificar falta" onClose={() => setOpen(false)}>
        <div className="grid gap-3">
          <p className="text-sm text-muted">
            Se enviará a RR.HH. por {days === 1 ? "el día" : `los ${days} días`} sin justificar:{" "}
            {rango}.
          </p>
          <Field label="Motivo">
            <select
              className={fieldClass}
              value={form.kind}
              onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as RequestKind }))}
            >
              <option value="licencia">Licencia</option>
              <option value="descanso_medico">Descanso médico</option>
              <option value="permiso">Permiso</option>
              <option value="vacaciones">Vacaciones</option>
            </select>
          </Field>
          <Field
            label="Detalle"
            hint="Por ejemplo: descanso médico por gripe, adjunto certificado en Documentos."
          >
            <textarea
              className={fieldClass}
              rows={3}
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button tone="line" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submit}>Enviar a RR.HH.</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Agrupa días consecutivos (la lista ya viene ordenada por fecha). */
function contiguousBlocks(days: AbsenceDay[]): string[][] {
  const blocks: string[][] = [];
  for (const day of days) {
    const current = blocks.at(-1);
    const previous = current?.at(-1);
    const isNext =
      previous !== undefined &&
      new Date(`${day.date}T12:00:00`).getTime() - new Date(`${previous}T12:00:00`).getTime() ===
        86_400_000;
    if (current && isNext) current.push(day.date);
    else blocks.push([day.date]);
  }
  return blocks;
}
