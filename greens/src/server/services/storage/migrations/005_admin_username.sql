-- Migration 005 : Compte administrateur identifiant + mot de passe (Argon2id)
ALTER TABLE auth_credentials ADD COLUMN IF NOT EXISTS admin_username TEXT;
ALTER TABLE auth_credentials ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMPTZ;
