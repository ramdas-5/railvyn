DROP INDEX "train_runs_service_date_idx";--> statement-breakpoint
CREATE INDEX "fares_route_pair_idx" ON "fares" USING btree ("route_id","from_stop_index","to_stop_index");--> statement-breakpoint
CREATE INDEX "route_stops_station_lookup_idx" ON "route_stops" USING btree ("station_id","route_id","stop_index");--> statement-breakpoint
CREATE INDEX "train_runs_service_date_departure_idx" ON "train_runs" USING btree ("service_date","departure_at");