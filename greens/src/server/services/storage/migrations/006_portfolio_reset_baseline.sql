-- Migration 006 : Date de réinitialisation du portefeuille virtuel (réconciliation exacte du journal)
ALTER TABLE virtual_portfolio_accounts ADD COLUMN IF NOT EXISTS reset_baseline_at TIMESTAMPTZ;
