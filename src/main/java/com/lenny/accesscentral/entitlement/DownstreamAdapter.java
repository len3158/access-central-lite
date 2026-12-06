package com.lenny.accesscentral.entitlement;

/**
 * The target system's side of a revocation (e.g. payments-ledger). One implementation per real system.
 *
 * Contract every implementation must honour:
 * 1. Idempotent: after a timeout or crash the same revoke is sent again, and "already removed"
 *    counts as success.
 * 2. Revoke means remove the grant AND end the user's active sessions and tokens on that system.
 *    Removing the grant alone would leave someone who is already logged in working until their
 *    session expires.
 * 3. Return normally only once the access is confirmed gone; throw if that could not be confirmed.
 *    The caller never marks an entitlement REVOKED without that confirmation.
 */
public interface DownstreamAdapter {

    void revoke(String userId, String targetSystem, String role);
}
