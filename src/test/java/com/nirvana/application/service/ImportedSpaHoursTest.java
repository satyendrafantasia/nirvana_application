package com.nirvana.application.service;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

/** Imported spas show Google's hours while their bookable hours stay the standard ones. */
@SpringBootTest @Transactional
class ImportedSpaHoursTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired ImportedSpaHours hours;

    static Map<String, String> week(String text) {
        return Map.of("monday", text, "tuesday", text, "wednesday", text, "thursday", text, "friday", text, "saturday", text, "sunday", text);
    }

    @Test void foldsGooglesWeekIntoOneListing() {
        var plain = LeadHours.listed(week("10 AM–9 PM"));
        assertEquals(LocalTime.of(10, 0), plain.open());
        assertEquals(LocalTime.of(21, 0), plain.close());
        assertEquals(EnumSet.allOf(DayOfWeek.class), plain.days());

        var mixed = new java.util.HashMap<>(week("10 AM–9 PM"));
        mixed.put("sunday", "Closed");
        mixed.put("saturday", "9:30 AM–10:30 PM");
        var m = LeadHours.listed(mixed);
        assertEquals(LocalTime.of(10, 0), m.open(), "what most days say");
        assertEquals(LocalTime.of(21, 0), m.close());
        assertFalse(m.days().contains(DayOfWeek.SUNDAY), "closed on Sunday");
        assertEquals(6, m.days().size());

        var allDay = LeadHours.listed(week("Open 24 hours"));
        assertEquals(LocalTime.MIDNIGHT, allDay.open());
        assertEquals(LocalTime.of(23, 59), allDay.close());

        var late = LeadHours.listed(week("6 PM–2 AM"));
        assertEquals(LocalTime.of(18, 0), late.open());
        assertEquals(LocalTime.of(2, 0), late.close(), "past midnight");

        assertNull(LeadHours.listed(null));
        assertNull(LeadHours.listed(Map.of()));
        assertNull(LeadHours.listed(week("Hours might differ")), "nothing readable");
        assertNull(LeadHours.listed(week("Closed")), "never open");
    }

    long importedSpa(String googleHours) {
        long spa = jdbc.queryForObject("SELECT MIN(id) FROM spa", Long.class);
        jdbc.update("DELETE FROM schedule_rule WHERE spa_id = ?", spa);
        jdbc.update("UPDATE spa SET meta = JSON_OBJECT('onboardedFromLead', 1), open_time_local = '11:00', close_time_local = '21:00' WHERE id = ?", spa);
        jdbc.update("UPDATE spa_lead SET spa_id = NULL WHERE spa_id = ?", spa);
        jdbc.update("""
                INSERT INTO spa_lead (imported_at, updated_at, name, source, status, spa_id, opening_hours_json)
                VALUES (UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), 'Hours Test Spa', 'TEST', 'ONBOARDED', ?, ?)""", spa, googleHours);
        return spa;
    }

    Set<String> days(long spa) {
        return new HashSet<>(jdbc.queryForList("SELECT day_of_week FROM spa_working_day WHERE spa_id = ?", String.class, spa));
    }

    @Test void theBackfillListsGooglesHoursAndKeepsBookableTimesOnce() {
        long spa = importedSpa("{\"monday\":\"10 AM–10 PM\",\"tuesday\":\"10 AM–10 PM\",\"wednesday\":\"10 AM–10 PM\","
                + "\"thursday\":\"10 AM–10 PM\",\"friday\":\"10 AM–10 PM\",\"saturday\":\"10 AM–10 PM\",\"sunday\":\"Closed\"}");
        assertTrue(hours.backfillAll() >= 1);

        Map<String, Object> s = jdbc.queryForMap("SELECT open_time_local, close_time_local, meta FROM spa WHERE id = ?", spa);
        assertEquals("10:00:00", s.get("open_time_local").toString());
        assertEquals("22:00:00", s.get("close_time_local").toString());
        assertTrue(s.get("meta").toString().contains("\"listedHours\": \"google\"") || s.get("meta").toString().contains("\"listedHours\":\"google\""));
        assertEquals(Set.of("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"), days(spa));

        List<Map<String, Object>> rules = jdbc.queryForList("SELECT weekday, open_local, close_local FROM schedule_rule WHERE spa_id = ? ORDER BY weekday", spa);
        assertEquals(7, rules.size(), "bookable every day, as before");
        for (var r : rules) {
            assertEquals("11:00:00", r.get("open_local").toString());
            assertEquals("21:00:00", r.get("close_local").toString());
        }

        // The owner changes the listing; a later startup leaves it alone.
        jdbc.update("UPDATE spa SET open_time_local = '09:00' WHERE id = ?", spa);
        assertEquals(0, hours.backfillAll());
        assertEquals("09:00:00", jdbc.queryForObject("SELECT open_time_local FROM spa WHERE id = ?", Object.class, spa).toString());
        assertEquals(7, jdbc.queryForObject("SELECT COUNT(*) FROM schedule_rule WHERE spa_id = ?", Integer.class, spa));
    }

    @Test void withoutReadableGoogleHoursTheSpaKeepsWhatItShows() {
        long spa = importedSpa(null);
        hours.backfillAll();
        Map<String, Object> s = jdbc.queryForMap("SELECT open_time_local, close_time_local, meta FROM spa WHERE id = ?", spa);
        assertEquals("11:00:00", s.get("open_time_local").toString());
        assertEquals("21:00:00", s.get("close_time_local").toString());
        assertTrue(s.get("meta").toString().contains("standard"));
        assertEquals(7, jdbc.queryForObject("SELECT COUNT(*) FROM schedule_rule WHERE spa_id = ?", Integer.class, spa));
    }
}
