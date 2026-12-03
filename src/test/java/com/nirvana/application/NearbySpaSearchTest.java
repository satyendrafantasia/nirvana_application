package com.nirvana.application;

import com.nirvana.application.model.dto.SpaSummaryResponse;
import com.nirvana.application.service.impl.SpaSearchService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** "Spas near you" lists the nearest spas a guest can book, from Nirvana's own catalogue. */
@SpringBootTest @Transactional
class NearbySpaSearchTest {
    @Autowired SpaSearchService search;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;

    // Open sea off the Lakshadweep coast, so no other test fixture is nearby.
    static final double LAT = 9.1, LON = 71.3;

    private long spa(String name, double kmNorth, int active, int verified, String kyc) {
        jdbc.update("""
                INSERT INTO spa (created_at,updated_at,name,city,address_line1,commission_pct,default_currency,is_active,is_featured,
                                 is_verified,kyc_status,tax_percent,timezone,latitude,longitude)
                VALUES (NOW(),NOW(),?,'Nearby Test','1 Test Lane',0,'INR',?,0,?,?,0,'Asia/Kolkata',?,?)""",
                name, active, verified, kyc, LAT + kmNorth / 111.0, LON);
        return jdbc.queryForObject("SELECT MAX(id) FROM spa", Long.class);
    }

    private List<SpaSummaryResponse> near(double radiusKm, int size) {
        return search.searchSpas(null, null, null, null, null, null, null, null, null, null, null, null, null,
                LAT, LON, radiusKm, "distance", 0, size, null).content();
    }

    @Test void theNearestBookableSpasFillThePageAheadOfHiddenOnes() {
        spa("Closed spa", 0.2, 0, 1, "APPROVED");
        spa("Unverified spa", 0.4, 1, 0, "APPROVED");
        spa("KYC pending spa", 0.6, 1, 1, "PENDING");
        long first = spa("First bookable", 1.5, 1, 1, "APPROVED");
        long second = spa("Second bookable", 3.0, 1, 1, "APPROVED");
        spa("Too far", 9.0, 1, 1, "APPROVED");
        em.flush();
        em.clear();

        var page = near(5, 2);
        assertEquals(List.of(first, second), page.stream().map(SpaSummaryResponse::id).toList(),
                "hidden spas closer by do not use up the page");
        assertEquals(1.5, page.get(0).distanceKm(), 0.05);
        assertEquals(2, search.searchSpas(null, null, null, null, null, null, null, null, null, null, null, null, null,
                LAT, LON, 5.0, "distance", 0, 10, null).totalElements(), "the total counts only bookable spas");
        assertEquals(3, near(10, 10).size(), "a wider circle reaches the farther spa");
        assertTrue(near(1, 10).isEmpty());
    }
}
