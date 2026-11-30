package com.nirvana.application.service.impl;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * The address words of every bookable spa, kept for a couple of minutes, so a search for
 * "gurgaon sector 46" can find spas whose address mentions Sector 46 in Gurgaon.
 */
@Component
@RequiredArgsConstructor
public class SpaLocationIndex {

    private static final Duration FRESH_FOR = Duration.ofMinutes(2);

    private final JdbcTemplate db;

    /** @param words the address words; @param name the name's words; @param where address words plus the city's other names */
    private record Entry(long id, String city, List<String> words, List<String> name, List<String> where) {}
    private record Snapshot(Instant at, List<Entry> entries, List<String> cities) {}

    private volatile Snapshot snapshot;

    /**
     * What a location search resolves to.
     *
     * @param query   the city and places read from the text
     * @param spaIds  spas whose address has every place, when places were given (null otherwise)
     * @param relaxed true when no spa in the city has those places, so the whole city is offered instead
     */
    public record Resolved(LocationQuery.Parsed query, Set<Long> spaIds, boolean relaxed) {
        /** "Sector 46, Gurgaon", or null when nothing could be read. */
        public String label() {
            List<String> parts = new ArrayList<>();
            if (query.hasPlaces()) parts.add(query.placesLabel());
            if (query.hasCity()) parts.add(query.cityLabel());
            return parts.isEmpty() ? null : String.join(", ", parts);
        }

        /** A line for the guest when the search was widened. */
        public String note() {
            return relaxed ? "No spas listed in " + query.placesLabel() + " yet. Showing all spas in " + query.cityLabel() + "." : null;
        }
    }

    public Resolved resolve(String text) {
        Snapshot s = current();
        LocationQuery.Parsed parsed = LocationQuery.parse(text, s.cities());
        if (!parsed.hasPlaces()) return new Resolved(parsed, null, false);
        Set<Long> ids = new LinkedHashSet<>();
        for (Entry e : s.entries()) {
            if (parsed.hasCity() && !parsed.cityNames().contains(e.city())) continue;
            if (LocationQuery.matches(parsed.places(), e.words())) ids.add(e.id());
        }
        return new Resolved(parsed, ids, ids.isEmpty() && parsed.hasCity());
    }

    /**
     * Spas whose name fits the text typed in the "Spa" box (see {@link SpaNameQuery}), or null when
     * the text has nothing to go on, such as just "spa".
     */
    public Set<Long> matchingName(String text) {
        List<String> query = SpaNameQuery.words(text);
        if (query.isEmpty()) return null;
        Set<Long> ids = new LinkedHashSet<>();
        for (Entry e : current().entries()) {
            if (SpaNameQuery.matches(query, e.name(), e.where())) ids.add(e.id());
        }
        return ids;
    }

    /** Reads the addresses afresh on the next search. */
    public void forget() {
        snapshot = null;
    }

    private Snapshot current() {
        Snapshot s = snapshot;
        if (s == null || s.at().plus(FRESH_FOR).isBefore(Instant.now())) {
            s = load();
            snapshot = s;
        }
        return s;
    }

    private Snapshot load() {
        List<Entry> entries = db.query("""
                SELECT id, name, city, state, address_line1, address_line2, locality, landmark, formatted_address, postal_code
                  FROM spa WHERE is_active = 1 AND is_verified = 1 AND kyc_status = 'APPROVED'""",
                (rs, i) -> {
                    String city = rs.getString("city");
                    StringBuilder text = new StringBuilder();
                    for (String col : List.of("address_line1", "address_line2", "locality", "landmark", "formatted_address", "postal_code", "city", "state")) {
                        String v = rs.getString(col);
                        if (v != null) text.append(v).append(' ');
                    }
                    List<String> words = LocationQuery.words(text.toString());
                    List<String> where = new ArrayList<>(words);
                    if (city != null) {
                        for (String other : com.nirvana.application.repository.spec.SpaAddressSpecifications.cityNames(city)) {
                            where.addAll(LocationQuery.words(other));
                        }
                    }
                    return new Entry(rs.getLong("id"), city == null ? "" : city.strip().toLowerCase(Locale.ROOT),
                            words, LocationQuery.words(rs.getString("name")), where);
                });
        List<String> cities = db.queryForList("""
                SELECT DISTINCT TRIM(city) FROM spa
                 WHERE is_active = 1 AND is_verified = 1 AND kyc_status = 'APPROVED' AND city IS NOT NULL AND TRIM(city) <> ''""",
                String.class);
        return new Snapshot(Instant.now(), entries, cities);
    }
}
