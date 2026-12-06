-- Used only by an explicit reset or the isolated integration tests.
DROP TABLE IF EXISTS task_history, task_dependency, task, project_member,
    project, auth_session, app_user CASCADE;
DROP FUNCTION IF EXISTS trg_task_dependency_no_cycle(), trg_set_updated_at();
