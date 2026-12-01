package com.nirvana.application.controller;

import com.nirvana.application.service.AdminUserService;
import com.nirvana.application.service.AdminUserService.AdminUserView;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Sort;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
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

    public record RolesRequest(@NotNull @Size(max = 10) List<@NotBlank @Size(max = 40) String> roles,
                               @Size(max = 500) String reason) {}

    public record StatusRequest(@NotNull Boolean active, @Size(max = 500) String reason) {}

    public record PasswordRequest(String newPassword, @Size(max = 500) String reason) {}

    public record ReasonRequest(@Size(max = 500) String reason) {}

    public record UserPage(List<AdminUserView> items, long total, int page, int pages) {}

    /**
     * The users list: a search over name, email, username, mobile or account number, narrowed by role, status
     * (active, suspended, erased) and sign-up day, sorted by createdAt, lastLoginAt, name, email or id.
     */
    @GetMapping
    public UserPage search(@RequestParam(required = false) @Size(max = 100) String q,
                           @RequestParam(required = false) @Size(max = 40) String role,
                           @RequestParam(required = false) @Pattern(regexp = "(?i)active|suspended|erased",
                                   message = "must be active, suspended or erased") String status,
                           @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate joinedFrom,
                           @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate joinedTo,
                           @RequestParam(defaultValue = "createdAt") @Pattern(regexp = "createdAt|lastLoginAt|name|email|id",
                                   message = "must be createdAt, lastLoginAt, name, email or id") String sort,
                           @RequestParam(defaultValue = "desc") @Pattern(regexp = "(?i)asc|desc",
                                   message = "must be asc or desc") String dir,
                           @RequestParam(defaultValue = "0") @Min(0) @Max(100_000) int page,
                           @RequestParam(defaultValue = "25") @Min(1) @Max(100) int size) {
        Page<AdminUserView> found = service.search(new AdminUserService.Filter(q, role, status, joinedFrom, joinedTo),
                sort, Sort.Direction.fromString(dir), page, size);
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

    /** Signed-in devices, spas they run, packages they bought and their online payments. */
    @GetMapping("/{id}/activity")
    public AdminUserService.UserActivity activity(@PathVariable Long id) {
        return service.activity(id);
    }

    /** Admin changes to this account, newest first. Admin-only, like the full audit log. */
    @GetMapping("/{id}/history")
    @PreAuthorize("@staffAccess.admin()")
    public List<AdminUserService.UserAuditEntry> history(@PathVariable Long id) {
        return service.history(id);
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
