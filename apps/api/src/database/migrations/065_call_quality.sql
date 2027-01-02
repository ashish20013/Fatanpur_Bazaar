-- v2 P12b (C173) — the call log says whether the voice really connected (and how), not only that somebody pressed "Answer". Additive.
ALTER TABLE calls
  ADD COLUMN IF NOT EXISTS connected_at DATETIME NULL AFTER answered_at,
  ADD COLUMN IF NOT EXISTS via ENUM('DIRECT','RELAY') NULL AFTER connected_at;
