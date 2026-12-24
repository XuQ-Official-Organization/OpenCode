-- Prevent blocked tasks from receiving agent assignments even when task status
-- changes between the service preflight read and the assignment INSERT.
CREATE TRIGGER IF NOT EXISTS agent_assignments_reject_blocked_task
BEFORE INSERT ON agent_assignments
WHEN EXISTS (
  SELECT 1
  FROM tasks t
  WHERE t.id = NEW.task_id
    AND t.owner_id = NEW.owner_id
    AND t.status = 'blocked'
)
BEGIN
  SELECT RAISE(ABORT, 'agent assignment task is blocked');
END;
