package com.lenny.accesscentral.access;

import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The systems access can be requested for (access.systems), so a client can offer them as a choice
 * instead of keeping its own copy of the list. Creating a request still checks the system server-side.
 */
@RestController
public class SystemsController {

    private final List<String> systems;

    public SystemsController(@Value("${access.systems}") Set<String> systems) {
        this.systems = systems.stream().sorted().toList();
    }

    @GetMapping("/api/systems")
    public List<String> systems() {
        return systems;
    }
}
