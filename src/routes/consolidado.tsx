import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/shell";
import { Empty } from "@/components/ui";
import { isCompanyAdmin } from "@/lib/hr/access";
import { ConsolidadoMasivoView } from "@/lib/hr/ConsolidadoMasivoView";
import { useHr } from "@/lib/hr/store";

export const Route = createFileRoute("/consolidado")({
  component: ConsolidadoPageRoute,
});

function ConsolidadoPageRoute() {
  const mode = useHr((s) => s.viewer.mode);
  return (
    <Shell>
      {isCompanyAdmin(mode) ? (
        <ConsolidadoMasivoView />
      ) : (
        <Empty
          title="Solo Recursos Humanos"
          lede="El consolidado masivo de beneficios sociales está disponible para RR.HH. y el superadministrador."
        />
      )}
    </Shell>
  );
}
