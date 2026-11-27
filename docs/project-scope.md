# Project scope

CENG454 Database Applications, Fall 2026–2027

This document summarizes the proposal and the role-based access control requirement from the course feedback.

## Role-based access control

| Action | `regular user` | `admin` |
| --- | --- | --- |
| Create a project | Allowed | Allowed |
| Manage tasks, assignments, and dependencies and view project reports | Projects they belong to | Projects they belong to |
| Change project settings, manage membership, or delete a project | Projects they own | Projects they own |
| Manage application roles and access administrative reports | Denied | Allowed |
| Create or drop predefined reporting views and indexes | Denied | Allowed |

The creator becomes the project's owner and a member. Tasks can be assigned only to members of the same project.

FastAPI will check the user's role and any required project membership or ownership on each protected request. Verify that a regular user is denied administrative operations and access to projects they do not belong to, and that an administrator can run the predefined reporting operations.

## DQL

List and filter projects and tasks, retrieve prerequisites and dependent tasks, identify blocked and overdue tasks, and report project progress and team workload. Use joins, subqueries, and recursive queries.

## DML

Create, update, and delete projects, tasks, memberships, and dependency links. Use SQL to manage task status, assignments, and change history. Reject invalid or circular links when creating or updating dependencies.

## DDL

Define the PostgreSQL schema and integrity constraints in handwritten SQL. Administrators will use the interface to create or drop predefined reporting views and indexes through `CREATE VIEW`, `DROP VIEW`, `CREATE INDEX`, and `DROP INDEX`.

## Audit and interface

Use pgAudit to log selected SQL operations. Record task changes in the application history. The web interface will include a task board, task details and dependencies, progress reports, delay-impact analysis, and administrative reporting.
