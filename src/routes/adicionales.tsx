import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { Empty, PageHeader } from "@/components/ui";
import { isCompanyAdmin } from "@/lib/hr/access";
import { AdditionalsView } from "@/lib/hr/AdditionalsView";
import { useHr } from "@/lib/hr/store";

export const Route = createFileRoute("/adicionales")({
  component: AdditionalsPage,
});

function AdditionalsPage() {
  const mode = useHr((s) => s.viewer.mode);
  if (!isCompanyAdmin(mode)) {
    return (
      <Shell>
        <PageHeader kicker="Gestión" title="Adicionales" />
        <Empty
          title="Módulo de gestión"
          lede="Los adicionales los administra Recursos Humanos. Si tienes una consulta sobre tu pago, escríbeles."
        />
      </Shell>
    );
  }
  return (
    <Shell>
      <AdditionalsView />
    </Shell>
  );
}
