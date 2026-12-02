package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Adds the Google Data collector's ability to load more photos of existing spas: the photo URLs
 * scrape.do gives for each published spa in the configured cities ({@code google-photos.prefetch.cities},
 * Tier 1, Delhi NCR first, worked through in that order) are stored in our tables, and the spa photo
 * carousel serves them from there (see GooglePhotoServing). scrape.do has no photos endpoint, so each spa takes
 * two calls: the Maps plugin's place call (10 credits), whose images are one photo per category, and, when
 * {@code google-photos.prefetch.gallery} is on, the listing's "See photos" gallery opened in scrape.do's
 * browser (about 25 credits), which has the rest. If the gallery gives nothing, the category photos are kept.
 * Photos in customer reviews are not collected.
 *
 * Resumable and idempotent: where each spa stands is kept on spa_google_profile (photos_status), a
 * spa whose photos are DONE is not paid for again until {@code refresh-days} have passed, and a
 * spa collected again ends up with the same photos (the listing's current ones replace the stored).
 *
 * Runs while switched on from the admin Google data screen or by {@code google-photos.prefetch.cron};
 * stops by itself when done or at the collector's credit floor. Its workers and the collector's
 * together never exceed scrape.do's 10 concurrent requests (by default it uses all 10 that are free).
 * {@code requests-per-minute} can space calls out further; 0 (the default) means no spacing.
 */
@Slf4j
@Service
public class GooglePhotoPrefetch implements DisposableBean {

    static final int MAX_ATTEMPTS = 3;
    /** The most photo URLs kept for one spa. */
    static final int MAX_STORED = 200;
    /** scrape.do's concurrent request limit, shared with the Google data collector. */
    static final int SCRAPEDO_CONCURRENCY = 10;
    /** Credits a place call costs, and a rendered gallery page (residential proxy and browser). */
    private static final int PLACE_CREDITS = 10, GALLERY_CREDITS = 25;
    /** Photos in a listing's gallery: owner photos (/p/) and visitors' listing photos (/gps-cs-s/), not avatars. */
    private static final Pattern GALLERY_PHOTO =
            Pattern.compile("https://lh\\d\\.googleusercontent\\.com/(?:p|gps-cs-s)/[A-Za-z0-9_-]{20,}");

    private final ScrapeDoClient scrapeDo;
    private final GoogleDataJob collector;
    private final GooglePhotoMetrics metrics;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final List<String> cities;
    private final int workers;
    private final int maxPhotos;
    private final boolean gallery;
    /** Credits each spa costs. */
    private final int creditsPerSpa;
    private final int refreshDays;
    private final long spacingMs;
    private final ExecutorService pool;

    private final Set<Long> inFlight = ConcurrentHashMap.newKeySet();
    private final AtomicInteger active = new AtomicInteger();
    private final AtomicBoolean dispatching = new AtomicBoolean();
    private long nextCallAt;

    public GooglePhotoPrefetch(ScrapeDoClient scrapeDo, GoogleDataJob collector, GooglePhotoMetrics metrics, JdbcTemplate jdbc, ObjectMapper json,
                               @Value("${google-photos.prefetch.cities:" + DEFAULT_CITIES + "}") List<String> cities,
                               @Value("${google-photos.prefetch.workers:10}") int workers,
                               @Value("${google-photos.prefetch.requests-per-minute:0}") int requestsPerMinute,
                               @Value("${google-photos.max-photos:60}") int maxPhotos,
                               @Value("${google-photos.prefetch.refresh-days:90}") int refreshDays,
                               @Value("${google-photos.prefetch.gallery:true}") boolean gallery) {
        this.scrapeDo = scrapeDo;
        this.collector = collector;
        this.metrics = metrics;
        this.jdbc = jdbc;
        this.json = json;
        this.cities = cities.stream().map(String::strip).filter(s -> !s.isEmpty()).distinct().toList();
        this.workers = Math.max(1, Math.min(workers, SCRAPEDO_CONCURRENCY));
        this.maxPhotos = Math.max(1, Math.min(maxPhotos, MAX_STORED));
        this.refreshDays = Math.max(0, refreshDays);
        this.gallery = gallery;
        this.creditsPerSpa = PLACE_CREDITS + (gallery ? GALLERY_CREDITS : 0);
        this.spacingMs = requestsPerMinute <= 0 ? 0 : 60_000L / requestsPerMinute;
        this.pool = Executors.newFixedThreadPool(this.workers, r -> {
            Thread t = new Thread(r, "google-photos");
            t.setDaemon(true);
            return t;
        });
    }

    public record Status(boolean configured, boolean running, String stoppedReason, List<String> cities, int workers, int busyWorkers,
                         Integer credits, int creditFloor, int creditsPerSpa, long spasInScope, long spasDone, long spasWaiting, long spasFailed,
                         long spasNotFound, long photosStored, GooglePhotoMetrics.Summary serving) {}

    public Status status() {
        Map<String, Object> job = jdbc.queryForMap("SELECT running, stopped_reason FROM google_photo_prefetch_job WHERE id=1");
        Where scope = scope();
        Map<String, Object> c = jdbc.queryForMap("""
                SELECT COUNT(*) AS spas, SUM(p.photos_status='DONE') AS done, SUM(p.photos_status='FAILED') AS failed,
                       SUM(p.photos_status='NOT_FOUND' OR p.status='NOT_FOUND') AS nf,
                       COALESCE(SUM(JSON_LENGTH(p.images_json)),0) AS photos
                  FROM spa s LEFT JOIN spa_google_profile p ON p.spa_id = s.id
                 WHERE """ + PUBLISHED + " AND (" + scope.sql + ")", scope.args.toArray());
        long spas = num(c.get("spas")), done = num(c.get("done")), failed = num(c.get("failed")), nf = num(c.get("nf"));
        Integer credits = scrapeDo.remainingCredits();
        return new Status(scrapeDo.configured(), bool(job.get("running")), (String) job.get("stopped_reason"), cities, workers, active.get(),
                credits, creditFloor(), creditsPerSpa, spas, done, Math.max(0, spas - done - failed - nf), failed, nf, num(c.get("photos")),
                metrics.summary(30));
    }

    public void start() {
        if (!scrapeDo.configured()) throw new IllegalStateException("Set SCRAPEDO_TOKEN on the server first.");
        jdbc.update("UPDATE google_photo_prefetch_job SET running=1, stopped_reason=NULL, started_at=?, updated_at=? WHERE id=1", now(), now());
        log.info("Spa photo collection started for {}", cities);
    }

    public void pause() {
        stop("Paused by an admin.");
    }

    /** Lets spas whose photos failed earlier be tried again. */
    public int retryFailed() {
        return jdbc.update("UPDATE spa_google_profile SET photos_status='PENDING', photo_attempts=0 WHERE photos_status='FAILED'");
    }

    /** The schedule ({@code google-photos.prefetch.cron}, off unless set) switches the collection on. */
    @Scheduled(cron = "${google-photos.prefetch.cron:-}", zone = "Asia/Kolkata")
    public void scheduledStart() {
        if (!scrapeDo.configured()) return;
        if (jdbc.update("UPDATE google_photo_prefetch_job SET running=1, stopped_reason=NULL, started_at=?, updated_at=? WHERE id=1 AND running=0",
                now(), now()) > 0) log.info("Scheduled spa photo collection started for {}", cities);
    }

    private void stop(String reason) {
        jdbc.update("UPDATE google_photo_prefetch_job SET running=0, stopped_reason=?, updated_at=? WHERE id=1", reason, now());
        log.info("Spa photo collection stopped: {}", reason);
    }

    /** Every few seconds while running: tops the workers up with the next spas. */
    @Scheduled(fixedDelayString = "${google-photos.prefetch.dispatch-delay-ms:3000}", initialDelayString = "${scrapedo.initial-delay-ms:30000}")
    public void dispatch() {
        if (!dispatching.compareAndSet(false, true)) return;
        try {
            if (!bool(jdbc.queryForObject("SELECT running FROM google_photo_prefetch_job WHERE id=1", Object.class))) return;
            if (!scrapeDo.configured()) { stop("SCRAPEDO_TOKEN is not set on the server."); return; }
            int floor = creditFloor();
            Integer credits = scrapeDo.remainingCredits();
            if (credits == null) credits = scrapeDo.fetchRemainingCredits();
            if (credits != null && credits <= floor + creditsPerSpa) { stop("Stopped at the credit floor (" + credits + " credits left)."); return; }
            // The collector's calls count against the same scrape.do concurrency.
            int free = Math.min(workers - active.get(), SCRAPEDO_CONCURRENCY - collector.busyWorkers() - active.get());
            if (free > 0) {
                for (Long spaId : pending(free + inFlight.size())) {
                    if (free <= 0) break;
                    if (submit(spaId)) free--;
                }
            }
            if (active.get() == 0 && inFlight.isEmpty() && pending(1).isEmpty()) stop("Finished: every spa in " + String.join(", ", cities) + " has its photos.");
        } catch (RuntimeException e) {
            log.warn("Spa photo dispatch failed", e);
        } finally {
            dispatching.set(false);
        }
    }

    private boolean submit(long spaId) {
        if (!inFlight.add(spaId)) return false;
        active.incrementAndGet();
        pool.execute(() -> {
            try {
                prefetch(spaId);
            } catch (ScrapeDoClient.ScrapeDoException e) {
                if (e.outOfCredits()) stop("scrape.do stopped accepting requests: " + e.getMessage());
            } catch (RuntimeException e) {
                log.warn("Collecting photos for spa {} failed", spaId, e);
            } finally {
                active.decrementAndGet();
                inFlight.remove(spaId);
            }
        });
        return true;
    }

    private static final String PUBLISHED = " s.google_place_id IS NOT NULL AND s.google_place_id <> '' AND s.is_active = 1 AND s.is_verified = 1";

    /** Spas whose photos are still to collect: city by city in the configured order, most-reviewed first. */
    public List<Long> pending(int limit) {
        Where scope = scope();
        List<Object> args = new ArrayList<>(scope.args);
        args.add(MAX_ATTEMPTS);
        args.add(refreshDays);
        args.add(refreshDays);
        args.addAll(scope.rankArgs);
        args.add(limit);
        return jdbc.queryForList("""
                SELECT s.id FROM spa s LEFT JOIN spa_google_profile p ON p.spa_id = s.id
                 WHERE """ + PUBLISHED + " AND (" + scope.sql + """
                )
                   AND (p.status IS NULL OR p.status <> 'NOT_FOUND')
                   AND (p.spa_id IS NULL OR p.photos_status IS NULL OR (p.photos_status = 'PENDING' AND p.photo_attempts < ?)
                        OR (? > 0 AND p.photos_status = 'DONE' AND p.photos_fetched_at < UTC_TIMESTAMP() - INTERVAL ? DAY))
                 ORDER BY """ + " " + scope.rank + """
                , s.rating_count DESC, s.id LIMIT ?""", Long.class, args.toArray());
    }

    /** The Tier 1 cities, Delhi NCR first. */
    static final String DEFAULT_CITIES = "Gurugram,Delhi,Noida,Ghaziabad,Faridabad,Greater Noida,"
            + "Mumbai,Navi Mumbai,Thane,Bengaluru,Hyderabad,Chennai,Kolkata,Pune,Ahmedabad";

    /** {@code sql}: the spa is in one of the cities; {@code rank}: the position of its first city (to order by). */
    private record Where(String sql, List<Object> args, String rank, List<Object> rankArgs) {}

    /**
     * Spas in the configured cities: by the city on the spa record (or another name for it), or by
     * position for a city on the list.
     */
    private Where scope() {
        List<String> each = new ArrayList<>();
        List<List<Object>> eachArgs = new ArrayList<>();
        for (String city : cities) {
            Set<String> names = new LinkedHashSet<>();
            names.add(city.toLowerCase(Locale.ROOT));
            List<Object> args = new ArrayList<>();
            StringBuilder box = new StringBuilder();
            LeadHarvester.listed(city).ifPresent(c -> {
                names.add(c.name().toLowerCase(Locale.ROOT));
                names.addAll(LeadHarvester.aliasesOf(c.name()));
                double dLat = c.radiusKm() / 111.0, dLng = c.radiusKm() / (111.0 * Math.cos(Math.toRadians(c.lat())));
                box.append(" OR (s.latitude BETWEEN ? AND ? AND s.longitude BETWEEN ? AND ?)");
                args.addAll(List.of(c.lat() - dLat, c.lat() + dLat, c.lng() - dLng, c.lng() + dLng));
            });
            List<Object> all = new ArrayList<>(names);
            all.addAll(args);
            each.add("(LOWER(TRIM(s.city)) IN (" + String.join(",", names.stream().map(n -> "?").toList()) + ")" + box + ")");
            eachArgs.add(all);
        }
        if (each.isEmpty()) return new Where("FALSE", List.of(), "s.id", List.of());
        List<Object> args = new ArrayList<>();
        eachArgs.forEach(args::addAll);
        StringBuilder rank = new StringBuilder("CASE");
        for (int i = 0; i < each.size(); i++) rank.append(" WHEN ").append(each.get(i)).append(" THEN ").append(i);
        rank.append(" ELSE ").append(each.size()).append(" END");
        return new Where(String.join(" OR ", each), args, rank.toString(), args);
    }

    /**
     * Collects one spa's photos from its listing (one call). Running out of credits is passed on; other
     * errors are recorded on the spa.
     */
    public void prefetch(long spaId) {
        String placeId = jdbc.query("SELECT google_place_id FROM spa WHERE id=?", rs -> rs.next() ? rs.getString(1) : null, spaId);
        if (placeId == null || placeId.isBlank()) return;
        jdbc.update("""
                INSERT INTO spa_google_profile (spa_id, google_place_id, status, attempts, updated_at) VALUES (?,?, 'PENDING', 0, ?)
                ON DUPLICATE KEY UPDATE google_place_id=VALUES(google_place_id)""", spaId, placeId, now());
        Set<String> found = new LinkedHashSet<>();
        try {
            pace();
            JsonNode place = scrapeDo.place(placeId).path("place_results");
            if (place.isMissingNode() || place.isEmpty()) throw new ScrapeDoClient.ScrapeDoException("Empty listing", true, false);
            add(found, place.path("thumbnail"));
            for (JsonNode i : place.path("images")) add(found, i.isTextual() ? i : i.path("thumbnail"));
            int tiles = found.size(), fromGallery = gallery ? gallery(spaId, placeId, found) : 0;
            int stored = save(spaId, found);
            log.info("Stored {} listing photos for spa {} ({} from the listing, {} more from its gallery)", stored, spaId, tiles, fromGallery);
        } catch (ScrapeDoClient.ScrapeDoException e) {
            if (e.outOfCredits()) {
                jdbc.update("UPDATE spa_google_profile SET last_error=?, updated_at=? WHERE spa_id=?", clip(e.getMessage()), now(), spaId);
                throw e;
            }
            failed(spaId, e.notFound(), e.getMessage());
        } catch (RuntimeException e) {
            log.warn("Collecting photos for spa {} failed", spaId, e);
            failed(spaId, false, e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }

    /**
     * Adds the photos in the listing's "See photos" gallery to {@code found}; returns how many were new.
     * A gallery that fails or has nothing new leaves the listing's own photos; running out of credits is passed on.
     */
    private int gallery(long spaId, String placeId, Set<String> found) {
        try {
            pace();
            List<String> photos = galleryPhotos(scrapeDo.galleryPage(placeId));
            int before = found.size();
            Set<String> keys = new java.util.HashSet<>();
            for (String url : found) keys.add(photoKey(url));
            for (String url : photos) if (keys.add(photoKey(url))) found.add(url);
            if (photos.isEmpty()) log.warn("Google's photo gallery for spa {} had no photos to read; the page may have changed", spaId);
            return found.size() - before;
        } catch (ScrapeDoClient.ScrapeDoException e) {
            if (e.outOfCredits()) throw e;
            log.warn("Photo gallery for spa {} failed: {}", spaId, e.getMessage());
            return 0;
        }
    }

    /** The photo URLs in a rendered gallery page, in page order, each once (no size ending). */
    static List<String> galleryPhotos(String html) {
        if (html == null) return List.of();
        String page = html.replace("\\u003d", "=").replace("\\u0026", "&").replace("\\/", "/").replace("&amp;", "&");
        Set<String> out = new LinkedHashSet<>();
        Matcher m = GALLERY_PHOTO.matcher(page);
        while (m.find()) out.add(m.group());
        return List.copyOf(out);
    }

    /** Stores the listing's photos in place of any stored before (other sizes of one photo count once). Returns how many. */
    private int save(long spaId, Collection<String> found) {
        ArrayNode photos = merge(json, null, found, maxPhotos);
        jdbc.update("""
                UPDATE spa_google_profile SET images_json=?, photos_status='DONE', photos_fetched_at=?, updated_at=?
                 WHERE spa_id=?""", photos.isEmpty() ? null : photos.toString(), now(), now(), spaId);
        return photos.size();
    }

    private void failed(long spaId, boolean notFound, String message) {
        jdbc.update("""
                UPDATE spa_google_profile SET
                       photos_status = CASE WHEN ? THEN 'NOT_FOUND' WHEN photo_attempts+1 >= ? THEN 'FAILED' ELSE 'PENDING' END,
                       photo_attempts = photo_attempts+1, last_error=?, updated_at=?
                 WHERE spa_id=?""", notFound, MAX_ATTEMPTS, clip(message), now(), spaId);
    }

    private static void add(Set<String> out, JsonNode url) {
        if (url != null && url.isTextual() && SpaGoogleEnricher.googleImage(url.asText())) out.add(url.asText());
    }

    /**
     * The stored URLs followed by the new ones, at most {@code max}, without repeats. The same photo
     * at another size (Google's "=w100-h100" ending) counts as a repeat.
     */
    static ArrayNode merge(ObjectMapper json, String existingJson, Collection<String> found, int max) {
        Map<String, String> byPhoto = new LinkedHashMap<>();
        if (existingJson != null) {
            try {
                for (JsonNode n : json.readTree(existingJson)) {
                    if (n.isTextual() && SpaGoogleEnricher.googleImage(n.asText())) byPhoto.putIfAbsent(photoKey(n.asText()), n.asText());
                }
            } catch (IOException ignored) {
                // Unreadable: replaced by what was found.
            }
        }
        for (String url : found) if (SpaGoogleEnricher.googleImage(url)) byPhoto.putIfAbsent(photoKey(url), url);
        ArrayNode out = json.createArrayNode();
        byPhoto.values().stream().limit(max).forEach(out::add);
        return out;
    }

    static String photoKey(String url) {
        return url.replaceFirst("=[a-z]\\d+[^/=]*$", "");
    }

    /** Spaces scrape.do calls from all workers to {@code requests-per-minute} (no spacing when 0). */
    private void pace() {
        long wait;
        synchronized (this) {
            long now = System.currentTimeMillis();
            long at = Math.max(now, nextCallAt);
            nextCallAt = at + spacingMs;
            wait = at - now;
        }
        if (wait <= 0) return;
        try {
            Thread.sleep(wait);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ScrapeDoClient.ScrapeDoException("Interrupted", false, false);
        }
    }

    private int creditFloor() {
        return jdbc.queryForObject("SELECT credit_floor FROM google_data_job WHERE id=1", Integer.class);
    }

    @Override
    public void destroy() {
        pool.shutdownNow();
    }

    private static String clip(String s) {
        return s == null ? null : s.length() <= 500 ? s : s.substring(0, 500);
    }

    private static boolean bool(Object o) {
        return o instanceof Boolean b ? b : o instanceof Number n && n.intValue() != 0;
    }

    private static long num(Object o) {
        return o instanceof Number n ? n.longValue() : 0;
    }

    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC);
    }
}
