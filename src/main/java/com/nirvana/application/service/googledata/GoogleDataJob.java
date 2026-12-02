package com.nirvana.application.service.googledata;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Runs the Google data collection while an admin has it switched on. New spas come first: city
 * search pages are fetched and each spa new to Nirvana is listed straight away (when auto-listing
 * is on). Once every city page is done, each listed spa's details and newest reviews are filled in.
 *
 * Up to {@code scrapedo.workers} calls (10, scrape.do's limit) are in flight at all times: a worker
 * takes the next piece of work as soon as it finishes one, instead of waiting for the slowest of a
 * batch. It stops by itself when the work is done or credits fall to the admin's floor.
 */
@Slf4j
@Service
public class GoogleDataJob implements DisposableBean {

    private final ScrapeDoClient scrapeDo;
    private final SpaGoogleEnricher enricher;
    private final LeadHarvester harvester;
    private final JdbcTemplate jdbc;
    private final int workers;
    private final ExecutorService pool;

    /** Work being done now ("page:12", "spa:34"), so it isn't handed out twice. */
    private final Set<String> inFlight = ConcurrentHashMap.newKeySet();
    private final AtomicInteger active = new AtomicInteger();
    private final AtomicBoolean dispatching = new AtomicBoolean();

    public GoogleDataJob(ScrapeDoClient scrapeDo, SpaGoogleEnricher enricher, LeadHarvester harvester, JdbcTemplate jdbc,
                         @Value("${scrapedo.workers:10}") int workers) {
        this.scrapeDo = scrapeDo;
        this.enricher = enricher;
        this.harvester = harvester;
        this.jdbc = jdbc;
        this.workers = Math.max(1, Math.min(workers, 10));
        this.pool = Executors.newFixedThreadPool(this.workers, r -> {
            Thread t = new Thread(r, "google-data");
            t.setDaemon(true);
            return t;
        });
    }

    /** {@code scope}: ALL (every city, then every listed spa) or SELECTED (only the cities admins imported). */
    public record Status(boolean configured, boolean running, String scope, boolean autoOnboard, int creditFloor, Integer credits,
                         String stoppedReason, int workers, int busyWorkers,
                         long spasWithListing, long spasDone, long spasNotFound, long spasFailed, long reviewsStored,
                         long pagesPlanned, long pagesDone, long pagesFailed, long leadsCreated, long spasOnboarded, long leadsTotal) {}

    public Status status(boolean askCredits) {
        Map<String, Object> job = jdbc.queryForMap("SELECT running, scope, auto_onboard, credit_floor, last_credits, stopped_reason FROM google_data_job WHERE id=1");
        Integer credits = askCredits ? scrapeDo.fetchRemainingCredits() : scrapeDo.remainingCredits();
        if (credits == null && job.get("last_credits") != null) credits = ((Number) job.get("last_credits")).intValue();
        Map<String, Object> spas = jdbc.queryForMap("""
                SELECT COUNT(*) AS listed,
                       SUM(p.status='DONE') AS done, SUM(p.status='NOT_FOUND') AS nf, SUM(p.status='FAILED') AS failed
                  FROM spa s LEFT JOIN spa_google_profile p ON p.spa_id = s.id
                 WHERE s.google_place_id IS NOT NULL AND s.google_place_id <> '' AND s.is_active = 1""");
        Map<String, Object> pages = jdbc.queryForMap("""
                SELECT COUNT(*) AS planned, SUM(status='DONE') AS done, SUM(status='FAILED') AS failed,
                       COALESCE(SUM(leads_created),0) AS leads, COALESCE(SUM(spas_onboarded),0) AS listed FROM lead_harvest_page""");
        return new Status(scrapeDo.configured(), bool(job.get("running")), (String) job.get("scope"), bool(job.get("auto_onboard")),
                num(job.get("credit_floor")).intValue(), credits, (String) job.get("stopped_reason"), workers, active.get(),
                num(spas.get("listed")).longValue(), num(spas.get("done")).longValue(), num(spas.get("nf")).longValue(),
                num(spas.get("failed")).longValue(),
                jdbc.queryForObject("SELECT COUNT(*) FROM spa_google_review", Long.class),
                num(pages.get("planned")).longValue(), num(pages.get("done")).longValue(), num(pages.get("failed")).longValue(),
                num(pages.get("leads")).longValue(), num(pages.get("listed")).longValue(),
                jdbc.queryForObject("SELECT COUNT(*) FROM spa_lead", Long.class));
    }

    /** The all-cities run: every city on the list, then every listed spa's details and reviews. */
    public void start(Integer creditFloor, Boolean autoOnboard) {
        if (!scrapeDo.configured()) throw new IllegalStateException("Set SCRAPEDO_TOKEN on the server first.");
        harvester.plan();
        jdbc.update("""
                UPDATE google_data_job SET running=1, scope='ALL', stopped_reason=NULL, credit_floor=COALESCE(?,credit_floor),
                       auto_onboard=COALESCE(?,auto_onboard), updated_at=? WHERE id=1""", creditFloor, autoOnboard, now());
    }

    /**
     * Imports one city or place ahead of everything else. If the collector is stopped it starts on
     * just the cities asked for, and stops once they are done; if the all-cities run is going, the
     * city jumps the queue. {@code again} searches a city already done once more, for spas opened since.
     */
    @Transactional
    public LeadHarvester.Imported importCity(String name, Double radiusKm, Double areaKm, boolean details, boolean again,
                                             Integer creditFloor, Boolean autoOnboard, Integer expectedPages) {
        if (!scrapeDo.configured()) throw new IllegalStateException("Set SCRAPEDO_TOKEN on the server first.");
        LeadHarvester.Imported imported = harvester.importCity(name, radiusKm, areaKm, details, again, expectedPages);
        jdbc.update("""
                UPDATE google_data_job SET scope = CASE WHEN running=1 THEN scope ELSE 'SELECTED' END, running=1, stopped_reason=NULL,
                       credit_floor=COALESCE(?,credit_floor), auto_onboard=COALESCE(?,auto_onboard), updated_at=? WHERE id=1""",
                creditFloor, autoOnboard, now());
        return imported;
    }

    public LeadHarvester.Preview preview(String name, Double radiusKm, Double areaKm, boolean again) {
        return harvester.preview(name, radiusKm, areaKm, again);
    }

    public java.util.List<LeadHarvester.CityProgress> cities() {
        return harvester.cities();
    }

    public void pause() {
        stop("Paused by an admin.");
    }

    /** scrape.do calls this collector has in flight now (the photo collection shares the same limit). */
    public int busyWorkers() {
        return active.get();
    }

    /** Lets spas and pages that failed earlier be tried again (after a fix or an outage). */
    public int retryFailed() {
        return jdbc.update("UPDATE spa_google_profile SET status='PENDING', attempts=0 WHERE status='FAILED'")
                + jdbc.update("UPDATE lead_harvest_page SET status='PENDING', attempts=0 WHERE status='FAILED'");
    }

    private void stop(String reason) {
        jdbc.update("UPDATE google_data_job SET running=0, stopped_reason=?, last_credits=COALESCE(?,last_credits), updated_at=? WHERE id=1",
                reason, scrapeDo.remainingCredits(), now());
    }

    /** Every couple of seconds: tops the workers up to full with the next work. */
    @Scheduled(fixedDelayString = "${scrapedo.dispatch-delay-ms:2000}", initialDelayString = "${scrapedo.initial-delay-ms:30000}")
    public void dispatch() {
        if (!dispatching.compareAndSet(false, true)) return;
        try {
            Map<String, Object> job = jdbc.queryForMap("SELECT running, scope, auto_onboard, credit_floor FROM google_data_job WHERE id=1");
            if (!bool(job.get("running"))) return;
            if (!scrapeDo.configured()) { stop("SCRAPEDO_TOKEN is not set on the server."); return; }
            int floor = num(job.get("credit_floor")).intValue();
            Integer credits = scrapeDo.remainingCredits();
            if (credits == null) credits = scrapeDo.fetchRemainingCredits();
            if (credits != null && credits <= floor) { stop("Stopped at the credit floor (" + credits + " credits left)."); return; }
            boolean onboard = bool(job.get("auto_onboard"));
            boolean selected = "SELECTED".equals(job.get("scope"));

            int free = workers - active.get();
            if (free <= 0) return;
            // New spas first: city search pages, the cities admins imported ahead of the rest.
            for (var page : harvester.pending(free + inFlight.size(), selected)) {
                if (free <= 0) break;
                if (submit("page:" + page.id(), () -> harvester.fetch(page, onboard))) free--;
            }
            // Then fill in listed spas' details and reviews, only once no city page is left.
            boolean pagesLeft = !harvester.pending(1, selected).isEmpty() || !noPagesInFlight();
            if (free > 0 && !pagesLeft) {
                for (Long spaId : spasToDetail(selected, free + inFlight.size())) {
                    if (free <= 0) break;
                    if (submit("spa:" + spaId, () -> enricher.enrich(spaId))) free--;
                }
            }
            if (active.get() == 0 && inFlight.isEmpty() && !pagesLeft && spasToDetail(selected, 1).isEmpty()) {
                harvester.detailsDone();
                stop(selected ? "Finished the cities you imported." : "Finished: every planned city page and every listed spa is done.");
            }
        } catch (RuntimeException e) {
            log.warn("Google data dispatch failed", e);
        } finally {
            dispatching.set(false);
        }
    }

    /** Spas still to collect: every listed spa, or in a SELECTED run only those in the imported cities. */
    private java.util.List<Long> spasToDetail(boolean selected, int limit) {
        return selected ? enricher.pendingNear(harvester.detailAreas(), limit) : enricher.pending(limit);
    }

    private boolean noPagesInFlight() {
        return inFlight.stream().noneMatch(k -> k.startsWith("page:"));
    }

    private boolean submit(String key, Runnable work) {
        if (!inFlight.add(key)) return false;
        active.incrementAndGet();
        pool.execute(() -> {
            try {
                work.run();
            } catch (ScrapeDoClient.ScrapeDoException e) {
                if (e.outOfCredits()) stop("scrape.do stopped accepting requests: " + e.getMessage());
                else log.warn("Google data work {} failed: {}", key, e.getMessage());
            } catch (RuntimeException e) {
                log.warn("Google data work {} failed", key, e);
            } finally {
                try {
                    jdbc.update("UPDATE google_data_job SET last_credits=COALESCE(?,last_credits) WHERE id=1", scrapeDo.remainingCredits());
                } catch (RuntimeException ignored) {
                    // Only a progress figure.
                }
                active.decrementAndGet();
                inFlight.remove(key);
            }
        });
        return true;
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
