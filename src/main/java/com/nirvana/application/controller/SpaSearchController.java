package com.nirvana.application.controller;


import com.nirvana.application.model.dto.PagedResponse;
import com.nirvana.application.model.dto.SpaSummaryResponse;
import com.nirvana.application.service.impl.SpaSearchService;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

/**
 * REST controller for SPA search.
 *
 * Supports:
 *  - city / country / locality filters
 *  - free-text search
 *  - min rating
 *  - service-based search
 *  - manual lat/lon box
 *  - geo distance search (centerLat/centerLon/radiusKm + sort=distance)
 *  - pagination + sorting
 */
@RestController
@RequestMapping("/api/spas")
@RequiredArgsConstructor
@Validated
public class SpaSearchController {

    private final SpaSearchService spaSearchService;
    private final org.springframework.jdbc.core.JdbcTemplate db;

    public record SearchOption(String name, long spas) {}
    public record SearchOptions(java.util.List<SearchOption> cities, java.util.List<SearchOption> treatments) {}

    /**
     * Suggestions for the search box: cities that have live spas, and the treatments most spas offer.
     * Counts only what a guest could actually book. Cached by the browser for an hour.
     */
    @GetMapping("/search-options")
    public org.springframework.http.ResponseEntity<SearchOptions> searchOptions() {
        var cities = db.query("""
                SELECT TRIM(s.city) AS name, COUNT(*) AS n FROM spa s
                 WHERE s.is_active = 1 AND s.is_verified = 1 AND s.kyc_status = 'APPROVED'
                   AND s.city IS NOT NULL AND TRIM(s.city) <> ''
                 GROUP BY TRIM(s.city) ORDER BY n DESC, name LIMIT 60""",
                (rs, i) -> new SearchOption(rs.getString(1), rs.getLong(2)));
        var treatments = db.query("""
                SELECT TRIM(v.name) AS name, COUNT(DISTINCT v.spa_id) AS n FROM service v JOIN spa s ON s.id = v.spa_id
                 WHERE v.is_active = 1 AND v.is_visible_on_marketplace = 1
                   AND s.is_active = 1 AND s.is_verified = 1 AND s.kyc_status = 'APPROVED'
                 GROUP BY TRIM(v.name) HAVING n >= 2 ORDER BY n DESC, name LIMIT 40""",
                (rs, i) -> new SearchOption(rs.getString(1), rs.getLong(2)));
        return org.springframework.http.ResponseEntity.ok()
                .cacheControl(org.springframework.http.CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePublic())
                .body(new SearchOptions(cities, treatments));
    }

    public record Suggestions(java.util.List<String> treatments, java.util.List<String> spas) {}

    @GetMapping(value = "/search-options", params = "term")
    public Suggestions suggestions(@RequestParam @jakarta.validation.constraints.Size(min=2, max=100) String term) {
        String needle = term.strip().toLowerCase(java.util.Locale.ROOT);
        if (needle.length() < 2) return new Suggestions(java.util.List.of(), java.util.List.of());
        var treatments = db.queryForList("""
                SELECT TRIM(v.name) FROM service v JOIN spa s ON s.id=v.spa_id
                 WHERE s.is_active AND s.is_verified AND s.kyc_status='APPROVED'
                   AND v.is_active AND v.is_visible_on_marketplace AND (LOCATE(?, LOWER(v.name))>0 OR LOWER(v.name)=?)
                 GROUP BY TRIM(v.name) ORDER BY COUNT(DISTINCT s.id) DESC, TRIM(v.name) LIMIT 6
                """, String.class, needle, SpaSearchService.shortTreatmentName(needle));
        var spas = db.queryForList("""
                SELECT DISTINCT TRIM(name) FROM spa WHERE is_active AND is_verified AND kyc_status='APPROVED'
                   AND LOCATE(?, LOWER(name))>0 ORDER BY TRIM(name) LIMIT 6
                """, String.class, needle);
        return new Suggestions(treatments, spas);
    }

    @GetMapping("/featured")
    public PagedResponse<SpaSummaryResponse> featured(
            @RequestParam(defaultValue = "") @jakarta.validation.constraints.NotBlank @jakarta.validation.constraints.Size(max = 100) String city,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "6") @Min(1) @Max(50) int size) {
        return spaSearchService.featured(city, page, size);
    }

    /**
     * Main search endpoint.
     *
     * Examples:
     *  GET /api/spas?city=Gurgaon&q=thai&minRating=4&sort=rating_desc&page=0&size=10
     *  GET /api/spas?centerLat=28.45&centerLon=77.03&radiusKm=5&sort=distance&page=0&size=10
     */
    @GetMapping("/search")
    public SpaSearchPage searchSpas(
            // Address / region filters
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String countryCode,
            @RequestParam(required = false, name = "locality") String localityLike,

            @RequestParam(required = false) String spaName,
            @RequestParam(required = false) @jakarta.validation.constraints.Size(max=100) String term,

            // Free text over name/address/tags
            @RequestParam(required = false, name = "q") String freeText,

            // Manual bounding box (usually not needed if you use centerLat/centerLon/radiusKm)
            @RequestParam(required = false) Double minLat,
            @RequestParam(required = false) Double maxLat,
            @RequestParam(required = false) Double minLon,
            @RequestParam(required = false) Double maxLon,

            // Rating filter
            @RequestParam(required = false) Float minRating,
            // Cheapest treatment at most this many rupees
            @RequestParam(required = false) @Positive @Max(21474836) Integer maxPrice,
            // Only spas whose hours include now
            @RequestParam(required = false) Boolean openNow,

            // Service-based filters
            @RequestParam(required = false) Long serviceId,
            @RequestParam(required = false) String serviceName,
            @RequestParam(required = false) String serviceCategory,

            // Geo distance search (if all three are present & sort=distance)
            @RequestParam(required = false) @jakarta.validation.constraints.DecimalMin("-90") @jakarta.validation.constraints.DecimalMax("90") Double centerLat,
            @RequestParam(required = false) @jakarta.validation.constraints.DecimalMin("-180") @jakarta.validation.constraints.DecimalMax("180") Double centerLon,
            @RequestParam(required = false) @Positive Double radiusKm,

            // Sorting & pagination
            @RequestParam(required = false, defaultValue = "featured")
            String sort, // featured|rating_asc|rating_desc|name_asc|distance

            @RequestParam(defaultValue = "0") @Min(0)
            Integer page,

            @RequestParam(defaultValue = "10") @Min(1) @Max(50)
            Integer size
    ) {
        PagedResponse<SpaSummaryResponse> found = spaSearchService.searchSpas(
                city,
                countryCode,
                localityLike,
                freeText,
                spaName,
                minLat,
                maxLat,
                minLon,
                maxLon,
                minRating,
                serviceId,
                serviceName,
                serviceCategory,
                centerLat,
                centerLon,
                radiusKm,
                sort,
                page,
                size,
                maxPrice == null ? null : maxPrice * 100,
                openNow, term);
        var where = spaSearchService.readLocation(city);
        return new SpaSearchPage(found.content(), found.page(), found.size(), found.totalElements(), found.totalPages(),
                where == null ? null : where.label(), where == null ? null : where.note(), where == null ? null : where.query().cityLabel());
    }

    /**
     * A page of results, with where the search looked ("Sector 46, Gurgaon") and a note when
     * nothing matched the area so the whole city is shown.
     */
    public record SpaSearchPage(java.util.List<SpaSummaryResponse> content, int page, int size, long totalElements, int totalPages,
                                String location, String note, String city) {}
}

