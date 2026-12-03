-- ECO-02.010: a job whose server process stopped is not left "running" forever. Runners stamp a
-- heartbeat on the jobs they run; a running job without one for too long is ended as failed (or
-- cancelled, if cancellation was requested) with the reason. It is never re-run silently.
ALTER TABLE jobs ADD COLUMN heartbeat_at timestamptz;
