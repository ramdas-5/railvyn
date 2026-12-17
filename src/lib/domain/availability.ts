import { cache } from "react";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db";
import {
  coachTemplates,
  fares,
  routeStops,
  runCoaches,
  routes,
  runSeats,
  stations,
  trainRuns,
  trains,
  type BerthType,
  type TravelClass,
} from "@/db/schema";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { distanceFare } from "./fare";

export type SeatStatus = "available" | "held" | "booked";

export type SeatView = {
  id: string;
  coachId: string;
  coachCode: string;
  coachPosition: number;
  seatNumber: number;
  berthType: BerthType;
  deck: string;
  rowIndex: number;
  positionInRow: number;
  isAccessible: boolean;
  status: SeatStatus;
  /** Free for this leg, but already sold or held on a different leg. */
  bookedOnOtherLegs: boolean;
};

export type CoachView = {
  id: string;
  code: string;
  position: number;
  travelClass: TravelClass;
  templateName: string;
  layoutStyle: string;
  seats: SeatView[];
};

export type ClassAvailability = {
  travelClass: TravelClass;
  totalSeats: number;
  availableSeats: number;
};

export type JourneyStop = {
  stopIndex: number;
  stationId: string;
  code: string;
  name: string;
  city: string;
  state: string;
  distanceKm: number;
  offsetMinutes: number;
};

export type RunDetails = {
  run: {
    id: string;
    serviceDate: string;
    departureAt: Date;
    arrivalAt: Date;
    status: "scheduled" | "disrupted" | "cancelled" | "completed";
    notes: string | null;
  };
  train: { id: string; code: string; name: string; routeId: string };
  route: { id: string; code: string; name: string; description: string | null };
  stops: JourneyStop[];
  coaches: CoachView[];
  classes: ClassAvailability[];
};

export type JourneySearchResult = {
  runId: string;
  serviceDate: string;
  departureAt: Date;
  arrivalAt: Date;
  status: RunDetails["run"]["status"];
  notes: string | null;
  trainCode: string;
  trainName: string;
  routeName: string;
  fromStop: JourneyStop;
  toStop: JourneyStop;
  durationMinutes: number;
  distanceKm: number;
  classes: Array<ClassAvailability & { farePaise: number }>;
};

export type ClaimRow = {
  runSeatId: string;
  segmentIndex: number;
  holdId: string | null;
  bookingId: string | null;
  holdStatus: string | null;
  holdExpiresAt: Date | string | null;
};

export function claimIsLive(claim: ClaimRow, now = new Date()): boolean {
  if (claim.bookingId) return true;
  if (!claim.holdId) return false;
  return (
    claim.holdStatus === "active" &&
    claim.holdExpiresAt !== null &&
    new Date(claim.holdExpiresAt).getTime() > now.getTime()
  );
}

export function claimOverlaps(
  claim: ClaimRow,
  fromStopIndex: number,
  toStopIndex: number,
  now = new Date(),
): boolean {
  return (
    claim.segmentIndex >= fromStopIndex &&
    claim.segmentIndex < toStopIndex &&
    claimIsLive(claim, now)
  );
}

export async function loadRunClaims(
  runId: string,
  executor?: DbExecutor,
): Promise<ClaimRow[]> {
  const db = executor ?? getDb();
  return (await db.execute(sql`
    select c.run_seat_id as "runSeatId",
           c.segment_index as "segmentIndex",
           c.hold_id as "holdId",
           c.booking_id as "bookingId",
           h.status as "holdStatus",
           h.expires_at as "holdExpiresAt"
    from seat_segment_claims c
    left join seat_holds h on h.id = c.hold_id
    join run_seats rs on rs.id = c.run_seat_id
    join run_coaches rc on rc.id = rs.run_coach_id
    where rc.run_id = ${runId}
  `)) as unknown as ClaimRow[];
}

type RunRow = {
  run: {
    id: string;
    serviceDate: string;
    departureAt: Date;
    arrivalAt: Date;
    status: "scheduled" | "disrupted" | "cancelled" | "completed";
    notes: string | null;
  };
  train: { id: string; code: string; name: string; routeId: string };
  route: { id: string; code: string; name: string; description: string | null };
  stopCount: number;
};

type StopRow = {
  stopIndex: number;
  stationId: string;
  code: string;
  name: string;
  city: string;
  state: string;
  distanceKm: number;
  offsetMinutes: number;
};

type SearchStopRow = StopRow & { routeId: string };

type SeatRow = {
  seatId: string;
  coachId: string;
  coachCode: string;
  coachPosition: number;
  travelClass: TravelClass;
  templateName: string;
  layoutStyle: string;
  seatNumber: number;
  berthType: BerthType;
  deck: string;
  rowIndex: number;
  positionInRow: number;
  isAccessible: boolean;
};

const loadRunRow = cache(async (runId: string, executor?: DbExecutor): Promise<RunRow | undefined> => {
  const db = executor ?? getDb();
  const [runRow] = await db
    .select({
      run: {
        id: trainRuns.id,
        serviceDate: trainRuns.serviceDate,
        departureAt: trainRuns.departureAt,
        arrivalAt: trainRuns.arrivalAt,
        status: trainRuns.status,
        notes: trainRuns.notes,
      },
      train: {
        id: trains.id,
        code: trains.code,
        name: trains.name,
        routeId: trains.routeId,
      },
      route: {
        id: routes.id,
        code: routes.code,
        name: routes.name,
        description: routes.description,
      },
      stopCount: sql`(select count(*)::int from route_stops rs where rs.route_id = routes.id)`.as("stopCount"),
    })
    .from(trainRuns)
    .innerJoin(trains, eq(trainRuns.trainId, trains.id))
    .innerJoin(routes, eq(trains.routeId, routes.id))
    .where(eq(trainRuns.id, runId))
    .limit(1);
  return (runRow as RunRow | undefined) ?? undefined;
});

/** Loads every independent dataset for a run in parallel instead of sequentially. */
async function loadRunBundle(
  runId: string,
  executor?: DbExecutor,
  leg?: { fromStopIndex: number; toStopIndex: number },
): Promise<{
  runRow: RunRow;
  stopRows: StopRow[];
  seatRows: SeatRow[];
  claimRows: ClaimRow[];
  availability?: ClassAvailability[];
  fromStopIndex: number;
  toStopIndex: number;
  faresByClass?: Map<TravelClass, number>;
}> {
  const db = executor ?? getDb();
  const runRow = await loadRunRow(runId, executor);
  if (!runRow) throw new NotFoundError("That train run could not be found.");

  const lastIndex = Math.max(0, runRow.stopCount - 1);
  const fromStopIndex = leg
    ? Math.min(Math.max(0, leg.fromStopIndex), Math.max(0, lastIndex - 1))
    : 0;
  const toStopIndex = leg
    ? Math.min(Math.max(fromStopIndex + 1, leg.toStopIndex), lastIndex)
    : lastIndex;

  const fareRowsQuery = leg
    ? db
        .select({
          travelClass: fares.travelClass,
          amountPaise: fares.amountPaise,
        })
        .from(fares)
        .where(
          and(
            eq(fares.routeId, runRow.route.id),
            eq(fares.fromStopIndex, fromStopIndex),
            eq(fares.toStopIndex, toStopIndex),
          ),
        )
    : Promise.resolve<Array<{ travelClass: TravelClass; amountPaise: number }>>([]);

  const [stopRows, seatRows, claimRows, availability, fareRows] = await Promise.all([
    db
      .select({
        stopIndex: routeStops.stopIndex,
        stationId: stations.id,
        code: stations.code,
        name: stations.name,
        city: stations.city,
        state: stations.state,
        distanceKm: routeStops.distanceKm,
        offsetMinutes: routeStops.scheduledOffsetMinutes,
      })
      .from(routeStops)
      .innerJoin(stations, eq(routeStops.stationId, stations.id))
      .where(eq(routeStops.routeId, runRow.route.id))
      .orderBy(routeStops.stopIndex),
    db
      .select({
        seatId: runSeats.id,
        coachId: runCoaches.id,
        coachCode: runCoaches.coachCode,
        coachPosition: runCoaches.position,
        travelClass: runCoaches.travelClass,
        templateName: coachTemplates.name,
        layoutStyle: coachTemplates.layoutStyle,
        seatNumber: runSeats.seatNumber,
        berthType: runSeats.berthType,
        deck: runSeats.deck,
        rowIndex: runSeats.rowIndex,
        positionInRow: runSeats.positionInRow,
        isAccessible: runSeats.isAccessible,
      })
      .from(runSeats)
      .innerJoin(runCoaches, eq(runSeats.runCoachId, runCoaches.id))
      .innerJoin(coachTemplates, eq(runCoaches.templateId, coachTemplates.id))
      .where(eq(runCoaches.runId, runId))
      .orderBy(
        runCoaches.position,
        runSeats.rowIndex,
        runSeats.positionInRow,
        runSeats.seatNumber,
      ),
    loadRunClaims(runId, executor),
    leg ? getClassAvailability(runId, fromStopIndex, toStopIndex, executor) : Promise.resolve(undefined),
    fareRowsQuery,
  ]);

  const faresByClass = leg
    ? buildFaresByClass(fareRows, seatRows, stopRows, fromStopIndex, toStopIndex)
    : undefined;

  return {
    runRow,
    stopRows,
    seatRows,
    claimRows,
    availability,
    fromStopIndex,
    toStopIndex,
    faresByClass,
  };
}

function buildFaresByClass(
  fareRows: Array<{ travelClass: TravelClass; amountPaise: number }>,
  seatRows: SeatRow[],
  stopRows: StopRow[],
  fromIndex: number,
  toIndex: number,
): Map<TravelClass, number> {
  const explicit = new Map(fareRows.map((row) => [row.travelClass, row.amountPaise] as const));
  const fromStop = stopRows.find((stop) => stop.stopIndex === fromIndex);
  const toStop = stopRows.find((stop) => stop.stopIndex === toIndex);
  const distanceKm = fromStop && toStop ? toStop.distanceKm - fromStop.distanceKm : 0;
  const fares = new Map<TravelClass, number>();
  for (const row of seatRows) {
    if (fares.has(row.travelClass)) continue;
    fares.set(
      row.travelClass,
      explicit.get(row.travelClass) ?? distanceFare(distanceKm, row.travelClass),
    );
  }
  return fares;
}

function assembleRunDetails(
  runRow: RunRow,
  stopRows: StopRow[],
  seatRows: SeatRow[],
  claimRows: ClaimRow[],
): RunDetails {
  const now = new Date();
  const claimsBySeat = new Map<string, ClaimRow[]>();
  for (const claim of claimRows) {
    if (!claimIsLive(claim, now)) continue;
    const existing = claimsBySeat.get(claim.runSeatId);
    if (existing) existing.push(claim);
    else claimsBySeat.set(claim.runSeatId, [claim]);
  }

  const coachMap = new Map<string, CoachView>();
  for (const row of seatRows) {
    let coach = coachMap.get(row.coachId);
    if (!coach) {
      coach = {
        id: row.coachId,
        code: row.coachCode,
        position: row.coachPosition,
        travelClass: row.travelClass,
        templateName: row.templateName,
        layoutStyle: row.layoutStyle,
        seats: [],
      };
      coachMap.set(row.coachId, coach);
    }
    const conflicts = claimsBySeat.get(row.seatId) ?? [];
    coach.seats.push({
      id: row.seatId,
      coachId: row.coachId,
      coachCode: row.coachCode,
      coachPosition: row.coachPosition,
      seatNumber: row.seatNumber,
      berthType: row.berthType,
      deck: row.deck,
      rowIndex: row.rowIndex,
      positionInRow: row.positionInRow,
      isAccessible: row.isAccessible,
      status: conflicts.some((claim) => claim.bookingId)
        ? "booked"
        : conflicts.length > 0
          ? "held"
          : "available",
      bookedOnOtherLegs: conflicts.length > 0,
    });
  }

  const coaches = [...coachMap.values()].sort((a, b) => a.position - b.position);
  return {
    run: runRow.run,
    train: runRow.train,
    route: runRow.route,
    stops: stopRows,
    coaches,
    classes: classesFromCoaches(coaches),
  };
}

/** Loads network, coach and seat inventory for one dated run. */
export async function getRunDetails(
  runId: string,
  executor?: DbExecutor,
): Promise<RunDetails> {
  const bundle = await loadRunBundle(runId, executor);
  return assembleRunDetails(bundle.runRow, bundle.stopRows, bundle.seatRows, bundle.claimRows);
}

/** Run details plus journey-specific availability, clamped to valid stops. */
export async function getRunDetailsWithLeg(
  runId: string,
  requestedFrom: number,
  requestedTo: number,
  executor?: DbExecutor,
): Promise<{
  details: RunDetails;
  availability: ClassAvailability[];
  claims: ClaimRow[];
  faresByClass: Map<TravelClass, number>;
  fromStopIndex: number;
  toStopIndex: number;
}> {
  const bundle = await loadRunBundle(runId, executor, {
    fromStopIndex: requestedFrom,
    toStopIndex: requestedTo,
  });
  if (!bundle.availability || !bundle.faresByClass) {
    throw new Error("Run leg data was not loaded.");
  }
  return {
    details: assembleRunDetails(bundle.runRow, bundle.stopRows, bundle.seatRows, bundle.claimRows),
    availability: bundle.availability,
    claims: bundle.claimRows,
    faresByClass: bundle.faresByClass,
    fromStopIndex: bundle.fromStopIndex,
    toStopIndex: bundle.toStopIndex,
  };
}

/** Lightweight run header used by metadata, avoiding the full seat inventory. */
export async function getRunSummary(
  runId: string,
): Promise<{ id: string; trainCode: string; trainName: string; routeCode: string }> {
  const runRow = await loadRunRow(runId);
  if (!runRow) throw new NotFoundError("That train run could not be found.");
  return {
    id: runRow.run.id,
    trainCode: runRow.train.code,
    trainName: runRow.train.name,
    routeCode: runRow.route.code,
  };
}

function classesFromCoaches(coaches: CoachView[]): ClassAvailability[] {
  const map = new Map<TravelClass, ClassAvailability>();
  for (const coach of coaches) {
    const entry = map.get(coach.travelClass) ?? {
      travelClass: coach.travelClass,
      totalSeats: 0,
      availableSeats: 0,
    };
    entry.totalSeats += coach.seats.length;
    map.set(coach.travelClass, entry);
  }
  return [...map.values()].sort((a, b) => a.travelClass.localeCompare(b.travelClass));
}

/**
 * Derives journey-specific availability for the interactive coach map.
 * This is display data only; the allocation transaction revalidates claims.
 */
export async function getSeatMapForLeg(
  runId: string,
  fromStopIndex: number,
  toStopIndex: number,
  travelClass: TravelClass,
): Promise<{
  details: RunDetails;
  coaches: CoachView[];
  classAvailability: ClassAvailability;
  faresByClass: Map<TravelClass, number>;
}> {
  const leg = await getRunDetailsWithLeg(runId, fromStopIndex, toStopIndex);
  if (
    !Number.isInteger(fromStopIndex) ||
    !Number.isInteger(toStopIndex) ||
    leg.fromStopIndex !== fromStopIndex ||
    leg.toStopIndex !== toStopIndex
  ) {
    throw new ValidationError("Choose a valid boarding and alighting station.");
  }
  const { details, claims: claimRows, faresByClass } = leg;

  const now = new Date();
  const claimsBySeat = new Map<string, ClaimRow[]>();
  for (const claim of claimRows) {
    const seatClaims = claimsBySeat.get(claim.runSeatId);
    if (seatClaims) seatClaims.push(claim);
    else claimsBySeat.set(claim.runSeatId, [claim]);
  }

  const coaches = details.coaches
    .filter((coach) => coach.travelClass === travelClass)
    .map((coach) => ({
      ...coach,
      seats: coach.seats.map((seat) => {
        const seatClaims = claimsBySeat.get(seat.id) ?? [];
        const liveConflicts = seatClaims.filter((claim) =>
          claimOverlaps(claim, fromStopIndex, toStopIndex, now),
        );
        const otherLeg = seatClaims.some(
          (claim) =>
            !(
              claim.segmentIndex >= fromStopIndex &&
              claim.segmentIndex < toStopIndex
            ) && claimIsLive(claim, now),
        );
        const status: SeatStatus = liveConflicts.some((claim) => claim.bookingId)
          ? "booked"
          : liveConflicts.length > 0
            ? "held"
            : "available";
        return { ...seat, status, bookedOnOtherLegs: otherLeg };
      }),
    }));

  const allSeats = coaches.flatMap((coach) => coach.seats);
  return {
    details,
    coaches,
    classAvailability: {
      travelClass,
      totalSeats: allSeats.length,
      availableSeats: allSeats.filter((seat) => seat.status === "available").length,
    },
    faresByClass,
  };
}

/** SQL aggregate used by search and the availability API. */
export async function getClassAvailability(
  runId: string,
  fromStopIndex: number,
  toStopIndex: number,
  executor?: DbExecutor,
): Promise<ClassAvailability[]> {
  const db = executor ?? getDb();
  return (await db.execute(sql`
    select rc.travel_class as "travelClass",
           count(rs.id)::int as "totalSeats",
           count(rs.id) filter (where not exists (
             select 1
             from seat_segment_claims c
             left join seat_holds h on h.id = c.hold_id
             where c.run_seat_id = rs.id
               and c.segment_index >= ${fromStopIndex}
               and c.segment_index < ${toStopIndex}
               and (c.booking_id is not null
                    or (c.hold_id is not null and h.status = 'active' and h.expires_at > now()))
           ))::int as "availableSeats"
    from run_seats rs
    join run_coaches rc on rc.id = rs.run_coach_id
    where rc.run_id = ${runId}
    group by rc.travel_class
    order by rc.travel_class
  `)) as unknown as ClassAvailability[];
}

export type SearchInput = {
  fromStationId: string;
  toStationId: string;
  serviceDate: string;
  travelClass?: TravelClass | "any";
  passengers?: number;
};

/** Finds dated runs with valid ordered stop pairs and journey-specific seats. */
export async function searchJourneys(
  input: SearchInput,
  executor?: DbExecutor,
): Promise<JourneySearchResult[]> {
  const db = executor ?? getDb();
  if (input.fromStationId === input.toStationId) {
    throw new ValidationError("Boarding and destination stations must be different.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.serviceDate)) {
    throw new ValidationError("Choose a valid journey date.");
  }

  const [fromStops, toStops] = await Promise.all([
    db
      .select({ routeId: routeStops.routeId, stopIndex: routeStops.stopIndex })
      .from(routeStops)
      .where(eq(routeStops.stationId, input.fromStationId))
      .orderBy(routeStops.stopIndex),
    db
      .select({ routeId: routeStops.routeId, stopIndex: routeStops.stopIndex })
      .from(routeStops)
      .where(eq(routeStops.stationId, input.toStationId))
      .orderBy(routeStops.stopIndex),
  ]);

  const pairsByRoute = new Map<string, { fromIndex: number; toIndex: number }>();
  for (const from of fromStops) {
    const to = toStops.find(
      (candidate) =>
        candidate.routeId === from.routeId && candidate.stopIndex > from.stopIndex,
    );
    if (to) {
      pairsByRoute.set(from.routeId, { fromIndex: from.stopIndex, toIndex: to.stopIndex });
    }
  }
  if (pairsByRoute.size === 0) return [];

  // Only fetch runs on routes that actually contain both stations. With hourly
  // all-pairs service this avoids loading every run for the selected date.
  const candidateRuns = await db
    .select({
      runId: trainRuns.id,
      serviceDate: trainRuns.serviceDate,
      departureAt: trainRuns.departureAt,
      arrivalAt: trainRuns.arrivalAt,
      status: trainRuns.status,
      notes: trainRuns.notes,
      trainCode: trains.code,
      trainName: trains.name,
      routeId: routes.id,
      routeName: routes.name,
    })
    .from(trainRuns)
    .innerJoin(trains, eq(trainRuns.trainId, trains.id))
    .innerJoin(routes, eq(trains.routeId, routes.id))
    .where(
      and(
        eq(trainRuns.serviceDate, input.serviceDate),
        sql`${trainRuns.status} <> 'cancelled'`,
        sql`${trainRuns.departureAt} > now()`,
        inArray(trains.routeId, [...pairsByRoute.keys()]),
      ),
    )
    .orderBy(trainRuns.departureAt);

  if (candidateRuns.length === 0) return [];

  const runPairs = candidateRuns.map((run) => ({
    runId: run.runId,
    routeId: run.routeId,
    fromIndex: pairsByRoute.get(run.routeId)!.fromIndex,
    toIndex: pairsByRoute.get(run.routeId)!.toIndex,
  }));
  const uniqueRoutes = [
    ...new Map(runPairs.map((pair) => [pair.routeId, pair])).values(),
  ];

  // One aggregate query for every candidate run's per-class occupancy, and one
  // fare lookup for every (route, segment) combination actually needed.
  // This replaces the previous per-run / per-class query fan-out.
  const [availabilityRows, fareRows, stopRows] = await Promise.all([
    (await db.execute(sql`
      select rc.run_id as "runId",
             rc.travel_class as "travelClass",
             count(rs.id)::int as "totalSeats",
             count(rs.id) filter (where not exists (
               select 1
               from seat_segment_claims c
               left join seat_holds h on h.id = c.hold_id
               where c.run_seat_id = rs.id
                 and c.segment_index >= v.from_index
                 and c.segment_index < v.to_index
                 and (c.booking_id is not null
                      or (c.hold_id is not null and h.status = 'active' and h.expires_at > now()))
             ))::int as "availableSeats"
      from run_seats rs
      join run_coaches rc on rc.id = rs.run_coach_id
      join (values ${sql.join(
        runPairs.map(
          (pair) => sql`(${pair.runId}::uuid, ${pair.fromIndex}::int, ${pair.toIndex}::int)`,
        ),
        sql`, `,
      )}) as v(run_id, from_index, to_index) on v.run_id = rc.run_id
      group by rc.run_id, rc.travel_class, v.from_index, v.to_index
      order by rc.run_id, rc.travel_class
    `)) as unknown as Array<{
      runId: string;
      travelClass: TravelClass;
      totalSeats: number;
      availableSeats: number;
    }>,

    (await db.execute(sql`
      select f.route_id as "routeId",
             f.travel_class as "travelClass",
             f.from_stop_index as "fromStopIndex",
             f.to_stop_index as "toStopIndex",
             f.amount_paise as "amountPaise"
      from fares f
      join (values ${sql.join(
        uniqueRoutes.map(
          (pair) => sql`(${pair.routeId}::uuid, ${pair.fromIndex}::int, ${pair.toIndex}::int)`,
        ),
        sql`, `,
      )}) as v(route_id, from_index, to_index)
        on f.route_id = v.route_id
       and f.from_stop_index = v.from_index
       and f.to_stop_index = v.to_index
    `)) as unknown as Array<{
      routeId: string;
      travelClass: TravelClass;
      fromStopIndex: number;
      toStopIndex: number;
      amountPaise: number;
    }>,

    (await db.execute(sql`
      select rs.route_id as "routeId",
             rs.stop_index as "stopIndex",
             rs.distance_km as "distanceKm",
             s.id as "stationId",
             s.code,
             s.name,
             s.city,
             s.state,
             rs.scheduled_offset_minutes as "offsetMinutes"
      from route_stops rs
      join stations s on s.id = rs.station_id
      join (values ${sql.join(
        uniqueRoutes.map((pair) => sql`(${pair.routeId}::uuid)`),
        sql`, `,
      )}) as v(route_id) on rs.route_id = v.route_id
      order by rs.route_id, rs.stop_index
    `)) as unknown as SearchStopRow[],
  ]);

  const availabilityByRun = new Map<string, typeof availabilityRows>();
  for (const row of availabilityRows) {
    const list = availabilityByRun.get(row.runId);
    if (list) list.push(row);
    else availabilityByRun.set(row.runId, [row]);
  }

  const fareByKey = new Map<string, number>();
  for (const row of fareRows) {
    fareByKey.set(
      `${row.routeId}|${row.travelClass}|${row.fromStopIndex}|${row.toStopIndex}`,
      row.amountPaise,
    );
  }

  const stopsByRoute = new Map<string, SearchStopRow[]>();
  for (const stop of stopRows) {
    const list = stopsByRoute.get(stop.routeId);
    if (list) list.push(stop);
    else stopsByRoute.set(stop.routeId, [stop]);
  }

  const results: JourneySearchResult[] = [];
  for (const run of candidateRuns) {
    const pair = pairsByRoute.get(run.routeId)!;
    const routeStops = stopsByRoute.get(run.routeId) ?? [];
    const fromStop = routeStops.find((stop) => stop.stopIndex === pair.fromIndex);
    const toStop = routeStops.find((stop) => stop.stopIndex === pair.toIndex);
    if (!fromStop || !toStop) continue;

    const entries = (availabilityByRun.get(run.runId) ?? [])
      .slice()
      .sort((a, b) => a.travelClass.localeCompare(b.travelClass));

    const classes: JourneySearchResult["classes"] = [];
    for (const entry of entries) {
      if (
        input.travelClass &&
        input.travelClass !== "any" &&
        entry.travelClass !== input.travelClass
      ) {
        continue;
      }
      if ((input.passengers ?? 1) > entry.availableSeats) continue;
      const farePaise =
        fareByKey.get(
          `${run.routeId}|${entry.travelClass}|${pair.fromIndex}|${pair.toIndex}`,
        ) ??
        distanceFare(toStop.distanceKm - fromStop.distanceKm, entry.travelClass);
      classes.push({ ...entry, farePaise });
    }
    if (classes.length === 0) continue;

    results.push({
      runId: run.runId,
      serviceDate: run.serviceDate,
      departureAt: run.departureAt,
      arrivalAt: run.arrivalAt,
      status: run.status,
      notes: run.notes,
      trainCode: run.trainCode,
      trainName: run.trainName,
      routeName: run.routeName,
      fromStop,
      toStop,
      durationMinutes: toStop.offsetMinutes - fromStop.offsetMinutes,
      distanceKm: toStop.distanceKm - fromStop.distanceKm,
      classes,
    });
  }

  return results;
}

export async function getStations(executor?: DbExecutor) {
  const db = executor ?? getDb();
  return db
    .select({
      id: stations.id,
      code: stations.code,
      name: stations.name,
      city: stations.city,
    })
    .from(stations)
    .orderBy(stations.name);
}

/** Journey-specific class summary for an entire run (used by operator views). */
export async function getRunClassOccupancy(runId: string) {
  const details = await getRunDetails(runId);
  const segments = Math.max(1, details.stops.length - 1);
  const byClass = await getClassAvailability(runId, 0, segments);
  return { details, byClass };
}
