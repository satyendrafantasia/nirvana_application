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
    @Autowired com.nirvana.application.controller.SpaSearchController catalogue;
    @Autowired com.nirvana.application.service.impl.SlotAvailabilityService availability;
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

    private void treatment(long spa, String name, int cents, boolean visible) {
        jdbc.update("""
                INSERT INTO service (created_at,updated_at,spa_id,name,base_price_cents,duration_min,buffer_min,currency,
                gender_allowed,is_active,is_visible_on_marketplace,min_persons,max_persons)
                VALUES (NOW(),NOW(),?,?,?,60,0,'INR','ANY',1,?,1,1)
                """, spa, name, cents, visible);
    }

    @Test void nearbyMatchingPriceAndTotalAreComputedBeforePaging() {
        long onlyFacial = spa("Coral lounge", 0.1, 1, 1, "APPROVED");
        long expensive = spa("Pearl lounge", 1, 1, 1, "APPROVED");
        long affordable = spa("Reef lounge", 2, 1, 1, "APPROVED");
        treatment(onlyFacial, "Deep Tissue Massage", 100, false);
        treatment(expensive, "Facial", 1000, true);
        treatment(expensive, "Deep Tissue Massage", 240000, true);
        treatment(affordable, "Deep Tissue", 180000, true);
        var page = search.searchSpas(null,null,null,null,null,null,null,null,null,null,null,null,null,
                LAT,LON,5.0,"distance",0,1,200000,false,"deep tissue massage");
        assertEquals(1, page.totalElements());
        assertEquals(affordable, page.content().get(0).id());
        var match = page.content().get(0).matchedTreatment();
        assertEquals(180000, match.priceCents());
        assertEquals(60, match.durationMinutes());
        var byPrice = search.searchSpas(null,null,null,null,null,null,null,null,null,null,null,"deep tissue",null,
                LAT,LON,5.0,"price_asc",0,1,null,false);
        assertEquals(2, byPrice.totalElements());
        assertEquals(affordable, byPrice.content().get(0).id());
        assertTrue(search.searchSpas(null,null,null,null,null,null,null,null,null,null,null,null,null,
                LAT,LON,5.0,"distance",0,10,null,false,"Coral lounge").content().stream().anyMatch(m -> m.id()==onlyFacial));
    }

    @Test void nearbyCardsUseTheLowestPublicTreatmentAndKeepGoogleReviewsSeparate() {
        long spa = spa("Reef Wellness", 0.1, 1, 1, "APPROVED");
        treatment(spa, "Private menu", 10000, false);
        treatment(spa, "Foot massage", 150000, true);
        treatment(spa, "Swedish massage", 200000, true);
        jdbc.update("INSERT INTO spa_google_profile(spa_id,rating,review_count,updated_at) VALUES (?,4.6,21,NOW())", spa);
        var card = near(5, 10).get(0);
        assertNull(card.matchedTreatment());
        assertEquals("Foot massage", card.menuTreatment().name());
        assertEquals(150000, card.menuTreatment().priceCents());
        assertEquals(60, card.menuTreatment().durationMinutes());
        assertEquals(new SpaSummaryResponse.ReviewRating(4.6f, 21), card.googleRating());
        assertTrue(card.ratingCount() == null || card.ratingCount() == 0);
    }

    @Test void suggestionsAndAppointmentPreviewRespectThePublishedMenu() {
        long spa = spa("Rimaya Baths", 0.1, 1, 1, "APPROVED");
        long hidden = spa("Rimaya Unpublished", 0.2, 0, 1, "APPROVED");
        treatment(spa, "Rimaya Ritual", 150000, true);
        treatment(spa, "Rimaya Hidden", 50000, false);
        treatment(hidden, "Rimaya Draft", 120000, true);
        var options = catalogue.suggestions("Rimaya");
        assertEquals(List.of("Rimaya Baths"), options.spas());
        assertEquals(List.of("Rimaya Ritual"), options.treatments());
        var service = jdbc.queryForObject("SELECT id FROM service WHERE spa_id=? AND name='Rimaya Ritual'", Long.class, spa);
        assertNull(availability.nextPublicAppointment(spa, service).start(), "An open spa without a bookable slot has no next time");
        var unpublished = jdbc.queryForObject("SELECT id FROM service WHERE spa_id=?", Long.class, hidden);
        assertThrows(jakarta.persistence.EntityNotFoundException.class, () -> availability.nextPublicAppointment(hidden, unpublished));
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
