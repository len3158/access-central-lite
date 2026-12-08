package com.lenny.accesscentral.config;

import static com.lenny.accesscentral.security.Roles.APPROVER;
import static com.lenny.accesscentral.security.Roles.AUDITOR;
import static com.lenny.accesscentral.security.Roles.REQUESTER;
import static org.springframework.security.config.Customizer.withDefaults;

import javax.sql.DataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.provisioning.JdbcUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;

/**
 * Authentication (who are you?) and coarse authorization (may your role call this endpoint at all?).
 * Rules about one specific record (separation of duties, "only your own requests") live in the services,
 * because only they know whose record it is.
 * <p>
 * - Users and roles are read from the users/authorities tables: the stand-in for the directory.
 *   A user with enabled = FALSE cannot log in.
 * - HTTP Basic: demo only, no tokens. Not a security product.
 * - CSRF off: CSRF attacks ride on a browser's cookies. This API uses no cookies or sessions
 *   (STATELESS, credentials on every request), so there is nothing for CSRF to ride on.
 * - Default deny: an endpoint who is not listed below is refused, so a new endpoint stays closed until
 *   someone deliberately opens it.
 */
@Configuration
public class SecurityConfig {

    @Bean
    SecurityFilterChain api(HttpSecurity http) {
        return http
                .authorizeHttpRequests(auth -> auth
                        // Any logged-in user, about themselves only.
                        .requestMatchers(HttpMethod.GET, "/api/me").authenticated()
                        // Names of the target systems only, no data about anyone.
                        .requestMatchers(HttpMethod.GET, "/api/systems").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/access-requests").hasRole(REQUESTER)
                        .requestMatchers(HttpMethod.POST,
                                "/api/access-requests/*/approve",
                                "/api/access-requests/*/reject").hasRole(APPROVER)
                        // Approver or the owner of the access: checked in RevocationService, which knows the owner.
                        .requestMatchers(HttpMethod.POST, "/api/access-requests/*/revoke").authenticated()
                        // Any logged-in user; the service filters what each one may see.
                        .requestMatchers(HttpMethod.GET, "/api/access-requests", "/api/access-requests/*").authenticated()
                        .requestMatchers(HttpMethod.GET, "/api/reconciliation/pending").hasAnyRole(APPROVER, AUDITOR)
                        // Demo-only switch; it only exists when access.demo.fail-toggle-enabled=true.
                        .requestMatchers(HttpMethod.GET, "/api/admin/downstream/fail-toggle").hasRole(APPROVER)
                        .requestMatchers(HttpMethod.POST, "/api/admin/downstream/fail-toggle").hasRole(APPROVER)
                        // Auditors only: those who act (approvers) don't review the record of their own actions.
                        .requestMatchers(HttpMethod.GET, "/api/audit-log").hasRole(AUDITOR)
                        // Spring's error page, so a 400/404 isn't turned into a 401.
                        .requestMatchers("/error").permitAll()
                        .anyRequest().denyAll())
                .httpBasic(withDefaults())
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .build();
    }

    @Bean
    JdbcUserDetailsManager users(DataSource dataSource) {
        return new JdbcUserDetailsManager(dataSource);
    }

    /** Reads the {bcrypt} prefix stored with each hash and picks the matching algorithm. */
    @Bean
    PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }
}
