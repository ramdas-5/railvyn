import Link from "next/link";
import type { Metadata } from "next";
import { Search, TrainFront } from "lucide-react";
import { getAdminRouteOptions, getAdminTrains } from "@/lib/queries/admin";
import { createTrainAction } from "@/actions/admin";
import { PageHeading } from "@/components/layout/page-heading";
import { Badge, EmptyState, Panel, PanelHeader } from "@/components/ui/surfaces";
import { ActionForm } from "@/components/forms/action-form";
import { Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/page-auth";

export const metadata: Metadata = { title: "Trains" };
export const dynamic = "force-dynamic";

const TRAINS_PER_PAGE = 25;

export default async function AdminTrainsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  await requireAdminPage("/admin/trains");
  const params = await searchParams;
  const q = String(params.q ?? "").trim();
  const page = Math.max(1, Number(params.page ?? 1) || 1);

  const [trains, routes] = await Promise.all([getAdminTrains(), getAdminRouteOptions()]);

  const needle = q.toLowerCase();
  const filtered = needle
    ? trains.filter((train) =>
        [train.code, train.name, train.routeCode, train.routeName].some((value) =>
          value.toLowerCase().includes(needle),
        ),
      )
    : trains;
  const totalPages = Math.max(1, Math.ceil(filtered.length / TRAINS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const rows = filtered.slice(
    (currentPage - 1) * TRAINS_PER_PAGE,
    currentPage * TRAINS_PER_PAGE,
  );

  const hrefForPage = (target: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (target > 1) sp.set("page", String(target));
    const qs = sp.toString();
    return qs ? `/admin/trains?${qs}` : "/admin/trains";
  };

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="Administration"
        title="Trains"
        description="A train binds a service code and name to a route. Dated runs are generated per train and service date; physical coaches belong to each run, never to the template shared across runs."
      />

      <Panel className="p-5">
        <PanelHeader
          title="Create a train"
          description="The route must already have at least two ordered stops before it can be scheduled."
          icon={<TrainFront className="h-4 w-4" />}
          action={<Badge tone="neutral">{trains.length} trains</Badge>}
        />
        <div className="mt-4">
          <ActionForm
            action={createTrainAction}
            submitLabel="Create train"
            fields={[
              { name: "code", label: "Train code", placeholder: "12451", required: true },
              { name: "name", label: "Train name", placeholder: "Shatabdi Express", required: true },
              {
                name: "routeId",
                label: "Route",
                type: "select",
                required: true,
                colSpan: 2,
                options: routes.map((route) => ({
                  value: route.id,
                  label: `${route.code} — ${route.name} (${route.stopCount} stops)`,
                })),
              },
            ]}
          />
        </div>
        {routes.length === 0 ? (
          <p className="mt-3 text-xs text-warning-ink">
            No routes exist yet. Create a route and its ordered stops on the{" "}
            <a className="underline underline-offset-2" href="/admin/network">
              network page
            </a>{" "}
            first.
          </p>
        ) : null}
      </Panel>

      <Panel className="p-5">
        <PanelHeader
          title="Train registry"
          description={`${filtered.length} of ${trains.length} train${trains.length === 1 ? "" : "s"} shown${q ? ` for “${q}”` : ""}. Page ${currentPage} of ${totalPages}.`}
          icon={<TrainFront className="h-4 w-4" />}
        />
        <form method="get" className="mt-4 flex flex-wrap items-end gap-3" role="search">
          <div className="min-w-64 flex-1">
            <label htmlFor="train-search" className="rv-label">
              Search trains
            </label>
            <Input
              id="train-search"
              name="q"
              defaultValue={q}
              placeholder="Train code, name or route code"
              type="search"
            />
          </div>
          <Button type="submit" size="md">
            <Search aria-hidden="true" className="h-4 w-4" />
            Search trains
          </Button>
          {q ? (
            <Button asChild variant="outline" size="md">
              <a href="/admin/trains">Clear</a>
            </Button>
          ) : null}
        </form>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-ink-muted">
            Page {currentPage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            {currentPage > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={hrefForPage(currentPage - 1)}>Previous</Link>
              </Button>
            ) : null}
            {currentPage < totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={hrefForPage(currentPage + 1)}>Next</Link>
              </Button>
            ) : null}
          </div>
        </div>
        <div className="mt-4">
          {trains.length === 0 ? (
            <EmptyState
              title="No trains yet"
              description="Create a train after defining a route with two or more stops."
              icon={<TrainFront className="h-5 w-5" />}
            />
          ) : rows.length === 0 ? (
            <p className="rounded-small border border-dashed border-line-light p-4 text-sm text-ink-muted">
              No trains match that search.
            </p>
          ) : (
            <div className="rv-scroll">
              <table className="w-full min-w-[42rem] text-left text-sm">
                <caption className="sr-only">Trains in the network</caption>
                <thead className="text-[10px] uppercase tracking-[0.08em] text-ink-muted">
                  <tr>
                    <th scope="col" className="py-2">Code</th>
                    <th scope="col" className="py-2">Train</th>
                    <th scope="col" className="py-2">Route</th>
                    <th scope="col" className="py-2">Stops</th>
                    <th scope="col" className="py-2">Runs</th>
                    <th scope="col" className="py-2">State</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((train) => (
                    <tr key={train.id} className="border-t border-line-light/70">
                      <td className="rv-mono py-2.5 font-semibold">{train.code}</td>
                      <td className="py-2.5">{train.name}</td>
                      <td className="py-2.5 text-xs">
                        {train.routeCode}
                        <span className="block text-[11px] text-ink-muted">{train.routeName}</span>
                      </td>
                      <td className="rv-mono py-2.5 text-xs">{train.stopCount}</td>
                      <td className="rv-mono py-2.5 text-xs">{train.runs}</td>
                      <td className="py-2.5">
                        <Badge tone={train.active ? "success" : "neutral"}>
                          {train.active ? "Active" : "Inactive"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
