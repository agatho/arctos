-- 0522_op506_organization_time_zone.sql
--
-- Migration: 0522_op506_organization_time_zone
-- Breaking: no
-- Estimated-Duration: 1
-- Locking: short
-- Compensating-Required: no
-- Reviewer: fix/op506-output-locale-remnants
--
-- [OP-506 / OP-450] Timestamps in notifications, mails and PDFs (the 72-hour
-- deadline of a data breach, the expiry of a document, "generated at") were
-- shown in the server's time zone — UTC in every deployment — or as a raw ISO
-- string, because the platform did not know which zone an organisation works
-- in. A German reader saw a breach deadline one or two hours off.
--
-- Each organisation now has a time zone (IANA name). The default is
-- Europe/Berlin, the zone of every existing tenant. The application validates
-- the name against the runtime's zone database before writing it; an invalid
-- name that reaches the column anyway is read as the default.

ALTER TABLE organization
  ADD COLUMN IF NOT EXISTS time_zone varchar(64) NOT NULL DEFAULT 'Europe/Berlin';

COMMENT ON COLUMN organization.time_zone IS
  'OP-506: IANA time zone in which server output (notifications, mails, '
  'PDFs) shows timestamps.';
