import { Construction } from "lucide-react";
import type { PageDef } from "../lib/nav";
import { EmptyState, PageHeader } from "./ui";

/** Honest placeholder for pages whose backend does not exist yet. Shows no data. */
export function NotImplemented({ page }: { page: PageDef }) {
  return (
    <>
      <PageHeader title={page.label} subtitle={page.summary} />
      <EmptyState icon={Construction} title="Not implemented yet">
        This page is planned for roadmap phase {page.plannedPhase}. Sentinel does not show placeholder or sample data.
      </EmptyState>
    </>
  );
}
