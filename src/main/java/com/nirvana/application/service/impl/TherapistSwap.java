package com.nirvana.application.service.impl;

import com.nirvana.application.model.Booking;
import com.nirvana.application.model.Therapist;
import com.nirvana.application.model.enums.AdminActionType;
import com.nirvana.application.model.enums.BookingStatus;
import com.nirvana.application.repository.BookingRepository;
import com.nirvana.application.repository.SpaRepository;
import com.nirvana.application.service.AuditTrailService;
import com.nirvana.application.service.NotificationService;
import com.nirvana.application.service.addons.BookingAddOns;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * The spa gives an appointment to another therapist at the same time, for example when the booked therapist
 * is ill. The replacement must work at that time, be free for the whole appointment (add-on minutes included)
 * and offer the treatment. Room, time and price stay as they are. The guest is emailed when the change is one
 * they can see.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TherapistSwap {

    private final BookingRepository bookings;
    private final SpaRepository spas;
    private final SessionAllocation allocation;
    private final BookingAddOns addOns;
    private final AuditTrailService audit;
    private final NotificationService notifications;

    /** sameType: matches the therapist type the guest asked for (or the booking has no type to keep). */
    public record Candidate(long id, String name, String type, boolean sameType) {}

    public record Swapped(long bookingId, long therapistId, String therapist, boolean guestNotified) {}

    /** Who could take this appointment instead, at its current time. */
    @Transactional(readOnly = true)
    public List<Candidate> candidates(long spa, long bookingId) {
        Booking booking = bookings.findById(bookingId).filter(b -> b.getSpa().getId() == spa)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Appointment not found"));
        requireSwappable(booking);
        return eligible(booking).stream()
                .filter(t -> booking.getTherapist() == null || !t.getId().equals(booking.getTherapist().getId()))
                .map(t -> new Candidate(t.getId(), t.getName(), t.getType(), sameType(booking, t)))
                .toList();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Swapped swap(long spa, long bookingId, long therapistId, String reason, boolean differentTypeAgreed, Long actorId) {
        // Same order as moving an appointment: the booking row first, then the spa's schedule lock.
        Booking booking = bookings.findForSpaUpdate(bookingId, spa)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Appointment not found"));
        spas.lockSchedule(spa).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Spa not found"));
        requireSwappable(booking);
        Therapist previous = booking.getTherapist();
        if (previous != null && previous.getId() == therapistId)
            throw new ResponseStatusException(HttpStatus.CONFLICT, previous.getName() + " already has this appointment.");
        Therapist next = eligible(booking).stream().filter(t -> t.getId() == therapistId).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT,
                        "That therapist isn't free for this whole appointment, isn't working then, or doesn't offer this treatment."));
        if (!sameType(booking, next) && !differentTypeAgreed)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The guest asked for a " + booking.getTherapistType()
                    + " therapist. Check with them first, then confirm the change.");

        String shownBefore = SessionAllocation.customerDisplay(booking.getSpa(), previous);
        booking.setTherapist(next);
        booking.setTherapistType(next.getType());
        bookings.save(booking);
        String shownAfter = SessionAllocation.customerDisplay(booking.getSpa(), next);

        Map<String, Object> before = new LinkedHashMap<>();
        before.put("therapistId", previous == null ? null : previous.getId());
        before.put("therapist", previous == null ? null : previous.getName());
        Map<String, Object> after = new LinkedHashMap<>();
        after.put("action", "THERAPIST_CHANGED");
        after.put("therapistId", next.getId());
        after.put("therapist", next.getName());
        String why = reason == null || reason.isBlank() ? null : reason.strip();
        // The desk history lists the reason, so it says who replaced whom.
        String note = "Therapist changed from " + (previous == null ? "unassigned" : previous.getName()) + " to " + next.getName()
                + (why == null ? "" : ": " + why);
        audit.record(AdminActionType.UPDATE, "BOOKING", booking.getId(), actorId, before, after, note);

        // A guest who picked this therapist, or who can see therapist names, hears about it; otherwise nothing they see changed.
        boolean tell = "NAMED".equals(booking.getTherapistPreference()) || (shownAfter != null && !Objects.equals(shownBefore, shownAfter));
        if (tell) afterCommit(() -> notifications.notifyCustomerTherapistChanged(booking, shownAfter));
        return new Swapped(booking.getId(), next.getId(), next.getName(), tell);
    }

    private List<Therapist> eligible(Booking booking) {
        return allocation.eligible(booking.getSlot(), null, booking.getId(), addOns.extraMinutes(booking.getId()));
    }

    private static boolean sameType(Booking booking, Therapist t) {
        if (!"LABEL".equals(booking.getTherapistPreference())) return true;
        String wanted = booking.getTherapistType();
        return wanted == null || wanted.isBlank() || wanted.equalsIgnoreCase(t.getType());
    }

    private static void requireSwappable(Booking booking) {
        if (booking.getStatus() != BookingStatus.CONFIRMED && booking.getStatus() != BookingStatus.ARRIVED)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Only a confirmed appointment can change therapist.");
        if (!booking.getEndTs().isAfter(OffsetDateTime.now()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This appointment has already ended.");
        if (booking.getSlot() == null)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This appointment has no time slot to staff.");
    }

    /** Email only once the change is saved; a failure to send never undoes the change. */
    private static void afterCommit(Runnable send) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            safely(send);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() { safely(send); }
        });
    }

    private static void safely(Runnable send) {
        try {
            send.run();
        } catch (RuntimeException e) {
            log.warn("event=therapist_swap.notify_failed type={}", e.getClass().getSimpleName());
        }
    }
}
