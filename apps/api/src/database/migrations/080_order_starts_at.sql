-- C238 — an order taken while the shop is shut starts when it opens: the promise, the countdown and the waiting alarms count from here (NULL = at once).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS starts_at DATETIME NULL AFTER promised_by;
