PRAGMA foreign_keys = ON;

ALTER TABLE task_runs ADD COLUMN retry_of_run_id TEXT REFERENCES task_runs(id) ON DELETE RESTRICT;
ALTER TABLE task_runs ADD COLUMN attempt_number INTEGER NOT NULL DEFAULT 1 CHECK(attempt_number BETWEEN 1 AND 5);

CREATE UNIQUE INDEX IF NOT EXISTS idx_task_runs_owner_retry_attempt
  ON task_runs(owner_id, retry_of_run_id, attempt_number)
  WHERE retry_of_run_id IS NOT NULL;


CREATE TRIGGER IF NOT EXISTS task_runs_retry_root_attempt_insert
BEFORE INSERT ON task_runs
WHEN NEW.retry_of_run_id IS NULL AND NEW.attempt_number <> 1
BEGIN
  SELECT RAISE(ABORT, 'task run root attempt must start at one');
END;

CREATE TRIGGER IF NOT EXISTS task_runs_retry_parent_owner_insert
BEFORE INSERT ON task_runs
WHEN NEW.retry_of_run_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM task_runs parent
  WHERE parent.id = NEW.retry_of_run_id
    AND parent.owner_id = NEW.owner_id
    AND parent.task_id = NEW.task_id
    AND parent.execution_mode = NEW.execution_mode
    AND parent.status = 'failed'
    AND NEW.attempt_number = parent.attempt_number + 1
    AND EXISTS (
      SELECT 1 FROM tasks task
      WHERE task.id = NEW.task_id AND task.owner_id = NEW.owner_id
        AND task.status NOT IN ('completed', 'cancelled')
    )
)
BEGIN
  SELECT RAISE(ABORT, 'task run retry parent mismatch');
END;

CREATE TRIGGER IF NOT EXISTS task_runs_retry_metadata_immutable
BEFORE UPDATE OF retry_of_run_id, attempt_number ON task_runs
WHEN COALESCE(NEW.retry_of_run_id, '') <> COALESCE(OLD.retry_of_run_id, '')
  OR NEW.attempt_number <> OLD.attempt_number
BEGIN
  SELECT RAISE(ABORT, 'task run retry metadata is immutable');
END;
