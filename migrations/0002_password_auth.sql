-- Trade Frontier — Phase 5D Unrestricted Password Auth (`0002_password_auth.sql`)
-- Renames legacy numeric PIN hash/salt columns to password_hash / password_salt
-- while preserving all existing rows and constraints (incl. COLLATE NOCASE UNIQUE username).

ALTER TABLE accounts RENAME COLUMN pin_hash TO password_hash;
ALTER TABLE accounts RENAME COLUMN pin_salt TO password_salt;
