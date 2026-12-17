CREATE INDEX "bookings_run_status_idx" ON "bookings" USING btree ("run_id","status");--> statement-breakpoint
CREATE INDEX "bookings_created_idx" ON "bookings" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "seat_holds_run_status_expiry_idx" ON "seat_holds" USING btree ("run_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "train_runs_departure_idx" ON "train_runs" USING btree ("departure_at");--> statement-breakpoint
CREATE INDEX "trains_route_idx" ON "trains" USING btree ("route_id");