package com.nirvana.application.service.website;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Reads the website of each published spa (the owner's, else the one on its Google listing) and keeps
 * what it says about services and prices, memberships, packages, offers, contact details and hours,
 * which the spa page shows as soon as it is read.
 *
 * Runs while switched on from the admin Google data screen or by {@code website-info.cron}; stops by
 * itself when every spa is read. Resumable and idempotent: where each spa stands is kept in
 * spa_website_info, and a spa that was read is read again only after {@code refresh-days}.
 */
@Slf4j
@Service
public class SpaWebsiteReader implements DisposableBean {

    static final int MAX_ATTEMPTS = 3;
    /** Photos from a spa's website shown on its page. */
    static final int MAX_PHOTOS = 12;

    private final SiteFetcher fetcher;
    private final WebsiteExtractor extractor;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final int workers;
    private final int refreshDays;
    private final double inputUsdPerMillion, outputUsdPerMillion;
    private final ExecutorService pool;
    private final AtomicInteger active = new AtomicInteger();
    private final Set<Long> inFlight = ConcurrentHashMap.newKeySet();
    private final AtomicBoolean dispatching = new AtomicBoolean();

    public SpaWebsiteReader(SiteFetcher fetcher, WebsiteExtractor extractor, JdbcTemplate jdbc, ObjectMapper json,
                            @Value("${website-info.workers:4}") int workers,
                            @Value("${website-info.refresh-days:60}") int refreshDays,
                            @Value("${website-info.input-usd-per-million:4}") double inputUsdPerMillion,
                            @Value("${website-info.output-usd-per-million:20}") double outputUsdPerMillion) {
        this.fetcher = fetcher;
        this.extractor = extractor;
        this.jdbc = jdbc;
        this.json = json;
        this.workers = Math.max(1, Math.min(workers, 10));
        this.refreshDays = Math.max(1, refreshDays);
        this.inputUsdPerMillion = inputUsdPerMillion;
        this.outputUsdPerMillion = outputUsdPerMillion;
        this.pool = Executors.newFixedThreadPool(this.workers, r -> {
            Thread t = new Thread(r, "spa-websites");
            t.setDaemon(true);
            return t;
        });
    }

    // ---- which spas ----

    private static final String WEBSITE = "COALESCE(NULLIF(TRIM(s.website_url), ''), NULLIF(TRIM(g.website), ''))";
    private static final String WITH_WEBSITE = """
             FROM spa s LEFT JOIN spa_google_profile g ON g.spa_id = s.id LEFT JOIN spa_website_info w ON w.spa_id = s.id
            WHERE s.is_active = 1 AND s.is_verified = 1 AND\s""" + WEBSITE + " IS NOT NULL";

    /** Spas still to read (never read, to try again, or read long ago), most-reviewed first. */
    public List<Long> pending(int limit) {
        return jdbc.queryForList("SELECT s.id" + WITH_WEBSITE + " " + """
                 AND (w.spa_id IS NULL OR w.status = 'PENDING' AND w.attempts < ?
                      OR w.status IN ('DONE', 'NO_INFO', 'MISMATCH') AND w.fetched_at < ?
                      OR w.website_url <>\s""" + WEBSITE + """
                     )
                 ORDER BY s.rating_count DESC, s.id LIMIT ?""", Long.class, MAX_ATTEMPTS, now().minusDays(refreshDays), limit);
    }

    // ---- reading one spa ----

    /** Reads one spa's website and stores what it says. Errors are recorded on the spa. */
    public void read(long spaId) {
        Map<String, Object> spa = jdbc.queryForList("SELECT s.name, s.city, " + WEBSITE + " AS website" + WITH_WEBSITE + " AND s.id = ?", spaId)
                .stream().findFirst().orElse(null);
        if (spa == null) return;
        String website = (String) spa.get("website");
        jdbc.update("""
                INSERT INTO spa_website_info (spa_id, website_url, status, attempts, updated_at) VALUES (?, ?, 'PENDING', 0, ?)
                ON DUPLICATE KEY UPDATE attempts = IF(website_url = VALUES(website_url), attempts, 0), website_url = VALUES(website_url)""",
                spaId, clip(website, 1000), now());
        SiteFetcher.Site site;
        try {
            site = fetcher.read(website);
        } catch (SiteFetcher.SiteException e) {
            failed(spaId, e.getMessage(), true);
            return;
        }
        try {
            WebsiteExtractor.Result r = extractor.extract((String) spa.get("name"), (String) spa.get("city"), site.pages());
            WebsiteExtractor.WebsiteInfo info = r.info().withPhotos(site.photos(MAX_PHOTOS));
            String status = !info.isThisSpa() ? "MISMATCH" : info.isEmpty() ? "NO_INFO" : "DONE";
            jdbc.update("""
                    UPDATE spa_website_info SET status=?, attempts=0, info_json=?, pages_json=?, fetched_via=?, model=?,
                           input_tokens=input_tokens+?, output_tokens=output_tokens+?, fetched_at=?, last_error=NULL, updated_at=?
                     WHERE spa_id=?""",
                    status, json.writeValueAsString(info), json.writeValueAsString(site.pages().stream().map(SiteFetcher.Page::url).toList()),
                    site.via(), extractor.model(), r.inputTokens(), r.outputTokens(), now(), now(), spaId);
            log.info("Read the website of spa {} ({} pages, {}): {} services, {} memberships, {} packages", spaId, site.pages().size(),
                    status, info.services().size(), info.memberships().size(), info.packages().size());
        } catch (WebsiteExtractor.ExtractException e) {
            failed(spaId, e.getMessage(), e.retryable());
        } catch (JsonProcessingException e) {
            failed(spaId, "Could not store the details.", false);
        }
    }

    private void failed(long spaId, String message, boolean retry) {
        jdbc.update("""
                UPDATE spa_website_info SET status = CASE WHEN ? AND attempts + 1 < ? THEN 'PENDING' ELSE 'FAILED' END,
                       attempts = attempts + 1, last_error = ?, updated_at = ? WHERE spa_id = ?""",
                retry, MAX_ATTEMPTS, clip(message, 500), now(), spaId);
        log.info("Reading the website of spa {} failed: {}", spaId, message);
    }

    /** What the spa page shows: the details read from the spa's website, when they are this spa's. */
    public Optional<Map<String, Object>> published(long spaId) {
        return jdbc.queryForList("""
                SELECT w.website_url, w.info_json, w.fetched_at FROM spa_website_info w JOIN spa s ON s.id = w.spa_id
                 WHERE w.spa_id = ? AND w.status = 'DONE' AND s.is_active = 1 AND s.is_verified = 1""", spaId).stream().findFirst();
    }

    // ---- the job ----

    public record Status(boolean configured, boolean running, String stoppedReason, String model, int workers, int busyWorkers,
                         long spasWithWebsite, long spasDone, long spasWaiting, long spasNoInfo, long spasMismatch, long spasFailed,
                         long inputTokens, long outputTokens, double estimatedUsd) {}

    public Status status() {
        Map<String, Object> job = jdbc.queryForMap("SELECT running, stopped_reason FROM spa_website_job WHERE id=1");
        Map<String, Object> c = jdbc.queryForMap("SELECT COUNT(*) AS spas, SUM(w.status='DONE') AS done, SUM(w.status='NO_INFO') AS noinfo,"
                + " SUM(w.status='MISMATCH') AS mismatch, SUM(w.status='FAILED') AS failed" + WITH_WEBSITE);
        Map<String, Object> t = jdbc.queryForMap("SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o FROM spa_website_info");
        long spas = num(c.get("spas")), done = num(c.get("done")), noInfo = num(c.get("noinfo")), mismatch = num(c.get("mismatch")),
                failed = num(c.get("failed")), in = num(t.get("i")), out = num(t.get("o"));
        double usd = Math.round((in * inputUsdPerMillion + out * outputUsdPerMillion) / 1e6 * 100) / 100.0;
        return new Status(extractor.configured(), bool(job.get("running")), (String) job.get("stopped_reason"), extractor.model(),
                workers, active.get(), spas, done, Math.max(0, spas - done - noInfo - mismatch - failed), noInfo, mismatch, failed, in, out, usd);
    }

    public void start() {
        if (!extractor.configured()) throw new IllegalStateException("Set ANTHROPIC_API_KEY on the server first.");
        jdbc.update("UPDATE spa_website_job SET running=1, stopped_reason=NULL, started_at=?, updated_at=? WHERE id=1", now(), now());
        log.info("Spa website reading started");
    }

    public void pause() {
        stop("Paused by an admin.");
    }

    /** Lets spas whose websites failed be tried again. */
    public int retryFailed() {
        return jdbc.update("UPDATE spa_website_info SET status='PENDING', attempts=0 WHERE status='FAILED'");
    }

    /** The schedule ({@code website-info.cron}, off unless set) switches the reading on. */
    @Scheduled(cron = "${website-info.cron:-}", zone = "Asia/Kolkata")
    public void scheduledStart() {
        if (!extractor.configured()) return;
        if (jdbc.update("UPDATE spa_website_job SET running=1, stopped_reason=NULL, started_at=?, updated_at=? WHERE id=1 AND running=0",
                now(), now()) > 0) log.info("Scheduled spa website reading started");
    }

    private void stop(String reason) {
        jdbc.update("UPDATE spa_website_job SET running=0, stopped_reason=?, updated_at=? WHERE id=1", reason, now());
        log.info("Spa website reading stopped: {}", reason);
    }

    /** Every few seconds while running: tops the workers up with the next spas. */
    @Scheduled(fixedDelayString = "${website-info.dispatch-delay-ms:3000}", initialDelayString = "${website-info.initial-delay-ms:30000}")
    public void dispatch() {
        if (!dispatching.compareAndSet(false, true)) return;
        try {
            if (!bool(jdbc.queryForObject("SELECT running FROM spa_website_job WHERE id=1", Object.class))) return;
            if (!extractor.configured()) { stop("ANTHROPIC_API_KEY is not set on the server."); return; }
            int free = workers - active.get();
            if (free > 0) {
                for (Long spaId : pending(free + inFlight.size())) {
                    if (free <= 0) break;
                    if (submit(spaId)) free--;
                }
            }
            if (active.get() == 0 && inFlight.isEmpty() && pending(1).isEmpty()) stop("Finished: every spa's website has been read.");
        } catch (RuntimeException e) {
            log.warn("Spa website dispatch failed", e);
        } finally {
            dispatching.set(false);
        }
    }

    private boolean submit(long spaId) {
        if (!inFlight.add(spaId)) return false;
        active.incrementAndGet();
        pool.execute(() -> {
            try {
                read(spaId);
            } catch (RuntimeException e) {
                log.warn("Reading the website of spa {} failed", spaId, e);
                failed(spaId, e.getClass().getSimpleName(), true);
            } finally {
                active.decrementAndGet();
                inFlight.remove(spaId);
            }
        });
        return true;
    }

    @Override
    public void destroy() {
        pool.shutdownNow();
    }

    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC);
    }

    private static long num(Object o) {
        return o == null ? 0 : ((Number) o).longValue();
    }

    private static boolean bool(Object o) {
        return o instanceof Boolean b ? b : o instanceof Number n && n.intValue() != 0;
    }

    private static String clip(String s, int len) {
        return s == null ? null : s.length() <= len ? s : s.substring(0, len);
    }
}
