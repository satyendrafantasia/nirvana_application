package com.nirvana.application.service.googledata;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Runs the Google data collection while an admin has it switched on: first every listed spa's
 * details and newest reviews, then new spa leads city by city. A few calls run at once (scrape.do
 * allows 10). It stops by itself when the work is done or credits fall to the floor set by the admin.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class GoogleDataJob implements DisposableBean {

    /** Calls in flight at once; scrape.do allows 10 per account. */
    static final int PARALLEL = 5;
    /** Each spa takes 3 calls, so fewer spas than pages per round. */
    static final int SPAS_PER_ROUND = 5, PAGES_PER_ROUND = 10;

    private final ScrapeDoClient scrapeDo;
    private final SpaGoogleEnricher enricher;
    private final LeadHarvester harvester;
    private final JdbcTemplate jdbc;

    private final ExecutorService pool = Executors.newFixedThreadPool(PARALLEL, r -> {
        Thread t = new Thread(r, "google-data");
        t.setDaemon(true);
        return t;
    });
    private final AtomicBoolean busy = new AtomicBoolean();

    public record Status(boolean configured, boolean running, int creditFloor, Integer credits, String stoppedReason,
                         long spasWithListing, long spasDone, long spasNotFound, long spasFailed, long reviewsStored,
                         long pagesPlanned, long pagesDone, long pagesFailed, long leadsCreated, long leadsTotal) {}

    public Status status(boolean askCredits) {
        Map<String, Object> job = jdbc.queryForMap("SELECT running, credit_floor, last_credits, stopped_reason FROM google_data_job WHERE id=1");
        Integer credits = askCredits ? scrapeDo.fetchRemainingCredits() : scrapeDo.remainingCredits();
        if (credits == null && job.get("last_credits") != null) credits = ((Number) job.get("last_credits")).intValue();
        Map<String, Object> spas = jdbc.queryForMap("""
                SELECT COUNT(*) AS listed,
                       SUM(p.status='DONE') AS done, SUM(p.status='NOT_FOUND') AS nf, SUM(p.status='FAILED') AS failed
                  FROM spa s LEFT JOIN spa_google_profile p ON p.spa_id = s.id
                 WHERE s.google_place_id IS NOT NULL AND s.google_place_id <> '' AND s.is_active = 1""");
        Map<String, Object> pages = jdbc.queryForMap("""
                SELECT COUNT(*) AS planned, SUM(status='DONE') AS done, SUM(status='FAILED') AS failed,
                       COALESCE(SUM(leads_created),0) AS leads FROM lead_harvest_page""");
        return new Status(scrapeDo.configured(), bool(job.get("running")), num(job.get("credit_floor")).intValue(), credits,
                (String) job.get("stopped_reason"),
                num(spas.get("listed")).longValue(), num(spas.get("done")).longValue(), num(spas.get("nf")).longValue(),
                num(spas.get("failed")).longValue(),
                jdbc.queryForObject("SELECT COUNT(*) FROM spa_google_review", Long.class),
                num(pages.get("planned")).longValue(), num(pages.get("done")).longValue(), num(pages.get("failed")).longValue(),
                num(pages.get("leads")).longValue(),
                jdbc.queryForObject("SELECT COUNT(*) FROM spa_lead", Long.class));
    }

    public void start(Integer creditFloor) {
        if (!scrapeDo.configured()) throw new IllegalStateException("Set SCRAPEDO_TOKEN on the server first.");
        jdbc.update("UPDATE google_data_job SET running=1, stopped_reason=NULL, credit_floor=COALESCE(?,credit_floor), updated_at=? WHERE id=1",
                creditFloor, now());
    }

    public void pause() {
        stop("Paused by an admin.");
    }

    /** Lets spas that failed earlier be tried again (after a fix or an outage). */
    public int retryFailed() {
        return jdbc.update("UPDATE spa_google_profile SET status='PENDING', attempts=0 WHERE status='FAILED'")
                + jdbc.update("UPDATE lead_harvest_page SET status='PENDING', attempts=0 WHERE status='FAILED'");
    }

    private void stop(String reason) {
        jdbc.update("UPDATE google_data_job SET running=0, stopped_reason=?, last_credits=COALESCE(?,last_credits), updated_at=? WHERE id=1",
                reason, scrapeDo.remainingCredits(), now());
    }

    /** One round of work, every few seconds while switched on. */
    @Scheduled(fixedDelayString = "${scrapedo.round-delay-ms:3000}", initialDelayString = "${scrapedo.initial-delay-ms:30000}")
    public void round() {
        if (!busy.compareAndSet(false, true)) return;
        try {
            Map<String, Object> job = jdbc.queryForMap("SELECT running, credit_floor FROM google_data_job WHERE id=1");
            if (!bool(job.get("running"))) return;
            if (!scrapeDo.configured()) { stop("SCRAPEDO_TOKEN is not set on the server."); return; }
            int floor = num(job.get("credit_floor")).intValue();
            Integer credits = scrapeDo.remainingCredits();
            if (credits == null) credits = scrapeDo.fetchRemainingCredits();
            if (credits != null && credits <= floor) { stop("Stopped at the credit floor (" + credits + " credits left)."); return; }

            List<Runnable> work = new ArrayList<>();
            for (Long spaId : enricher.pending(SPAS_PER_ROUND)) work.add(() -> enricher.enrich(spaId));
            if (work.isEmpty()) {
                var pages = harvester.pending(PAGES_PER_ROUND);
                if (pages.isEmpty() && harvester.plan() > 0) pages = harvester.pending(PAGES_PER_ROUND);
                for (var page : pages) work.add(() -> harvester.fetch(page));
            }
            if (work.isEmpty()) { stop("Finished: every listed spa and every planned city page is done."); return; }

            List<Future<?>> running = new ArrayList<>();
            for (Runnable w : work) running.add(pool.submit(w));
            for (Future<?> f : running) {
                try {
                    f.get();
                } catch (java.util.concurrent.ExecutionException e) {
                    if (e.getCause() instanceof ScrapeDoClient.ScrapeDoException s && s.outOfCredits()) {
                        stop("scrape.do stopped accepting requests: " + s.getMessage());
                    } else {
                        log.warn("Google data work failed", e.getCause());
                    }
                }
            }
            jdbc.update("UPDATE google_data_job SET last_credits=COALESCE(?,last_credits) WHERE id=1", scrapeDo.remainingCredits());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (RuntimeException e) {
            log.warn("Google data round failed", e);
        } finally {
            busy.set(false);
        }
    }

    @Override
    public void destroy() {
        pool.shutdownNow();
    }

    private static boolean bool(Object o) {
        return o instanceof Boolean b ? b : o instanceof Number n && n.intValue() != 0;
    }

    private static Number num(Object o) {
        return o instanceof Number n ? n : 0;
    }

    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC);
    }
}
