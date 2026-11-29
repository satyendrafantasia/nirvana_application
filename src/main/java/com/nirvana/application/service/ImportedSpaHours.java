package com.nirvana.application.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Opening hours for spas imported from Google Maps. The listed hours (spa page, "Open now") come
 * from Google; the bookable hours stay the standard 11:00-21:00 every day that imports start with,
 * written as the spa's own weekly schedule so the owner can change either one on its own.
 *
 * <p>Runs once for spas imported before this existed (at startup, in batches), and for each new import.
 * A spa is done when its meta has {@code listedHours}, so an owner's later changes are never overwritten.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ImportedSpaHours implements ApplicationRunner {

    static final LocalTime BOOK_FROM = LocalTime.of(11, 0), BOOK_UNTIL = LocalTime.of(21, 0);
    static final String NOTE = "Standard bookable hours from the Google import. Change them to the spa's real hours.";
    static final int BATCH = 500;

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final TransactionTemplate tx;

    @Value("${imported-spa-hours.backfill-enabled:true}")
    private boolean backfill = true;

    @Override
    public void run(ApplicationArguments args) {
        if (!backfill) return;
        try {
            int done = backfillAll();
            if (done > 0) log.info("Set opening hours for {} imported spas", done);
        } catch (RuntimeException e) {
            log.warn("Could not set opening hours for imported spas: {}", e.getClass().getSimpleName());
        }
    }

    /** Every imported spa not done yet; returns how many were. */
    public int backfillAll() {
        int total = 0;
        while (true) {
            List<Map<String, Object>> rows = jdbc.queryForList("""
                    SELECT s.id, (SELECT l.opening_hours_json FROM spa_lead l WHERE l.spa_id = s.id ORDER BY l.id LIMIT 1) AS hours
                      FROM spa s
                     WHERE s.meta LIKE '%onboardedFromLead%' AND s.meta NOT LIKE '%listedHours%'
                     ORDER BY s.id LIMIT ?""", BATCH);
            if (rows.isEmpty()) return total;
            Integer n = tx.execute(status -> {
                for (Map<String, Object> r : rows) apply(((Number) r.get("id")).longValue(), (String) r.get("hours"));
                return rows.size();
            });
            total += n == null ? 0 : n;
        }
    }

    /**
     * Gives the spa its weekly bookable schedule (unless it already has one) and Google's listed hours,
     * then marks it done. Bookable times don't change: they were 11:00-21:00 every day before too.
     */
    public void apply(long spaId, String googleHoursJson) {
        Integer rules = jdbc.queryForObject("SELECT COUNT(*) FROM schedule_rule WHERE spa_id = ?", Integer.class, spaId);
        if (rules == null || rules == 0) {
            List<Object[]> week = new ArrayList<>();
            for (DayOfWeek d : DayOfWeek.values())
                week.add(new Object[]{spaId, d.getValue(), java.sql.Time.valueOf(BOOK_FROM), java.sql.Time.valueOf(BOOK_UNTIL), NOTE});
            jdbc.batchUpdate("""
                    INSERT INTO schedule_rule (spa_id, weekday, open_local, close_local, is_holiday, note, version)
                    VALUES (?, ?, ?, ?, 0, ?, 0)""", week);
        }
        LeadHours.Listed listed = LeadHours.listed(read(googleHoursJson));
        if (listed != null) {
            jdbc.update("UPDATE spa SET open_time_local = ?, close_time_local = ? WHERE id = ?",
                    java.sql.Time.valueOf(listed.open()), java.sql.Time.valueOf(listed.close()), spaId);
            jdbc.update("DELETE FROM spa_working_day WHERE spa_id = ?", spaId);
            List<Object[]> days = new ArrayList<>();
            for (DayOfWeek d : listed.days()) days.add(new Object[]{spaId, d.name()});
            jdbc.batchUpdate("INSERT INTO spa_working_day (spa_id, day_of_week) VALUES (?, ?)", days);
        }
        jdbc.update("UPDATE spa SET meta = JSON_SET(COALESCE(meta, JSON_OBJECT()), '$.listedHours', ?) WHERE id = ?",
                listed != null ? "google" : "standard", spaId);
    }

    private Map<String, String> read(String hoursJson) {
        if (hoursJson == null || hoursJson.isBlank()) return null;
        try {
            return json.readValue(hoursJson, new TypeReference<Map<String, String>>() {});
        } catch (Exception e) {
            return null;
        }
    }
}
