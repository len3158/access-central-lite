package com.lenny.accesscentral.security;

import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Who is logged in, and with which roles. A client calls it to check the credentials (200 or 401)
 * and to decide which screens to offer. It only shows the caller their own roles, and every other
 * endpoint still checks them server-side: hiding a button in a UI is not access control.
 */
@RestController
public class MeController {

    /** Roles without Spring's "ROLE_" prefix, sorted so the answer is stable. */
    public record Me(String username, List<String> roles) {
    }

    @GetMapping("/api/me")
    public Me me(Authentication auth) {
        List<String> roles = auth.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .filter(a -> a != null && a.startsWith("ROLE_"))
                .map(a -> a.substring("ROLE_".length()))
                .sorted()
                .toList();
        return new Me(auth.getName(), roles);
    }
}
