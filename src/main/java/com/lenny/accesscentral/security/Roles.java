package com.lenny.accesscentral.security;

import org.springframework.security.core.Authentication;

/**
 * The three role names, spelled once. Stored in the authorities table with Spring's "ROLE_" prefix
 * (ROLE_APPROVER); hasRole("APPROVER") adds the prefix itself.
 */
public final class Roles {

    public static final String REQUESTER = "REQUESTER";
    public static final String APPROVER = "APPROVER";
    public static final String AUDITOR = "AUDITOR";

    private Roles() {
    }

    public static boolean has(Authentication auth, String role) {
        return auth.getAuthorities().stream().anyMatch(a -> {
            String authority = a.getAuthority();
            assert authority != null;
            return authority.equals("ROLE_" + role);
        });
    }
}
