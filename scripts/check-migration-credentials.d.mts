// Types for the members `check-migration-credentials.mjs` exports so that
// packages/db/tests/unit/migration-credential-gate.test.ts can hold the lint
// to account under `tsc --noEmit` as well as under Vitest. The script itself
// stays JavaScript: CI runs it with plain `node`, before any build step.
//
// This file is a LINT. The control is `loginCapableAccounts` in
// scripts/verify-db-integrity.mjs, a post-condition on a database migrated
// from zero.

/** One mention of `password_hash` outside any CREATE FUNCTION region. */
export interface CredentialMention {
  /** 1-based line in the file the mention sits on. */
  line: number;
  /** Why it is a finding, phrased for the CI message. */
  why: string;
}

/**
 * Rule 1 of OP-267, over the text of one migration. Empty means the migration
 * names `password_hash` only where a migration may: inside a CREATE FUNCTION
 * signature or body, inside a comment, or inside a string literal where the
 * column is being named as data rather than written.
 *
 * It deliberately does NOT decide whether an account is created. Two review
 * rounds showed that question cannot be answered from the text: fifteen
 * spellings got past classifiers that tried.
 */
export declare const credentialMentions: (text: string) => CredentialMention[];

/** Rule 2 of OP-267: a bcrypt hash, wherever in the file it sits. */
export declare const BCRYPT_LITERAL: RegExp;

/**
 * Joins adjacent string literals across `||`, so a hash written as
 * `'$2b$10' || '$...'` reads as one literal to BCRYPT_LITERAL. Splitting it
 * in two was how the second review round walked past rule 2.
 */
export declare const collapseConcatenation: (text: string) => string;

/**
 * Rule 3 of OP-267: pgcrypto's `crypt()` / `gen_salt()`, with or without a
 * schema qualifier. Computing a hash at migration time leaves none in the file
 * for rule 2 to find. Dynamic SQL that assembles the call at run time is not
 * caught here; the post-condition is what covers that.
 */
export declare const HASH_COMPUTATION: RegExp;
