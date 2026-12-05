-- =====================================================================
-- Revocation retries. The retry plan lives in the table, not in memory:
-- if the app restarts mid-revocation, nothing is forgotten.
-- A new file instead of editing V1 to shwocase migrations capabilities.
-- =====================================================================
ALTER TABLE entitlement ADD COLUMN revoke_attempts INT NOT NULL DEFAULT 0;  -- maximum retries (3 attempts in total)
ALTER TABLE entitlement ADD COLUMN next_attempt_at TIMESTAMP WITH TIME ZONE; -- when to try again; NULL = nothing scheduled
ALTER TABLE entitlement ADD COLUMN last_error      VARCHAR(500);             -- why the last try failed, for a human
ALTER TABLE entitlement ADD COLUMN escalated_at    TIMESTAMP WITH TIME ZONE; -- when a person was asked to step in

-- The scheduler's question every second: "which pending revocations are due now?"
CREATE INDEX ix_entitlement_status_next_attempt ON entitlement (status, next_attempt_at);
