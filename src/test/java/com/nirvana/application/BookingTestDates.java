package com.nirvana.application;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneId;

final class BookingTestDates {
    private BookingTestDates() {}

    // The seeded spa has opening hours on Mondays and Fridays.
    static LocalDate nextOpenDay(ZoneId zone) {
        LocalDate day = LocalDate.now(zone).plusDays(2);
        while (day.getDayOfWeek() != DayOfWeek.MONDAY && day.getDayOfWeek() != DayOfWeek.FRIDAY) {
            day = day.plusDays(1);
        }
        return day;
    }
}
