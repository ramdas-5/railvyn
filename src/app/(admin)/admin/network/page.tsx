import Link from "next/link";
import type { Metadata } from "next";
import { Map, Plus, Search, TrainFront } from "lucide-react";
import {
  getAdminRouteOptions,
  getAdminRoutesPage,
  getAdminStations,
} from "@/lib/queries/admin";
import {
  addRouteStopAction,
  createRouteAction,
  createStationAction,
} from "@/actions/admin";
import { PageHeading } from "@/components/layout/page-heading";
import { EmptyState, Panel, PanelHeader } from "@/components/ui/surfaces";
import { ActionForm } from "@/components/forms/action-form";
import { Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { requireAdminPage } from "@/lib/page-auth";

export const metadata: Metadata = { title: "Network" };
export const dynamic = "force-dynamic";

const ROUTES_PER_PAGE = 8;
const STATIONS_SHOWN = 60;

export default async function AdminNetworkPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; sq?: string; page?: string }>;
}) {
  await requireAdminPage("/admin/network");
  const params = await searchParams;
  const q = String(params.q ?? "").trim();
  const stationQuery = String(params.sq ?? "").trim();
  const page = Math.max(1, Number(params.page ?? 1) || 1);

  const [stations, routePage, routeOptions] = await Promise.all([
    getAdminStations(),
    getAdminRoutesPage({ q, page, pageSize: ROUTES_PER_PAGE }),
    getAdminRouteOptions(),
  ]);

  const stationNeedle = stationQuery.toLowerCase();
  const matchingStations = stationNeedle
    ? stations.filter((station) =>
        [station.code, station.name, station.city, station.state].some((value) =>
          value.toLowerCase().includes(stationNeedle),
        ),
      )
    : stations;
  const stationRows = matchingStations.slice(0, STATIONS_SHOWN);
  const totalPages = Math.max(1, Math.ceil(routePage.total / routePage.pageSize));

  const hrefForPage = (target: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (stationQuery) sp.set("sq", stationQuery);
    if (target > 1) sp.set("page", String(target));
    const qs = sp.toString();
    return qs ? `/admin/network?${qs}` : "/admin/network";
  };

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="Administration"
        title="Stations, routes and ordered stops."
        description="A route needs at least two stations before it can be priced or scheduled. Stop index is contiguous from 0; travel segment n covers stops n to n+1."
      />

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel className="p-5">
          <PanelHeader
            title="Add a station"
            description="Station codes are unique and used throughout search and tickets."
            icon={<Map className="h-4 w-4" />}
          />
          <div className="mt-4">
            <ActionForm
              action={createStationAction}
              submitLabel="Create station"
              fields={[
                { name: "code", label: "Station code", placeholder: "NDLS", required: true },
                { name: "name", label: "Station name", placeholder: "New Delhi", required: true },
                { name: "city", label: "City", placeholder: "New Delhi", required: true },
                { name: "state", label: "State", placeholder: "Delhi", required: true },
              ]}
            />
          </div>
        </Panel>

        <Panel className="p-5">
          <PanelHeader
            title="Create a route"
            description="A route is an ordered stop pattern shared by trains. Stops are appended in order."
            icon={<TrainFront className="h-4 w-4" />}
          />
          <div className="mt-4">
            <ActionForm
              action={createRouteAction}
              submitLabel="Create route"
              fields={[
                { name: "code", label: "Route code", placeholder: "NDLS-BPL-01", required: true },
                { name: "name", label: "Route name", placeholder: "Delhi → Bhopal", required: true },
                {
                  name: "description",
                  label: "Description (optional)",
                  type: "textarea",
                  colSpan: 2,
                  placeholder: "Corridor notes for operators",
                },
              ]}
            />
          </div>
        </Panel>
      </div>

      <Panel className="p-5">
        <PanelHeader
          title="Append a stop"
          description={`Choose a route and append its next stop. Distance and scheduled offset must both increase. ${routeOptions.length} route${routeOptions.length === 1 ? "" : "s"} available.`}
          icon={<Plus className="h-4 w-4" />}
        />
        <div className="mt-4 max-w-3xl">
          <ActionForm
            action={addRouteStopAction}
            submitLabel="Append stop"
            fields={[
              {
                name: "routeId",
                label: "Route",
                type: "select",
                required: true,
                colSpan: 2,
                options: routeOptions.map((route) => ({
                  value: route.id,
                  label: `${route.code} — ${route.name} (${route.stopCount} stops)`,
                })),
              },
              {
                name: "stationId",
                label: "Station",
                type: "select",
                required: true,
                colSpan: 2,
                options: stations.map((station) => ({
                  value: station.id,
                  label: `${station.code} — ${station.name}`,
                })),
              },
              {
                name: "distanceKm",
                label: "Cumulative distance (km)",
                type: "number",
                min: 0,
                required: true,
                help: "Must be greater than the route's current last stop distance.",
              },
              {
                name: "scheduledOffsetMinutes",
                label: "Offset from departure (min)",
                type: "number",
                min: 0,
                required: true,
                help: "Must be greater than the route's current last offset.",
              },
            ]}
          />
        </div>
      </Panel>

      <Panel className="p-5">
        <PanelHeader
          title="Stations"
          description={`${matchingStations.length} of ${stations.length} station${stations.length === 1 ? "" : "s"} shown${stationQuery ? ` for “${stationQuery}”` : ""}. Showing up to ${STATIONS_SHOWN}.`}
        />
        <form method="get" className="mt-4 flex flex-wrap items-end gap-3" role="search">
          <div className="min-w-64 flex-1">
            <label htmlFor="network-station-search" className="rv-label">
              Search stations
            </label>
            <Input
              id="network-station-search"
              name="sq"
              defaultValue={stationQuery}
              placeholder="Code, name, city or state"
              type="search"
            />
          </div>
          {q ? <input type="hidden" name="q" value={q} /> : null}
          <Button type="submit" size="md">
            <Search aria-hidden="true" className="h-4 w-4" />
            Search stations
          </Button>
          {stationQuery ? (
            <Button asChild variant="outline" size="md">
              <a href={q ? `/admin/network?q=${encodeURIComponent(q)}` : "/admin/network"}>Clear</a>
            </Button>
          ) : null}
        </form>
        {stations.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="No stations yet"
              description="Create at least two stations, then build a route from them."
              icon={<Map className="h-5 w-5" />}
            />
          </div>
        ) : stationRows.length === 0 ? (
          <p className="mt-4 rounded-small border border-dashed border-line-light p-4 text-sm text-ink-muted">
            No stations match that search.
          </p>
        ) : (
          <div className="rv-scroll mt-4">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <caption className="sr-only">Stations in the network</caption>
              <thead className="text-[10px] uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th scope="col" className="py-2">Code</th>
                  <th scope="col" className="py-2">Station</th>
                  <th scope="col" className="py-2">City</th>
                  <th scope="col" className="py-2">State</th>
                  <th scope="col" className="py-2">Timezone</th>
                </tr>
              </thead>
              <tbody>
                {stationRows.map((station) => (
                  <tr key={station.id} className="border-t border-line-light/70">
                    <td className="rv-mono py-2.5 font-semibold">{station.code}</td>
                    <td className="py-2.5">{station.name}</td>
                    <td className="py-2.5 text-xs">{station.city}</td>
                    <td className="py-2.5 text-xs">{station.state}</td>
                    <td className="py-2.5 text-xs text-ink-muted">{station.timezone}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel className="p-5">
        <PanelHeader
          title="Routes"
          description={`${routePage.total} route${routePage.total === 1 ? "" : "s"}${q ? ` matching “${q}”` : ""}. Showing page ${routePage.page} of ${totalPages}.`}
          icon={<TrainFront className="h-4 w-4" />}
        />
        <form method="get" className="mt-4 flex flex-wrap items-end gap-3" role="search">
          <div className="min-w-64 flex-1">
            <label htmlFor="network-route-search" className="rv-label">
              Search routes
            </label>
            <Input
              id="network-route-search"
              name="q"
              defaultValue={q}
              placeholder="Route code or name"
              type="search"
            />
          </div>
          {stationQuery ? <input type="hidden" name="sq" value={stationQuery} /> : null}
          <Button type="submit" size="md">
            <Search aria-hidden="true" className="h-4 w-4" />
            Search routes
          </Button>
          {q ? (
            <Button asChild variant="outline" size="md">
              <a href={stationQuery ? `/admin/network?sq=${encodeURIComponent(stationQuery)}` : "/admin/network"}>
                Clear
              </a>
            </Button>
          ) : null}
        </form>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-ink-muted">
            Page {routePage.page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            {routePage.page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={hrefForPage(routePage.page - 1)}>Previous</Link>
              </Button>
            ) : null}
            {routePage.page < totalPages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={hrefForPage(routePage.page + 1)}>Next</Link>
              </Button>
            ) : null}
          </div>
        </div>
      </Panel>

      <div className="space-y-4">
        {routePage.routes.length === 0 ? (
          <Panel className="p-5">
            <EmptyState
              title={routePage.total === 0 ? "No routes yet" : "No routes on this page"}
              description={
                routePage.total === 0
                  ? "Create a route, then append its stops in travel order."
                  : "Go back to the first page or search for another route code."
              }
              icon={<TrainFront className="h-5 w-5" />}
            />
          </Panel>
        ) : (
          routePage.routes.map((route) => (
            <Panel key={route.id} className="p-5">
              <PanelHeader
                title={
                  <span>
                    {route.code}
                    <span className="ml-2 text-sm font-normal text-ink-muted">{route.name}</span>
                  </span>
                }
                description={
                  route.description ??
                  `${route.stops.length} stop${route.stops.length === 1 ? "" : "s"}. Segments are half-open ranges between consecutive stops.`
                }
                icon={<TrainFront className="h-4 w-4" />}
              />

              {route.stops.length > 0 ? (
                <ol className="mt-4 flex flex-wrap items-center gap-2">
                  {route.stops.map((stop, index) => (
                    <li key={stop.stationId} className="flex items-center gap-2">
                      <div className="rounded-chip border border-line-light bg-subtle/60 px-3 py-2">
                        <p className="rv-mono text-[10px] text-ink-muted">STOP {index}</p>
                        <p className="text-sm font-semibold">{stop.code}</p>
                        <p className="text-[10px] text-ink-muted">
                          {stop.distanceKm} km · +{stop.offsetMinutes} min
                        </p>
                      </div>
                      {index < route.stops.length - 1 ? (
                        <span aria-hidden="true" className="text-ink-muted">→</span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-4 rounded-small border border-dashed border-line-light p-4 text-sm text-ink-muted">
                  No stops yet. Use “Append a stop” above to add the first station.
                </p>
              )}
            </Panel>
          ))
        )}
      </div>
    </div>
  );
}
