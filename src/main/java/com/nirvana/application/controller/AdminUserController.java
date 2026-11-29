package com.nirvana.application.controller;

import com.nirvana.application.service.AdminUserService;
import com.nirvana.application.service.AdminUserService.AdminUserView;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Platform admins look up and correct accounts here instead of editing the database by hand. */
@RestController
@RequestMapping("/api/admin/users")
@RequiredArgsConstructor
@Validated
@PreAuthorize("@staffAccess.support()")
public class AdminUserController {

    private final AdminUserService service;
    private final com.nirvana.application.service.AdminBookingService bookings;

    public record ContactRequest(@Size(max = 255) String email, @Size(max = 32) String phone,
                                 Boolean emailVerified, Boolean phoneVerified, boolean takeFromOtherAccount,
                                 @Size(max = 500) String reason) {}

    public record RolesRequest(List<String> roles, @Size(max = 500) String reason) {}

    public record StatusRequest(boolean active, @Size(max = 500) String reason) {}

    public record PasswordRequest(String newPassword, @Size(max = 500) String reason) {}

    public record ReasonRequest(@Size(max = 500) String reason) {}

    public record UserPage(List<AdminUserView> items, long total, int page, int pages) {}

    @GetMapping
    public UserPage search(@RequestParam(required = false) String q,
                                      @RequestParam(required = false) String role,
                                      @RequestParam(defaultValue = "0") int page,
                                      @RequestParam(defaultValue = "25") int size) {
        Page<AdminUserView> found = service.search(q, role, page, size);
        return new UserPage(found.getContent(), found.getTotalElements(), found.getNumber(), found.getTotalPages());
    }

    @GetMapping("/roles")
    public List<String> assignableRoles() {
        return AdminUserService.ASSIGNABLE_ROLES;
    }

    @GetMapping("/{id}")
    public AdminUserView get(@PathVariable Long id) {
        return service.get(id);
    }

    /** Everything about one customer: bookings, money, reviews, support and saved spas. */
    @GetMapping("/{id}/overview")
    public java.util.Map<String, Object> overview(@PathVariable Long id) {
        service.get(id);
        return bookings.customerOverview(id);
    }

    @PatchMapping("/{id}/contact")
    @PreAuthorize("@staffAccess.admin()")
    public AdminUserView contact(@PathVariable Long id, @org.springframework.web.bind.annotation.RequestBody @jakarta.validation.Valid ContactRequest r) {
        return service.updateContact(id, r.email(), r.phone(), r.emailVerified(), r.phoneVerified(), r.takeFromOtherAccount(), r.reason());
    }

    @PutMapping("/{id}/roles")
    @PreAuthorize("@staffAccess.admin()")
    public AdminUserView roles(@PathVariable Long id, @org.springframework.web.bind.annotation.RequestBody @jakarta.validation.Valid RolesRequest r) {
        return service.setRoles(id, r.roles(), r.reason());
    }

    @PutMapping("/{id}/status")
    @PreAuthorize("@staffAccess.admin()")
    public AdminUserView status(@PathVariable Long id, @org.springframework.web.bind.annotation.RequestBody @jakarta.validation.Valid StatusRequest r) {
        return service.setActive(id, r.active(), r.reason());
    }

    @PutMapping("/{id}/password")
    @PreAuthorize("@staffAccess.admin()")
    public AdminUserView password(@PathVariable Long id, @org.springframework.web.bind.annotation.RequestBody @jakarta.validation.Valid PasswordRequest r) {
        return service.setPassword(id, r.newPassword(), r.reason());
    }

    @PostMapping("/{id}/sign-out")
    @PreAuthorize("@staffAccess.admin()")
    public AdminUserView signOut(@PathVariable Long id, @org.springframework.web.bind.annotation.RequestBody(required = false) @jakarta.validation.Valid ReasonRequest r) {
        return service.signOutEverywhere(id, r == null ? null : r.reason());
    }
}
