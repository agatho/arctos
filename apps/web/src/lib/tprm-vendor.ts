// [OP-377] Shared check of the TPRM write routes that attach a record to a
// vendor (exit plans, sub-processors, SLA definitions).
//
// They took the vendor id from the request and inserted it. Row-level
// security filters what a tenant reads, but a foreign-key check does not
// go through it: any existing vendor id was accepted, including one of
// another organisation. The vendor must be a live vendor of the caller's
// organisation.

import { db, contract, vendor } from "@grc/db";
import { and, eq, isNull } from "drizzle-orm";

/** Roles that work on third parties: the TPRM owners and the 2nd line. */
export const TPRM_WRITE_ROLES = [
  "admin",
  "risk_manager",
  "vendor_manager",
] as const;

export async function vendorInOrg(
  orgId: string,
  vendorId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: vendor.id })
    .from(vendor)
    .where(
      and(
        eq(vendor.id, vendorId),
        eq(vendor.orgId, orgId),
        isNull(vendor.deletedAt),
      ),
    );
  return Boolean(row);
}

/** The contract must be the vendor's, in the same organisation. */
export async function contractOfVendor(
  orgId: string,
  vendorId: string,
  contractId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: contract.id })
    .from(contract)
    .where(
      and(
        eq(contract.id, contractId),
        eq(contract.orgId, orgId),
        eq(contract.vendorId, vendorId),
        isNull(contract.deletedAt),
      ),
    );
  return Boolean(row);
}

export const vendorNotFound = () =>
  Response.json({ error: "Vendor not found" }, { status: 404 });
