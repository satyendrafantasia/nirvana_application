package com.nirvana.application;

import com.nirvana.application.controller.PublicOfferController;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@Transactional
class CityOffersTest {
    @Autowired JdbcTemplate db;
    @Autowired PublicOfferController offers;

    private long spa(String city) {
        db.update("""
            INSERT INTO spa(created_at,updated_at,name,city,commission_pct,default_currency,is_active,is_featured,
                is_verified,kyc_status,tax_percent,timezone,booking_mode)
            VALUES(NOW(),NOW(),'Offer test spa',?,0,'INR',1,0,1,'APPROVED',0,'Asia/Kolkata','INSTANT')
            """, city);
        return db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    }

    private long treatment(long spa, String name) {
        db.update("""
            INSERT INTO service(created_at,updated_at,spa_id,name,base_price_cents,duration_min,buffer_min,currency,
                gender_allowed,is_active,is_visible_on_marketplace,min_persons,max_persons)
            VALUES(NOW(),NOW(),?,?,200000,60,0,'INR','ANY',1,1,1,1)
            """, spa, name);
        return db.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    }

    private void coupon(long spa, long treatment, String code) {
        db.update("""
            INSERT INTO coupon(created_at,updated_at,spa_id,code,discount_type,discount_value,
                max_discount_cents,valid_from,valid_to,applies_to_services,is_active,show_on_offers,version)
            VALUES(NOW(),NOW(),?,?,'PERCENTAGE',20,30000,NOW()-INTERVAL 2 DAY,NOW()+INTERVAL 2 DAY,JSON_ARRAY(?),1,1,0)
            """, spa,code,treatment);
    }

    @Test void cityAliasTreatmentRestrictionCapAndPublicationAreAppliedTogether() {
        long local = spa("Gurgaon"), other = spa("New Delhi");
        long massage = treatment(local, "Deep tissue");
        treatment(local, "Facial");
        coupon(local, massage, "CITY-OFFERS-TEST-GGN");
        coupon(other, treatment(other, "Deep tissue"), "CITY-OFFERS-TEST-DEL");
        var gurugram = offers.byCity("Gurugram");
        assertTrue(gurugram.stream().noneMatch(o -> o.coupon().spaId() == other));
        var card = gurugram.stream().filter(o -> o.coupon().spaId() == local).findFirst().orElseThrow();
        assertEquals(1, card.treatments().size());
        assertEquals(massage, card.treatments().get(0).id());
        assertEquals(170000, card.treatments().get(0).offerPriceCents());
        db.update("UPDATE coupon SET min_order_cents=250000 WHERE spa_id=?",local);
        // Native updates aren't visible on an already managed coupon until refreshed.
        em.clear();
        assertNull(offers.byCity("Gurgaon").stream().filter(o -> o.coupon().spaId()==local).findFirst().orElseThrow().treatments().get(0).offerPriceCents());
        db.update("UPDATE coupon SET show_on_offers=0 WHERE spa_id=?",other);
        assertTrue(offers.byCity("Delhi").stream().noneMatch(o -> o.coupon().spaId()==other));
    }

    @Autowired jakarta.persistence.EntityManager em;
}
