package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nirvana.application.service.SpaLeadService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Finds spas in India's tier 1 and tier 2 cities to add as leads. Each city is covered by a grid of
 * points a few kilometres apart; at each point Google Maps is searched for "spa" and "massage", a
 * page at a time (up to 20 results), with a further page only while pages come back full. Results
 * that are not spas (salons, gyms, clinics) are left out; the rest go through the normal lead
 * import, which skips spas already known.
 */
@Service
@RequiredArgsConstructor
public class LeadHarvester {

    /** A city to cover: its centre and how far out from it to search. */
    public record City(String name, int tier, double lat, double lng, double radiusKm) {}

    /** Tier 1 cities (and their big neighbours) get a wider search than tier 2. */
    public static final List<City> CITIES = List.of(
            new City("Delhi", 1, 28.6139, 77.2090, 16), new City("Mumbai", 1, 19.0760, 72.8777, 14),
            new City("Bengaluru", 1, 12.9716, 77.5946, 14), new City("Hyderabad", 1, 17.4065, 78.4772, 14),
            new City("Chennai", 1, 13.0500, 80.2400, 13), new City("Kolkata", 1, 22.5726, 88.3639, 12),
            new City("Pune", 1, 18.5204, 73.8567, 12), new City("Ahmedabad", 1, 23.0225, 72.5714, 12),
            new City("Gurugram", 1, 28.4595, 77.0466, 10), new City("Noida", 1, 28.5700, 77.3600, 9),
            new City("Ghaziabad", 2, 28.6692, 77.4538, 7), new City("Faridabad", 2, 28.4089, 77.3178, 7),
            new City("Navi Mumbai", 1, 19.0330, 73.0297, 8), new City("Thane", 1, 19.2183, 72.9781, 7),
            new City("Greater Noida", 2, 28.4744, 77.5040, 6),
            new City("Jaipur", 2, 26.9124, 75.7873, 9), new City("Lucknow", 2, 26.8467, 80.9462, 9),
            new City("Chandigarh", 2, 30.7333, 76.7794, 6), new City("Mohali", 2, 30.7046, 76.7179, 5),
            new City("Panchkula", 2, 30.6942, 76.8606, 4), new City("Zirakpur", 2, 30.6425, 76.8173, 3),
            new City("Indore", 2, 22.7196, 75.8577, 8), new City("Bhopal", 2, 23.2599, 77.4126, 7),
            new City("Nagpur", 2, 21.1458, 79.0882, 8), new City("Surat", 2, 21.1702, 72.8311, 8),
            new City("Vadodara", 2, 22.3072, 73.1812, 7), new City("Rajkot", 2, 22.3039, 70.8022, 6),
            new City("Kanpur", 2, 26.4499, 80.3319, 7), new City("Agra", 2, 27.1767, 78.0081, 6),
            new City("Varanasi", 2, 25.3176, 82.9739, 6), new City("Prayagraj", 2, 25.4358, 81.8463, 6),
            new City("Meerut", 2, 28.9845, 77.7064, 5), new City("Dehradun", 2, 30.3165, 78.0322, 6),
            new City("Ludhiana", 2, 30.9010, 75.8573, 7), new City("Amritsar", 2, 31.6340, 74.8723, 6),
            new City("Jalandhar", 2, 31.3260, 75.5762, 5), new City("Jammu", 2, 32.7266, 74.8570, 5),
            new City("Patna", 2, 25.5941, 85.1376, 7), new City("Ranchi", 2, 23.3441, 85.3096, 6),
            new City("Bhubaneswar", 2, 20.2961, 85.8245, 7), new City("Raipur", 2, 21.2514, 81.6296, 6),
            new City("Guwahati", 2, 26.1445, 91.7362, 7), new City("Siliguri", 2, 26.7271, 88.3953, 5),
            new City("Visakhapatnam", 2, 17.7231, 83.3013, 8), new City("Vijayawada", 2, 16.5062, 80.6480, 6),
            new City("Coimbatore", 2, 11.0168, 76.9558, 8), new City("Madurai", 2, 9.9252, 78.1198, 6),
            new City("Tiruchirappalli", 2, 10.7905, 78.7047, 5), new City("Kochi", 2, 9.9816, 76.2999, 8),
            new City("Thiruvananthapuram", 2, 8.5241, 76.9366, 6), new City("Kozhikode", 2, 11.2588, 75.7804, 5),
            new City("Mysuru", 2, 12.2958, 76.6394, 6), new City("Mangaluru", 2, 12.9141, 74.8560, 5),
            new City("Hubballi", 2, 15.3647, 75.1240, 5), new City("Goa", 2, 15.4909, 73.8278, 10),
            new City("Nashik", 2, 19.9975, 73.7898, 6), new City("Aurangabad", 2, 19.8762, 75.3433, 5),
            new City("Jodhpur", 2, 26.2389, 73.0243, 6), new City("Udaipur", 2, 24.5854, 73.7125, 5),
            new City("Gwalior", 2, 26.2183, 78.1828, 5), new City("Jabalpur", 2, 23.1815, 79.9864, 5),
            new City("Srinagar", 2, 34.0837, 74.7973, 5), new City("Dhanbad", 2, 23.7957, 86.4304, 4));

    static final List<String> KEYWORDS = List.of("spa", "massage");
    /** Points this far apart; each search covers roughly this much around its point. */
    static final double STEP_KM = 4.0;
    static final int ZOOM = 14;
    /** Pages per point and keyword at most (Google shows about 120 results, 6 pages). */
    static final int MAX_START = 60;
    static final int MAX_ATTEMPTS = 3;

    /** Google Maps categories that mean a spa or massage place. */
    private static final List<String> SPA_TYPES = List.of("spa", "massage", "ayurved", "wellness", "thai", "reflexolog",
            "aromatherap", "panchakarma");

    private final ScrapeDoClient scrapeDo;
    private final SpaLeadService leads;
    private final com.nirvana.application.service.LeadOnboardingService onboarding;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    /** The grid of points for a city, nearest the centre first. */
    static List<double[]> grid(City c) {
        List<double[]> out = new ArrayList<>();
        int n = (int) Math.ceil(c.radiusKm() / STEP_KM);
        double latStep = STEP_KM / 111.0, lngStep = STEP_KM / (111.0 * Math.cos(Math.toRadians(c.lat())));
        for (int i = -n; i <= n; i++) {
            for (int j = -n; j <= n; j++) {
                double dist = Math.hypot(i * STEP_KM, j * STEP_KM);
                if (dist <= c.radiusKm() + STEP_KM / 2) out.add(new double[]{c.lat() + i * latStep, c.lng() + j * lngStep, dist});
            }
        }
        out.sort((a, b) -> Double.compare(a[2], b[2]));
        return out;
    }

    /** Lists every first page to fetch; pages already listed are left as they are. Returns how many were added. */
    public int plan() {
        int added = 0;
        for (City c : CITIES) {
            for (double[] p : grid(c)) {
                for (String k : KEYWORDS) added += addPage(c.name(), k, p[0], p[1], 0);
            }
        }
        return added;
    }

    private int addPage(String city, String keyword, double lat, double lng, int start) {
        return jdbc.update("""
                INSERT IGNORE INTO lead_harvest_page (city, keyword, latitude, longitude, page_start, status, attempts, created_at)
                VALUES (?,?,?,?,?, 'PENDING', 0, ?)""", city, keyword, coord(lat), coord(lng), start, now());
    }

    public record Page(long id, String city, String keyword, double lat, double lng, int start) {}

    /** Pages still to fetch, tier 1 cities and centres first (they were listed in that order). */
    public List<Page> pending(int limit) {
        return jdbc.query("""
                SELECT id, city, keyword, latitude, longitude, page_start FROM lead_harvest_page
                 WHERE status='PENDING' AND attempts < ? ORDER BY page_start, id LIMIT ?""",
                (rs, i) -> new Page(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getDouble(4), rs.getDouble(5), rs.getInt(6)),
                MAX_ATTEMPTS, limit);
    }

    /**
     * Fetches one page and imports its spas as leads; with {@code onboard}, each spa new to Nirvana
     * is listed straight away (bookable, with the starter menu). Running out of credits is passed on.
     */
    public void fetch(Page page, boolean onboard) {
        try {
            JsonNode body = scrapeDo.search(page.keyword(), page.lat(), page.lng(), ZOOM, page.start());
            JsonNode rows = body.path("local_results");
            ArrayNode spas = json.createArrayNode();
            for (JsonNode r : rows) if (isSpa(r)) spas.add(r);
            List<Long> known = leadIds(spas);
            int created = spas.isEmpty() ? 0 : leads.importLeads(spas, "scrape.do maps " + page.city(), null).created();
            Integer listed = null;
            if (onboard && created > 0) {
                List<Long> fresh = new ArrayList<>(leadIds(spas));
                fresh.removeAll(known);
                var result = onboarding.onboard(fresh, com.nirvana.application.service.impl.BookingWindow.MAX_DAYS, null);
                listed = result.onboarded();
            }
            // A full page may have more behind it.
            if (rows.size() >= 20 && page.start() + 20 <= MAX_START && !spas.isEmpty()) {
                addPage(page.city(), page.keyword(), page.lat(), page.lng(), page.start() + 20);
            }
            jdbc.update("""
                    UPDATE lead_harvest_page SET status='DONE', results=?, spa_results=?, leads_created=?, spas_onboarded=?,
                           last_error=NULL, fetched_at=? WHERE id=?""", rows.size(), spas.size(), created, listed, now(), page.id());
        } catch (ScrapeDoClient.ScrapeDoException e) {
            if (e.outOfCredits()) throw e;
            // Deep pages often come back "no results": that page is simply the end.
            boolean end = e.notFound() || (page.start() > 0 && String.valueOf(e.getMessage()).toLowerCase(Locale.ROOT).contains("no result"));
            jdbc.update("""
                    UPDATE lead_harvest_page SET status = CASE WHEN ? THEN 'DONE' WHEN attempts+1 >= ? THEN 'FAILED' ELSE 'PENDING' END,
                           attempts=attempts+1, last_error=? WHERE id=?""",
                    end, MAX_ATTEMPTS, clip(e.getMessage()), page.id());
        } catch (RuntimeException e) {
            // A clash with another worker importing the same spa, or a bad row: try the page again later.
            jdbc.update("""
                    UPDATE lead_harvest_page SET status = CASE WHEN attempts+1 >= ? THEN 'FAILED' ELSE 'PENDING' END,
                           attempts=attempts+1, last_error=? WHERE id=?""",
                    MAX_ATTEMPTS, clip(e.getClass().getSimpleName() + ": " + e.getMessage()), page.id());
        }
    }

    /** Leads already recorded for these search results, by Maps cid or Place ID. */
    private List<Long> leadIds(JsonNode rows) {
        List<String> cids = new ArrayList<>(), places = new ArrayList<>();
        for (JsonNode r : rows) {
            String cid = r.path("data_cid").asText("");
            if (cid.matches("[0-9]{1,25}")) cids.add(cid);
            String place = r.path("place_id").asText("");
            if (!place.isBlank() && place.length() <= 255) places.add(place);
        }
        if (cids.isEmpty() && places.isEmpty()) return List.of();
        String c = cids.isEmpty() ? "NULL" : String.join(",", java.util.Collections.nCopies(cids.size(), "?"));
        String p = places.isEmpty() ? "NULL" : String.join(",", java.util.Collections.nCopies(places.size(), "?"));
        List<Object> args = new ArrayList<>(cids);
        args.addAll(places);
        return jdbc.queryForList("SELECT id FROM spa_lead WHERE google_cid IN (" + c + ") OR google_place_id IN (" + p + ")",
                Long.class, args.toArray());
    }

    static boolean isSpa(JsonNode r) {
        StringBuilder t = new StringBuilder(r.path("type").asText("")).append(' ');
        for (JsonNode x : r.path("types")) t.append(x.asText("")).append(' ');
        String types = t.toString().toLowerCase(Locale.ROOT);
        if (SPA_TYPES.stream().anyMatch(types::contains)) return true;
        // Some spas carry only a generic category; their name still says what they are.
        String name = r.path("title").asText("").toLowerCase(Locale.ROOT);
        return types.isBlank() && SPA_TYPES.stream().anyMatch(name::contains);
    }

    private static BigDecimal coord(double v) {
        return BigDecimal.valueOf(v).setScale(6, RoundingMode.HALF_UP);
    }

    private static String clip(String s) {
        return s == null ? null : s.length() <= 500 ? s : s.substring(0, 500);
    }

    private static LocalDateTime now() {
        return LocalDateTime.now(ZoneOffset.UTC);
    }
}
