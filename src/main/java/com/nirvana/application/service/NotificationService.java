package com.nirvana.application.service;

import com.nirvana.application.model.Booking;
import com.nirvana.application.model.WaitlistEntry;
import com.nirvana.application.model.Slot;

public interface NotificationService {
    void sendRequestUpdate(String email, String subject, String html);

    void notifySpaOwnerBookingConfirmed(Booking booking);

    void notifyCustomerBookingConfirmed(Booking booking);

    default void notifyCustomerBookingCancelled(Booking booking) {}

    default void notifySpaOwnerBookingCancelled(Booking booking) {}

    default void notifyCustomerBookingRescheduled(Booking booking) {}

    default void notifySpaOwnerBookingRescheduled(Booking booking) {}

    default void notifyCustomerBookingReminder(Booking booking) {}
    /** Asks the guest to rate a finished visit; {@code link} opens the review form. */
    default void notifyCustomerReviewRequest(Booking booking, String link) {}
    /** A notice from the platform team to one spa (Admin › Broadcasts). */
    default void sendSpaBroadcast(String email, String subject, String html) {}

    default void notifyWaitlistUserSlotAvailable(WaitlistEntry entry, Slot slot) {}
}
