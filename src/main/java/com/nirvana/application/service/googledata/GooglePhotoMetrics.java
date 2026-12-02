package com.nirvana.application.service.googledata;

import io.micrometer.core.instrument.MeterRegistry;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.LongAdder;

/**
 * Counts spa carousel requests by where they were answered from: our stored photos (free) or Google
 * Places (billed per request). Exposed as the Micrometer counter {@code nirvana.google.photos.served}
 * (tags kind, source), written to google_photo_serving_daily once a minute for the admin screen, and
 * logged as a one-line summary for each minute that had traffic.
 */
@Slf4j
@Component
public class GooglePhotoMetrics {

    public enum Kind { LIST, IMAGE }
    public enum Source { STORED, GOOGLE }

    private final JdbcTemplate jdbc;
    private final MeterRegistry registry;
    private final Map<Kind, Map<Source, LongAdder>> pending = new EnumMap<>(Kind.class);

    public GooglePhotoMetrics(JdbcTemplate jdbc, MeterRegistry registry) {
        this.jdbc = jdbc;
        this.registry = registry;
        for (Kind k : Kind.values()) {
            Map<Source, LongAdder> bySource = new EnumMap<>(Source.class);
            for (Source s : Source.values()) bySource.put(s, new LongAdder());
            pending.put(k, bySource);
        }
    }

    public void served(Kind kind, Source source) {
        pending.get(kind).get(source).increment();
        registry.counter("nirvana.google.photos.served", "kind", key(kind), "source", key(source)).increment();
    }

    /** Writes the counts gathered since the last flush to today's row. */
    @Scheduled(fixedDelayString = "${google-photos.metrics-flush-ms:60000}", initialDelayString = "${google-photos.metrics-flush-ms:60000}")
    public void flush() {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        StringBuilder line = new StringBuilder();
        for (Kind k : Kind.values()) {
            for (Source s : Source.values()) {
                long n = pending.get(k).get(s).sumThenReset();
                if (n == 0) continue;
                try {
                    jdbc.update("""
                            INSERT INTO google_photo_serving_daily (day, kind, source, requests) VALUES (?,?,?,?)
                            ON DUPLICATE KEY UPDATE requests = requests + VALUES(requests)""", today, key(k), key(s), n);
                } catch (RuntimeException e) {
                    pending.get(k).get(s).add(n);
                    log.warn("Could not save Google photo serving counts: {}", e.getMessage());
                    return;
                }
                line.append(line.isEmpty() ? "" : ", ").append(key(k)).append(' ').append(key(s)).append('=').append(n);
            }
        }
        if (!line.isEmpty()) log.info("Spa carousel photos served since last minute: {}", line);
    }

    /** Totals per kind and source over the last {@code days} days (today included), and the share served from storage. */
    public record Summary(int days, long storedLists, long googleLists, long storedImages, long googleImages, double storedShare) {}

    public Summary summary(int days) {
        Map<String, Long> totals = new LinkedHashMap<>();
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT kind, source, SUM(requests) AS n FROM google_photo_serving_daily
                 WHERE day > ? GROUP BY kind, source""", LocalDate.now(ZoneOffset.UTC).minusDays(days));
        for (Map<String, Object> r : rows) totals.put(r.get("kind") + ":" + r.get("source"), ((Number) r.get("n")).longValue());
        // Counts not yet flushed belong to today too.
        for (Kind k : Kind.values()) for (Source s : Source.values()) totals.merge(key(k) + ":" + key(s), pending.get(k).get(s).sum(), Long::sum);
        long sl = totals.getOrDefault("list:stored", 0L), gl = totals.getOrDefault("list:google", 0L);
        long si = totals.getOrDefault("image:stored", 0L), gi = totals.getOrDefault("image:google", 0L);
        long all = sl + gl + si + gi;
        return new Summary(days, sl, gl, si, gi, all == 0 ? 0 : (double) (sl + si) / all);
    }

    private static String key(Enum<?> e) {
        return e.name().toLowerCase(java.util.Locale.ROOT);
    }
}
