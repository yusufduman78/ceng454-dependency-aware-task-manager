-- Keep credentials out of statement auditing during bootstrap.
SET pgaudit.log = 'none';
\getenv app_password DTM_APP_PASSWORD
CREATE ROLE dtm LOGIN PASSWORD :'app_password';
ALTER DATABASE dtm OWNER TO dtm;
ALTER DATABASE dtm_test OWNER TO dtm;
