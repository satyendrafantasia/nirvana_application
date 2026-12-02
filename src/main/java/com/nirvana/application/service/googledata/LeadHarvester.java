package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.nirvana.application.service.SpaLeadService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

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

    /**
     * Tier 1 cities (and their big neighbours) get a wider search than tier 2. Tier 3 is holiday and
     * wellness towns: small, but with many spas. Cities are searched in this order.
     */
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
            new City("Srinagar", 2, 34.0837, 74.7973, 5), new City("Dhanbad", 2, 23.7957, 86.4304, 4),
            // More tier 2 and big tier 3 cities.
            new City("Gandhinagar", 2, 23.2156, 72.6369, 5), new City("Sonipat", 2, 28.9931, 77.0151, 4),
            new City("Panipat", 2, 29.3909, 76.9635, 4), new City("Karnal", 2, 29.6857, 76.9905, 4),
            new City("Ambala", 2, 30.3782, 76.7767, 4), new City("Rohtak", 2, 28.8955, 76.6066, 4),
            new City("Hisar", 2, 29.1492, 75.7217, 4), new City("Patiala", 2, 30.3398, 76.3869, 5),
            new City("Bathinda", 2, 30.2110, 74.9455, 4), new City("Kota", 2, 25.2138, 75.8648, 5),
            new City("Ajmer", 2, 26.4499, 74.6399, 5), new City("Bikaner", 2, 28.0229, 73.3119, 4),
            new City("Bareilly", 2, 28.3670, 79.4304, 5), new City("Aligarh", 2, 27.8974, 78.0880, 4),
            new City("Moradabad", 2, 28.8386, 78.7733, 4), new City("Gorakhpur", 2, 26.7606, 83.3732, 5),
            new City("Jhansi", 2, 25.4484, 78.5685, 4), new City("Mathura", 2, 27.4924, 77.6737, 4),
            new City("Ujjain", 2, 23.1765, 75.7885, 4), new City("Bhilai", 2, 21.1938, 81.3509, 5),
            new City("Bilaspur", 2, 22.0797, 82.1409, 4), new City("Jamshedpur", 2, 22.8046, 86.2029, 6),
            new City("Cuttack", 2, 20.4625, 85.8830, 4), new City("Durgapur", 2, 23.5204, 87.3119, 4),
            new City("Asansol", 2, 23.6739, 86.9524, 4), new City("Shillong", 2, 25.5788, 91.8933, 4),
            new City("Imphal", 2, 24.8170, 93.9368, 4), new City("Agartala", 2, 23.8315, 91.2868, 4),
            new City("Kolhapur", 2, 16.7050, 74.2433, 5), new City("Solapur", 2, 17.6599, 75.9064, 5),
            new City("Amravati", 2, 20.9374, 77.7796, 4), new City("Jamnagar", 2, 22.4707, 70.0577, 4),
            new City("Bhavnagar", 2, 21.7645, 72.1519, 4), new City("Vapi", 2, 20.3893, 72.9106, 4),
            new City("Warangal", 2, 17.9689, 79.5941, 5), new City("Guntur", 2, 16.3067, 80.4365, 5),
            new City("Nellore", 2, 14.4426, 79.9865, 4), new City("Rajahmundry", 2, 17.0005, 81.8040, 4),
            new City("Kakinada", 2, 16.9891, 82.2475, 4), new City("Tirupati", 2, 13.6288, 79.4192, 5),
            new City("Salem", 2, 11.6643, 78.1460, 5), new City("Tiruppur", 2, 11.1085, 77.3411, 5),
            new City("Erode", 2, 11.3410, 77.7172, 4), new City("Vellore", 2, 12.9165, 79.1325, 4),
            new City("Thanjavur", 2, 10.7870, 79.1378, 4), new City("Tirunelveli", 2, 8.7139, 77.7567, 4),
            new City("Puducherry", 2, 11.9416, 79.8083, 5), new City("Thrissur", 2, 10.5276, 76.2144, 5),
            new City("Kollam", 2, 8.8932, 76.6141, 4), new City("Kannur", 2, 11.8745, 75.3704, 4),
            new City("Belagavi", 2, 15.8497, 74.4977, 5), new City("Davanagere", 2, 14.4644, 75.9218, 4),
            new City("Kalaburagi", 2, 17.3297, 76.8343, 4), new City("Ballari", 2, 15.1394, 76.9214, 4),
            new City("Udupi", 2, 13.3409, 74.7421, 4),
            // Holiday and wellness towns: few people, many spas and resorts.
            new City("North Goa", 3, 15.5900, 73.7500, 6), new City("South Goa", 3, 15.2500, 73.9500, 8),
            new City("Rishikesh", 3, 30.0869, 78.2676, 4), new City("Haridwar", 3, 29.9457, 78.1642, 4),
            new City("Mussoorie", 3, 30.4598, 78.0644, 3), new City("Nainital", 3, 29.3919, 79.4542, 3),
            new City("Shimla", 3, 31.1048, 77.1734, 4), new City("Manali", 3, 32.2432, 77.1892, 4),
            new City("Dharamshala", 3, 32.2190, 76.3234, 4), new City("Kasauli", 3, 30.8986, 76.9658, 3),
            new City("Gangtok", 3, 27.3389, 88.6065, 3), new City("Darjeeling", 3, 27.0410, 88.2663, 3),
            new City("Puri", 3, 19.8135, 85.8312, 3), new City("Port Blair", 3, 11.6234, 92.7265, 3),
            new City("Pushkar", 3, 26.4897, 74.5511, 2), new City("Mount Abu", 3, 24.5926, 72.7156, 3),
            new City("Jaisalmer", 3, 26.9157, 70.9083, 3), new City("Vrindavan", 3, 27.5650, 77.6593, 2),
            new City("Ayodhya", 3, 26.7922, 82.1998, 3), new City("Lonavala", 3, 18.7546, 73.4062, 4),
            new City("Mahabaleshwar", 3, 17.9237, 73.6586, 3), new City("Alibaug", 3, 18.6414, 72.8722, 3),
            new City("Daman", 3, 20.3974, 72.8328, 3), new City("Kovalam", 3, 8.4004, 76.9787, 3),
            new City("Varkala", 3, 8.7379, 76.7163, 3), new City("Alappuzha", 3, 9.4981, 76.3388, 4),
            new City("Kumarakom", 3, 9.6175, 76.4301, 3), new City("Munnar", 3, 10.0889, 77.0595, 3),
            new City("Ooty", 3, 11.4102, 76.6950, 3), new City("Kodaikanal", 3, 10.2381, 77.4892, 3),
            new City("Madikeri", 3, 12.4244, 75.7382, 3), new City("Mahabalipuram", 3, 12.6208, 80.1945, 3));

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

    /** The area sizes an admin can pick: 4 km for most of a city, 2 km for crowded centres. */
    public static final List<Double> AREA_SIZES = List.of(2.0, 3.0, 4.0);
    /** A place an admin types in is searched this far out unless they say otherwise. */
    static final double DEFAULT_PLACE_RADIUS_KM = 5;
    static final double MAX_RADIUS_KM = 30;

    /** Other names people use for cities on the list. */
    private static final Map<String, String> ALIASES = Map.ofEntries(
            Map.entry("gurgaon", "Gurugram"), Map.entry("bangalore", "Bengaluru"), Map.entry("bombay", "Mumbai"),
            Map.entry("new delhi", "Delhi"), Map.entry("calcutta", "Kolkata"), Map.entry("madras", "Chennai"),
            Map.entry("vizag", "Visakhapatnam"), Map.entry("trivandrum", "Thiruvananthapuram"), Map.entry("cochin", "Kochi"),
            Map.entry("ernakulam", "Kochi"), Map.entry("mysore", "Mysuru"), Map.entry("mangalore", "Mangaluru"),
            Map.entry("pondicherry", "Puducherry"), Map.entry("pondy", "Puducherry"), Map.entry("allahabad", "Prayagraj"),
            Map.entry("calicut", "Kozhikode"), Map.entry("trichy", "Tiruchirappalli"), Map.entry("hubli", "Hubballi"),
            Map.entry("belgaum", "Belagavi"), Map.entry("gulbarga", "Kalaburagi"), Map.entry("bellary", "Ballari"),
            Map.entry("alleppey", "Alappuzha"), Map.entry("coorg", "Madikeri"), Map.entry("baroda", "Vadodara"),
            Map.entry("mamallapuram", "Mahabalipuram"), Map.entry("mcleodganj", "Dharamshala"),
            Map.entry("mcleod ganj", "Dharamshala"), Map.entry("panaji", "Goa"), Map.entry("panjim", "Goa"),
            Map.entry("trichur", "Thrissur"), Map.entry("quilon", "Kollam"));

    /** The grid of points for a city, nearest the centre first. */
    static List<double[]> grid(City c) {
        return grid(c, STEP_KM);
    }

    /** The city divided into square areas {@code stepKm} across: one search point at each area's centre. */
    static List<double[]> grid(City c, double stepKm) {
        List<double[]> out = new ArrayList<>();
        int n = (int) Math.ceil(c.radiusKm() / stepKm);
        double latStep = stepKm / 111.0, lngStep = stepKm / (111.0 * Math.cos(Math.toRadians(c.lat())));
        for (int i = -n; i <= n; i++) {
            for (int j = -n; j <= n; j++) {
                double dist = Math.hypot(i * stepKm, j * stepKm);
                if (dist <= c.radiusKm() + stepKm / 2) out.add(new double[]{c.lat() + i * latStep, c.lng() + j * lngStep, dist});
            }
        }
        out.sort((a, b) -> Double.compare(a[2], b[2]));
        return out;
    }

    /** Smaller areas are searched with the map zoomed in further, so each search stays inside its area. */
    static int zoomFor(double stepKm) {
        return stepKm <= 2.5 ? 15 : ZOOM;
    }

    private static final String INSERT_PAGE = """
            INSERT INTO lead_harvest_page (city, keyword, latitude, longitude, page_start, priority, zoom, status, attempts, created_at)
            VALUES (?,?,?,?,?,?,?, 'PENDING', 0, ?)""";

    private static final String INSERT_IF_MISSING = INSERT_PAGE.replace("INSERT INTO", "INSERT IGNORE INTO");

    /** Lists every city's first pages for the all-cities run; pages already listed are left as they are. */
    public int plan() {
        List<Object[]> rows = new ArrayList<>();
        LocalDateTime at = now();
        for (City c : CITIES) {
            for (double[] p : grid(c)) {
                for (String k : KEYWORDS) rows.add(new Object[]{c.name(), k, coord(p[0]), coord(p[1]), 0, 0, null, at});
            }
        }
        return insertPages(rows);
    }

    /** Inserts pages in one batch; returns how many were new (the driver doesn't count batched rows). */
    private int insertPages(List<Object[]> rows) {
        String count = "SELECT COUNT(*) FROM lead_harvest_page";
        Integer before = jdbc.queryForObject(count, Integer.class);
        jdbc.batchUpdate(INSERT_IF_MISSING, rows);
        Integer after = jdbc.queryForObject(count, Integer.class);
        return (after == null ? 0 : after) - (before == null ? 0 : before);
    }

    private int addPage(String city, String keyword, double lat, double lng, int start, int priority, Integer zoom) {
        return jdbc.update(INSERT_IF_MISSING, city, keyword, coord(lat), coord(lng), start, priority, zoom, now());
    }

    /** A city or place an admin chose to import, and how it was divided. */
    public record Imported(String name, boolean listed, double lat, double lng, double radiusKm, double areaKm, int areas,
                           int pagesAdded, int pagesQueued, int priority) {}

    /** The city on the list with this name (or another name for it), if there is one. */
    public static Optional<City> listed(String name) {
        String key = clean(name).toLowerCase(Locale.ROOT);
        String canonical = ALIASES.getOrDefault(key, key);
        return CITIES.stream().filter(c -> c.name().equalsIgnoreCase(canonical)).findFirst();
    }

    /** Other names a listed city goes by ("gurgaon" for Gurugram), lower case. */
    public static List<String> aliasesOf(String canonical) {
        return ALIASES.entrySet().stream().filter(e -> e.getValue().equalsIgnoreCase(canonical)).map(Map.Entry::getKey).sorted().toList();
    }

    /** Only queued work is charged. Later pagination and optional spa details are additional. */
    public record Preview(String name, double radiusKm, double areaKm, int areas, int pagesQueued, boolean needsLookup) {}

    private record Search(BigDecimal latitude, BigDecimal longitude, String keyword) {}
    private record Plan(City city, boolean listed, boolean needsLookup, double area, int areas,
                        List<Search> missing, List<Long> waiting, List<Long> oldContinuations) {
        int queued() { return missing.size() + waiting.size(); }
    }

    public Preview preview(String name, Double radiusKm, Double areaKm, boolean again) {
        Plan plan = prepare(name, radiusKm, areaKm, again, false);
        return new Preview(plan.city().name(), plan.city().radiusKm(), plan.area(), plan.areas(), plan.queued(), plan.needsLookup());
    }

    private Plan prepare(String name, Double radiusKm, Double areaKm, boolean again, boolean apply) {
        String typed = clean(name);
        if (typed.isEmpty() || typed.length() > 100) throw new IllegalArgumentException("Enter a city or area, up to 100 letters.");
        double area = areaKm == null ? STEP_KM : areaKm;
        if (!AREA_SIZES.contains(area)) throw new IllegalArgumentException("Area size must be 2, 3 or 4 km.");
        if (radiusKm != null && (!Double.isFinite(radiusKm) || radiusKm < 1 || radiusKm > MAX_RADIUS_KM))
            throw new IllegalArgumentException("Search between 1 and 30 km out.");

        Optional<City> preset = listed(typed);
        City city = preset.or(() -> known(typed)).orElse(null);
        boolean needsLookup = city == null;
        // A new place has no saved grid. Its preview needs only the radius to count search points.
        if (needsLookup) city = apply ? locate(typed) : new City(typed, 0, 0, 0, DEFAULT_PLACE_RADIUS_KM);
        if (radiusKm != null) city = new City(city.name(), city.tier(), city.lat(), city.lng(), radiusKm);

        var points = grid(city, area);
        var footprint = new LinkedHashSet<Search>();
        for (double[] point : points) {
            for (String keyword : KEYWORDS) footprint.add(new Search(coord(point[0]), coord(point[1]), keyword));
        }
        var missing = new LinkedHashSet<>(footprint);
        List<Long> waiting = new ArrayList<>(), oldContinuations = new ArrayList<>();
        if (apply || !needsLookup) {
            String sql = """
                    SELECT id, latitude, longitude, keyword, page_start, status, attempts
                      FROM lead_harvest_page WHERE city=? AND effective_zoom=?
                    """ + (apply ? " FOR UPDATE" : "");
            jdbc.query(sql, (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                Search key = new Search(rs.getBigDecimal(2), rs.getBigDecimal(3), rs.getString(4));
                if (!footprint.contains(key)) return;
                boolean first = rs.getInt(5) == 0;
                if (first) missing.remove(key);
                if (again && !first) oldContinuations.add(rs.getLong(1));
                else if (again || ("PENDING".equals(rs.getString(6)) && rs.getInt(7) < MAX_ATTEMPTS)) waiting.add(rs.getLong(1));
            }, city.name(), zoomFor(area));
        }
        return new Plan(city, preset.isPresent(), needsLookup, area, points.size(), List.copyOf(missing), waiting, oldContinuations);
    }

    @Transactional
    public Imported importCity(String name, Double radiusKm, Double areaKm, boolean details, boolean again, Integer expectedPages) {
        // Serialize import priorities and the job update made by the caller in this transaction.
        jdbc.queryForObject("SELECT id FROM google_data_job WHERE id=1 FOR UPDATE", Long.class);
        Plan plan = prepare(name, radiusKm, areaKm, again, true);
        if (expectedPages != null && expectedPages != plan.queued())
            throw new IllegalStateException("The queue has changed. Preview this import again.");
        City city = plan.city();
        Integer last = jdbc.queryForObject("SELECT MAX(priority) FROM lead_harvest_city", Integer.class);
        int priority = (last == null ? 0 : last) + 1;
        LocalDateTime at = now();
        jdbc.update("""
                INSERT INTO lead_harvest_city (name, latitude, longitude, radius_km, area_km, priority, details, requested_at)
                VALUES (?,?,?,?,?,?,?,?)
                ON DUPLICATE KEY UPDATE latitude=VALUES(latitude), longitude=VALUES(longitude), radius_km=VALUES(radius_km),
                       area_km=VALUES(area_km), priority=VALUES(priority), details=VALUES(details), requested_at=VALUES(requested_at)""",
                city.name(), coord(city.lat()), coord(city.lng()), city.radiusKm(), plan.area(), priority, details, at);
        jdbc.batchUpdate("DELETE FROM lead_harvest_page WHERE id=?", plan.oldContinuations().stream().map(id -> new Object[]{id}).toList());
        String update = again ? "SET priority=?, status='PENDING', attempts=0, last_error=NULL" : "SET priority=?";
        jdbc.batchUpdate("UPDATE lead_harvest_page " + update + " WHERE id=?",
                plan.waiting().stream().map(id -> new Object[]{priority, id}).toList());
        // A concurrent duplicate or a bad row must roll the transaction back, not change the approved count.
        jdbc.batchUpdate(INSERT_PAGE, plan.missing().stream().map(k -> new Object[]{
                city.name(), k.keyword(), k.latitude(), k.longitude(), 0, priority, zoomFor(plan.area()), at}).toList());
        return new Imported(city.name(), plan.listed(), city.lat(), city.lng(), city.radiusKm(), plan.area(), plan.areas(),
                plan.missing().size(), plan.queued(), priority);
    }

    /** A place imported before, so it isn't looked up (and paid for) again. */
    private Optional<City> known(String name) {
        return jdbc.query("SELECT name, latitude, longitude, radius_km FROM lead_harvest_city WHERE name=?",
                (rs, i) -> new City(rs.getString(1), 0, rs.getDouble(2), rs.getDouble(3), rs.getDouble(4)), name).stream().findFirst();
    }

    /** Finds a place on Google Maps by searching for spas there: the middle of the results is its centre. */
    City locate(String name) {
        JsonNode rows = scrapeDo.search("spa " + name).path("local_results");
        List<Double> lats = new ArrayList<>(), lngs = new ArrayList<>();
        for (JsonNode r : rows) {
            JsonNode at = r.path("gps_coordinates");
            double lat = at.path("latitude").asDouble(Double.NaN), lng = at.path("longitude").asDouble(Double.NaN);
            // India only.
            if (lat >= 6 && lat <= 37.5 && lng >= 68 && lng <= 97.5) { lats.add(lat); lngs.add(lng); }
        }
        if (lats.isEmpty()) {
            throw new IllegalArgumentException("Couldn't find \"" + name + "\" on Google Maps. Try adding the city, like \"Sector 29, Gurugram\".");
        }
        lats.sort(null);
        lngs.sort(null);
        return new City(name, 0, lats.get(lats.size() / 2), lngs.get(lngs.size() / 2), DEFAULT_PLACE_RADIUS_KM);
    }

    /** One row of the admin's city list: where it is and how far its import has got. */
    public record CityProgress(String name, int tier, double lat, double lng, double radiusKm, double areaKm, boolean custom,
                               long pagesPlanned, long pagesDone, long pagesFailed, long pagesPending, long leadsCreated,
                               long spasOnboarded, long spasListed, int priority, boolean details) {}

    /** Every city on the list and every place imported, with progress and how many spas Nirvana already lists there. */
    public List<CityProgress> cities() {
        Map<String, long[]> pages = new HashMap<>();
        jdbc.query("""
                SELECT city, COUNT(*), SUM(status='DONE'), SUM(status='FAILED'), SUM(status='PENDING'),
                       COALESCE(SUM(leads_created),0), COALESCE(SUM(spas_onboarded),0) FROM lead_harvest_page GROUP BY city""",
                (org.springframework.jdbc.core.RowCallbackHandler) rs -> pages.put(rs.getString(1),
                        new long[]{rs.getLong(2), rs.getLong(3), rs.getLong(4), rs.getLong(5), rs.getLong(6), rs.getLong(7)}));
        Map<String, Object[]> imported = new HashMap<>();
        jdbc.query("SELECT name, latitude, longitude, radius_km, area_km, priority, details FROM lead_harvest_city",
                (org.springframework.jdbc.core.RowCallbackHandler) rs -> imported.put(rs.getString(1), new Object[]{
                        rs.getDouble(2), rs.getDouble(3), rs.getDouble(4), rs.getDouble(5), rs.getInt(6), rs.getBoolean(7)}));
        List<double[]> spas = jdbc.query("SELECT latitude, longitude FROM spa WHERE is_active=1 AND latitude IS NOT NULL AND longitude IS NOT NULL",
                (rs, i) -> new double[]{rs.getDouble(1), rs.getDouble(2)});

        Map<String, City> all = new LinkedHashMap<>();
        for (City c : CITIES) all.put(c.name(), c);
        imported.forEach((name, r) -> all.putIfAbsent(name, new City(name, 0, (double) r[0], (double) r[1], (double) r[2])));
        List<CityProgress> out = new ArrayList<>();
        for (City c : all.values()) {
            Object[] r = imported.get(c.name());
            City at = r == null ? c : new City(c.name(), c.tier(), (double) r[0], (double) r[1], (double) r[2]);
            long[] p = pages.getOrDefault(c.name(), new long[6]);
            long near = spas.stream().filter(s -> within(at, s[0], s[1])).count();
            out.add(new CityProgress(c.name(), c.tier(), at.lat(), at.lng(), at.radiusKm(), r == null ? STEP_KM : (double) r[3],
                    c.tier() == 0, p[0], p[1], p[2], p[3], p[4], p[5], near, r == null ? 0 : (int) r[4], r != null && (boolean) r[5]));
        }
        return out;
    }

    /** Imported cities whose spas still need their Google details and reviews. */
    public List<City> detailAreas() {
        return jdbc.query("SELECT name, latitude, longitude, radius_km FROM lead_harvest_city WHERE details=1",
                (rs, i) -> new City(rs.getString(1), 0, rs.getDouble(2), rs.getDouble(3), rs.getDouble(4)));
    }

    /** The imported cities' spas are all collected. */
    public void detailsDone() {
        jdbc.update("UPDATE lead_harvest_city SET details=0 WHERE details=1");
    }

    static boolean within(City c, double lat, double lng) {
        double dy = (lat - c.lat()) * 111.0, dx = (lng - c.lng()) * 111.0 * Math.cos(Math.toRadians(c.lat()));
        return Math.hypot(dx, dy) <= c.radiusKm() + STEP_KM / 2;
    }

    private static String clean(String s) {
        return s == null ? "" : s.trim().replaceAll("\\s+", " ");
    }

    public record Page(long id, String city, String keyword, double lat, double lng, int start, int priority, Integer zoom) {}

    /** Pages still to fetch, the all-cities run's too. */
    public List<Page> pending(int limit) {
        return pending(limit, false);
    }

    /**
     * Pages still to fetch: cities admins asked for first, in the order asked (all of one city before
     * the next), then the all-cities run, first pages and centres first. {@code selectedOnly} leaves
     * the all-cities run out.
     */
    public List<Page> pending(int limit, boolean selectedOnly) {
        return jdbc.query("""
                SELECT id, city, keyword, latitude, longitude, page_start, priority, zoom FROM lead_harvest_page
                 WHERE status='PENDING' AND attempts < ? AND (? = 0 OR priority > 0)
                 ORDER BY priority = 0, priority, page_start, id LIMIT ?""",
                (rs, i) -> new Page(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getDouble(4), rs.getDouble(5), rs.getInt(6),
                        rs.getInt(7), rs.getObject(8, Integer.class)),
                MAX_ATTEMPTS, selectedOnly ? 1 : 0, limit);
    }

    /**
     * Fetches one page and imports its spas as leads; with {@code onboard}, each spa new to Nirvana
     * is listed straight away (bookable, with the starter menu). Running out of credits is passed on.
     */
    public void fetch(Page page, boolean onboard) {
        try {
            JsonNode body = scrapeDo.search(page.keyword(), page.lat(), page.lng(), page.zoom() == null ? ZOOM : page.zoom(), page.start());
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
                addPage(page.city(), page.keyword(), page.lat(), page.lng(), page.start() + 20, page.priority(), page.zoom());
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
