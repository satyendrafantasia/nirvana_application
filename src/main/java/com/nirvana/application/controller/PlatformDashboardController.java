package com.nirvana.application.controller;

import com.nirvana.application.service.PlatformDashboardService;
import com.nirvana.application.service.PlatformDashboardService.Dashboard;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The admin's platform dashboard: GET /api/admin/dashboard?period=TODAY|WEEK|MONTH|DAYS_30. */
@RestController
@RequestMapping("/api/admin/dashboard")
@RequiredArgsConstructor
@PreAuthorize("@staffAccess.admin()")
public class PlatformDashboardController {

    private final PlatformDashboardService service;

    @GetMapping
    public Dashboard dashboard(@RequestParam(required = false) String period) {
        return service.dashboard(period);
    }
}
