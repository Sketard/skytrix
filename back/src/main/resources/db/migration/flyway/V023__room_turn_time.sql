-- Booster rooms pick the turn time of their duel (quick duels pass it per
-- request). NULL = duel-server default.
ALTER TABLE room ADD COLUMN turn_time_secs INTEGER;
