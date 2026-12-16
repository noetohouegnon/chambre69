-- Migration 002 : Isolation RLS (Row-Level Security) et révocation des droits publics / PostgREST (anon, authenticated)
-- Les accès applicatifs s'effectuent exclusivement via le backend Express (rôle serveur privilégié / service_role / propriétaire).

REVOKE ALL ON TABLE schema_migrations FROM PUBLIC;
REVOKE ALL ON TABLE app_settings FROM PUBLIC;
REVOKE ALL ON TABLE auth_credentials FROM PUBLIC;
REVOKE ALL ON TABLE auth_session_state FROM PUBLIC;
REVOKE ALL ON TABLE revoked_tokens FROM PUBLIC;
REVOKE ALL ON TABLE rate_limit_buckets FROM PUBLIC;
REVOKE ALL ON TABLE historical_analyses FROM PUBLIC;
REVOKE ALL ON TABLE virtual_portfolio_accounts FROM PUBLIC;
REVOKE ALL ON TABLE virtual_portfolio_positions FROM PUBLIC;
REVOKE ALL ON TABLE virtual_portfolio_transactions FROM PUBLIC;

ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_session_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE revoked_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE historical_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE virtual_portfolio_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE virtual_portfolio_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE virtual_portfolio_transactions ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r_name TEXT;
  t_name TEXT;
  tbls TEXT[] := ARRAY[
    'schema_migrations',
    'app_settings',
    'auth_credentials',
    'auth_session_state',
    'revoked_tokens',
    'rate_limit_buckets',
    'historical_analyses',
    'virtual_portfolio_accounts',
    'virtual_portfolio_positions',
    'virtual_portfolio_transactions'
  ];
BEGIN
  FOREACH r_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r_name) THEN
      FOREACH t_name IN ARRAY tbls LOOP
        EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', t_name, r_name);
        EXECUTE format('DROP POLICY IF EXISTS deny_%s_%s ON %I', t_name, r_name, t_name);
        EXECUTE format(
          'CREATE POLICY deny_%s_%s ON %I FOR ALL TO %I USING (false) WITH CHECK (false)',
          t_name, r_name, t_name, r_name
        );
      END LOOP;
    END IF;
  END LOOP;
END $$;
