-- Runs once, when the database volume is first created.
CREATE EXTENSION IF NOT EXISTS pgaudit;

CREATE DATABASE dtm_test;
\connect dtm_test
CREATE EXTENSION IF NOT EXISTS pgaudit;
