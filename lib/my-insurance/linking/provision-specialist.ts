/**
 * Idempotent two-phase specialist provisioning.
 * GoTrue createUser is HTTP and cannot share a Postgres transaction with the
 * link insert. A lease, a stamped-user lookup, and a compensating delete
 * close that gap. This module does not call a hosted project. Callers inject
 * the lease, the lookup, and the auth admin.
 */

export type ProvisionLink = {
  insuranceUserId: string;
  revokedAt: string | null;
};

export type ProvisionDeps = {
  acquireLease: (askSub: string) => Promise<"acquired" | "busy">;
  releaseLease: (askSub: string) => Promise<void>;
  findLink: (askSub: string) => Promise<ProvisionLink | null>;
  findProvisionedUser: (askSub: string) => Promise<string | null>;
  createUser: (input: { askSub: string }) => Promise<{ id: string }>;
  deleteUser: (id: string) => Promise<void>;
  linkAccount: (askSub: string, insuranceUserId: string) => Promise<{ canonicalInsuranceUserId: string }>;
  delay?: (attempt: number) => Promise<void>;
};

export type ProvisionResult =
  | { ok: true; insuranceUserId: string; created: boolean }
  | { ok: false; reason: "LINK_REVOKED" | "LEASE_BUSY" | "PROVISION_FAILED"; compensatingDelete?: "failed" };

const ATTEMPTS = 5;

export async function provisionSpecialist(deps: ProvisionDeps, askSub: string): Promise<ProvisionResult> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const lease = await deps.acquireLease(askSub);
    if (lease === "busy") {
      const current = await deps.findLink(askSub);
      if (current?.revokedAt) return { ok: false, reason: "LINK_REVOKED" };
      if (current) return { ok: true, insuranceUserId: current.insuranceUserId, created: false };
      if (deps.delay) await deps.delay(attempt);
      continue;
    }
    try {
      return await provisionUnderLease(deps, askSub);
    } finally {
      await deps.releaseLease(askSub);
    }
  }
  return { ok: false, reason: "LEASE_BUSY" };
}

async function provisionUnderLease(deps: ProvisionDeps, askSub: string): Promise<ProvisionResult> {
  const existing = await deps.findLink(askSub);
  if (existing?.revokedAt) return { ok: false, reason: "LINK_REVOKED" };
  if (existing) return { ok: true, insuranceUserId: existing.insuranceUserId, created: false };

  const reused = await deps.findProvisionedUser(askSub);
  let createdId: string | null = null;
  let insuranceUserId = reused;
  if (!insuranceUserId) {
    const created = await deps.createUser({ askSub });
    createdId = created.id;
    insuranceUserId = created.id;
  }

  try {
    const linked = await deps.linkAccount(askSub, insuranceUserId);
    if (createdId && linked.canonicalInsuranceUserId !== createdId) {
      await deleteCreated(deps, createdId);
    }
    return { ok: true, insuranceUserId: linked.canonicalInsuranceUserId, created: createdId != null && linked.canonicalInsuranceUserId === createdId };
  } catch {
    if (createdId) {
      const deleted = await deleteCreated(deps, createdId);
      if (!deleted) return { ok: false, reason: "PROVISION_FAILED", compensatingDelete: "failed" };
    }
    return { ok: false, reason: "PROVISION_FAILED" };
  }
}

async function deleteCreated(deps: ProvisionDeps, id: string): Promise<boolean> {
  try {
    await deps.deleteUser(id);
    return true;
  } catch {
    return false;
  }
}
