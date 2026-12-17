import { ArrowRight, ChevronDown, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDuration, formatTime } from "@/lib/datetime";
import type { JourneyStop } from "@/lib/domain/availability";

const COMPACT_STOP_LIMIT = 8;

function StopRow({
  stop,
  time,
  isOrigin,
  isDestination,
}: {
  stop: JourneyStop;
  time: string;
  isOrigin: boolean;
  isDestination: boolean;
}) {
  return (
    <li className="flex items-start gap-2.5 py-2.5">
      <span
        aria-hidden="true"
        className={cn(
          "mt-1 grid h-4 w-4 shrink-0 place-items-center rounded-full border",
          isOrigin
            ? "border-accent-ink bg-accent"
            : isDestination
              ? "border-danger-ink/40 bg-danger"
              : "border-line-light bg-panel",
        )}
      >
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            isOrigin ? "bg-accent-ink" : isDestination ? "bg-danger-ink" : "bg-ink-muted",
          )}
        />
      </span>
      <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <span
          className={cn(
            "rv-mono text-xs font-semibold",
            isOrigin || isDestination ? "text-ink" : "text-ink-muted",
          )}
        >
          {time}
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold leading-snug">
            {stop.code}
            {isOrigin ? (
              <span className="rounded-full bg-accent px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-accent-ink">
                Boarding
              </span>
            ) : null}
            {isDestination ? (
              <span className="rounded-full bg-danger px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-danger-ink">
                Alighting
              </span>
            ) : null}
          </p>
          <p className="truncate text-xs text-ink-muted" title={stop.name}>
            {stop.name}
          </p>
        </div>
        <span className="rv-mono col-span-2 text-[11px] text-ink-muted sm:col-span-1 sm:text-right">
          {stop.distanceKm} km
        </span>
      </div>
    </li>
  );
}

export function JourneyTimeline({
  stops,
  departureAt,
  fromStopIndex,
  toStopIndex,
}: {
  stops: JourneyStop[];
  departureAt: Date;
  fromStopIndex: number;
  toStopIndex: number;
}) {
  const base = new Date(departureAt).getTime();
  const selected = stops.filter(
    (stop) => stop.stopIndex >= fromStopIndex && stop.stopIndex <= toStopIndex,
  );
  if (selected.length === 0) return null;

  const origin = selected[0]!;
  const destination = selected[selected.length - 1]!;
  const durationMinutes = destination.offsetMinutes - origin.offsetMinutes;
  const distanceKm = destination.distanceKm - origin.distanceKm;
  const originTime = formatTime(new Date(base + origin.offsetMinutes * 60_000));
  const destinationTime = formatTime(new Date(base + destination.offsetMinutes * 60_000));
  const intermediateCount = Math.max(0, selected.length - 2);
  const manyStops = selected.length > COMPACT_STOP_LIMIT;
  const stopTime = (stop: JourneyStop) =>
    formatTime(new Date(base + stop.offsetMinutes * 60_000));

  return (
    <div className="min-w-0 max-w-full">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-small border border-line-light bg-white/55 p-3 sm:gap-4 sm:p-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-accent-ink">
            Boarding
          </p>
          <p className="rv-mono mt-1 text-lg font-semibold sm:text-xl">{originTime}</p>
          <p className="mt-0.5 truncate text-sm font-semibold">{origin.code}</p>
          <p className="line-clamp-2 text-xs text-ink-muted">{origin.name}</p>
        </div>
        <div className="flex min-w-0 flex-col items-center text-center text-[10px] uppercase tracking-[0.08em] text-ink-muted">
          <span className="whitespace-nowrap">{formatDuration(durationMinutes)}</span>
          <div className="rv-rail-line my-1.5 h-0.5 w-10 sm:w-20" aria-hidden="true" />
          <span className="whitespace-nowrap">{distanceKm} km</span>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-danger-ink">
            Alighting
          </p>
          <p className="rv-mono mt-1 text-lg font-semibold sm:text-xl">{destinationTime}</p>
          <p className="mt-0.5 truncate text-sm font-semibold">{destination.code}</p>
          <p className="line-clamp-2 text-xs text-ink-muted">{destination.name}</p>
        </div>
      </div>

      {selected.length > 2 && manyStops ? (
        <details className="group mt-4 rounded-small border border-line-light bg-white/40">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-1.5">
              Stops on this leg
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-180"
              />
            </span>
            <span className="text-xs font-normal text-ink-muted">
              {selected.length} stops · {intermediateCount} intermediate · open list
            </span>
          </summary>
          <ol className="max-h-96 divide-y divide-line-light/70 overflow-y-auto border-t border-line-light px-4 py-1">
            {selected.map((stop) => (
              <StopRow
                key={stop.stopIndex}
                stop={stop}
                time={stopTime(stop)}
                isOrigin={stop.stopIndex === fromStopIndex}
                isDestination={stop.stopIndex === toStopIndex}
              />
            ))}
          </ol>
        </details>
      ) : null}

      {selected.length > 2 && !manyStops ? (
        <>
          <div
            className="rv-scroll mt-4 hidden pb-2 sm:block"
            role="region"
            aria-label="Journey stop timeline"
            tabIndex={0}
          >
            <ol className="flex min-w-max items-start gap-0">
              {selected.map((stop, index) => {
                const isOrigin = stop.stopIndex === fromStopIndex;
                const isDestination = stop.stopIndex === toStopIndex;
                const time = stopTime(stop);
                const next = selected[index + 1];
                const legMinutes = next ? next.offsetMinutes - stop.offsetMinutes : 0;
                return (
                  <li key={stop.stopIndex} className="flex items-start">
                    <div className="w-[8rem] sm:w-[9rem]">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "grid h-5 w-5 place-items-center rounded-full border",
                            isOrigin
                              ? "border-accent-ink bg-accent text-accent-ink"
                              : isDestination
                                ? "border-danger-ink/40 bg-danger text-danger-ink"
                                : "border-line-light bg-panel text-ink-muted",
                          )}
                        >
                          <MapPin className="h-2.5 w-2.5" />
                        </span>
                        <span
                          className={cn(
                            "rv-mono text-sm font-semibold",
                            isOrigin || isDestination ? "text-ink" : "text-ink-muted",
                          )}
                        >
                          {time}
                        </span>
                      </div>
                      <p
                        className={cn(
                          "mt-2 text-sm leading-snug",
                          isOrigin || isDestination
                            ? "font-semibold text-ink"
                            : "text-ink-muted",
                        )}
                      >
                        {stop.code}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">
                        {stop.name}
                      </p>
                      <p className="mt-1 text-[10px] uppercase tracking-wide text-ink-muted/80">
                        {stop.distanceKm} km
                      </p>
                      {isOrigin ? (
                        <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-accent-ink">
                          Boarding
                        </p>
                      ) : null}
                      {isDestination ? (
                        <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-danger-ink">
                          Alighting
                        </p>
                      ) : null}
                    </div>
                    {next ? (
                      <div className="flex w-[4rem] flex-col items-center px-1 pt-2 sm:w-[5rem]">
                        <div className="rv-rail-line h-0.5 w-full" aria-hidden="true" />
                        <span className="mt-1.5 whitespace-nowrap text-[10px] text-ink-muted">
                          {formatDuration(legMinutes)}
                        </span>
                        <span className="whitespace-nowrap text-[10px] text-ink-muted/70">
                          +{next.distanceKm - stop.distanceKm} km
                        </span>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </div>

          <ol className="mt-3 divide-y divide-line-light/70 rounded-small border border-line-light bg-white/40 px-4 sm:hidden">
            {selected.map((stop) => (
              <StopRow
                key={stop.stopIndex}
                stop={stop}
                time={stopTime(stop)}
                isOrigin={stop.stopIndex === fromStopIndex}
                isDestination={stop.stopIndex === toStopIndex}
              />
            ))}
          </ol>
        </>
      ) : null}

      <p className="mt-3 text-[11px] text-ink-muted">
        Times shown in Asia/Kolkata. Segment boundaries define which seats can be
        reused.
      </p>
    </div>
  );
}

export function JourneyMiniSummary({
  fromCode,
  toCode,
  fromTime,
  toTime,
  durationMinutes,
  className,
}: {
  fromCode: string;
  toCode: string;
  fromTime: string;
  toTime: string;
  durationMinutes: number;
  className?: string;
}) {
  return (
    <p className={cn("flex flex-wrap items-baseline gap-2 text-sm", className)}>
      <span className="rv-mono text-lg font-semibold">{fromTime}</span>
      <span className="font-semibold">{fromCode}</span>
      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 self-center text-ink-muted" />
      <span className="rv-mono text-lg font-semibold">{toTime}</span>
      <span className="font-semibold">{toCode}</span>
      <span className="text-xs text-ink-muted">{formatDuration(durationMinutes)}</span>
    </p>
  );
}
