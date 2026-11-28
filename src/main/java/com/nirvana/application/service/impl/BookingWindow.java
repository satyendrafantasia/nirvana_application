package com.nirvana.application.service.impl;

import com.nirvana.application.model.Spa;
import java.time.LocalDate;

/** Appointment starts use local calendar dates. Today is day one. */
public final class BookingWindow {
    public static final int MAX_DAYS = 7;

    private BookingWindow() {}

    public static int days(Integer configured) {
        return configured == null || configured < 1 ? MAX_DAYS : Math.min(configured, MAX_DAYS);
    }

    public static LocalDate endExclusive(Spa spa) {
        return LocalDate.now(TherapistRoster.zone(spa)).plusDays(days(spa.getMaxAdvanceBookingDays()));
    }
}
