package com.nirvana.application;

import com.nirvana.application.model.dto.SpaSummaryResponse;
import com.nirvana.application.service.impl.SpaLocationIndex;
import com.nirvana.application.service.impl.SpaSearchService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** The "Area or city" box finds spas by sector or locality, with the city misspelt or by its other name. */
@SpringBootTest @Transactional
class SpaLocationSearchTest {
    @Autowired SpaSearchService search;
    @Autowired SpaLocationIndex index;
    @Autowired JdbcTemplate jdbc;
    @Autowired EntityManager em;

    private List<Long> ids(String where, String name) {
        return search.searchSpas(where, null, null, null, name, null, null, null, null, null, null, null, null,
                null, null, null, "featured", 0, 50, null).content().stream().map(SpaSummaryResponse::id).toList();
    }

    @Test void findsASpaBySectorAndLocalityInEitherOrder() {
        jdbc.update("""
                UPDATE spa SET is_active=1, is_verified=1, kyc_status='APPROVED', city='Gurugram', state='Haryana',
                       address_line1='SCO 12, Huda Market, Sector-46', address_line2=NULL, locality=NULL, landmark=NULL,
                       formatted_address='SCO 12, Huda Market, Sector-46, Gurugram, Haryana 122003', postal_code='122003'
                 WHERE id=1""");
        jdbc.update("""
                INSERT INTO spa (created_at,updated_at,name,city,address_line1,commission_pct,default_currency,
                                 is_active,is_featured,is_verified,kyc_status,tax_percent,timezone)
                VALUES (NOW(),NOW(),'Regression fixture','Sector','Rohini, Delhi',0,'INR',1,0,1,'APPROVED',0,'Asia/Kolkata')""");
        em.flush();
        em.clear();
        index.forget();
        var correctlySpelled = ids("Gurgaon Sector 46", null);
        assertTrue(correctlySpelled.contains(1L));
        assertEquals(correctlySpelled, ids("gugaon sector 46", null));
        String name = jdbc.queryForObject("SELECT name FROM spa WHERE id=1", String.class);

        for (String typed : List.of("gurgaon", "Gurugram", "gugaon sector 46", "sector 46 spa gurgaon", "Sec-46, Gurgaon",
                "huda market gurgaon", "122003")) {
            assertTrue(ids(typed, name).contains(1L), typed);
        }
        if (!search.readLocation("gurgaon sector 57").relaxed()) {
            assertFalse(ids("gurgaon sector 57", name).contains(1L), "another sector does not match");
        }
        assertTrue(ids("dlf phase 3", name).isEmpty(), "a place with no city and no match finds nothing");

        var read = search.readLocation("gugaon sector 46");
        assertEquals("Sector 46, Gurgaon", read.label());
        assertNull(read.note());
    }

    @Test void findsASpaByNameDespiteTyposAndWithTheCityTyped() {
        jdbc.update("""
                UPDATE spa SET is_active=1, is_verified=1, kyc_status='APPROVED', name='Zephyrine Lotus Spa', city='Gurugram',
                       address_line1='SCO 12, Sector-46', formatted_address='SCO 12, Sector-46, Gurugram, Haryana 122003' WHERE id=1""");
        em.flush();
        em.clear();
        index.forget();
        for (String typed : List.of("zephyrine lotus", "lotus zephyrine", "zephyrin lotus", "zephy", "zephyrine spa gurgaon",
                "zephyrine gugaon sector 46", "Zephyrine Lotus Spa")) {
            assertTrue(ids(null, typed).contains(1L), typed);
        }
        assertFalse(ids(null, "zephyrine noida").contains(1L));
    }

    @Test void widensToTheCityWhenNoSpaThereHasThatArea() {
        jdbc.update("""
                UPDATE spa SET is_active=1, is_verified=1, kyc_status='APPROVED', city='Gurugram',
                       address_line1='Sector 29', formatted_address='Sector 29, Gurugram' WHERE id=1""");
        em.flush();
        em.clear();
        index.forget();
        String name = jdbc.queryForObject("SELECT name FROM spa WHERE id=1", String.class);
        assertTrue(ids("gurgaon sector 999", name).contains(1L));
        var read = search.readLocation("gurgaon sector 999");
        assertEquals("No spas listed in Sector 999 yet. Showing all spas in Gurgaon.", read.note());
    }
}
