package com.nirvana.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.service.LeadOnboardingService;
import com.nirvana.application.service.SpaLeadService;
import com.nirvana.application.service.impl.SlotAvailabilityService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest @AutoConfigureMockMvc @Transactional
class LeadOnboardingTest {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired SpaLeadService leads;
    @Autowired LeadOnboardingService onboarding;
    @Autowired SlotAvailabilityService availability;
    @Autowired com.nirvana.application.service.impl.SpaSearchService search;
    @Autowired com.nirvana.application.service.impl.SpaReadService reads;

    private static final String SEARCH = """
            {"local_results":[
             {"title":"Onboard Test Spa","place_id":"ChIJonboardTestSpa0001","data_cid":"990000000000000001",
              "address":"Shop 4, Huda Market, Sector 31, Gurugram, Haryana 122001, India","phone":"+91 90000 00001",
              "gps_coordinates":{"latitude":28.45,"longitude":77.05},
              "operating_hours":{"monday":"10 AM–10 PM","tuesday":"10 AM–10 PM","wednesday":"Closed","thursday":"9:30 AM–9:30 PM",
                                 "friday":"Open 24 hours","saturday":"10 AM–10 PM","sunday":"10 AM–10 PM"}},
             {"title":"Onboard No Hours Spa","data_cid":"990000000000000002","address":"Sector 14, Gurugram, Haryana 122007, India",
              "website":"https://www.google.com/search?q=LONG_QUERY"},
             {"title":"Onboard Declined Spa","data_cid":"990000000000000003","address":"Sector 15, Gurugram, Haryana 122001, India"}
            ]}""";

    private static UsernamePasswordAuthenticationToken as(String role) {
        return new UsernamePasswordAuthenticationToken("t", null, List.of(new SimpleGrantedAuthority(role)));
    }

    private Long admin() {
        return jdbc.queryForObject("SELECT MIN(id) FROM app_user", Long.class);
    }

    private long lead(String cid) {
        return jdbc.queryForObject("SELECT id FROM spa_lead WHERE google_cid=?", Long.class, cid);
    }

    @Test void onlyAdminsOnboardAndOnlyWithPermissionConfirmed() throws Exception {
        String body = "{\"leadIds\":[1],\"permissionConfirmed\":true}";
        for (String role : List.of("ROLE_USER", "ROLE_SPA_OWNER"))
            mvc.perform(post("/api/admin/spa-leads/onboard").with(authentication(as(role))).contentType("application/json").content(body))
                    .andExpect(status().isForbidden());
        mvc.perform(post("/api/admin/spa-leads/onboard").with(authentication(as("ROLE_ADMIN"))).contentType("application/json")
                        .content("{\"leadIds\":[1],\"permissionConfirmed\":false}"))
                .andExpect(status().isBadRequest());
    }

    @Test void onboardedLeadIsLiveWithStandardInventory() throws Exception {
        leads.importLeads(json.readTree(SEARCH.replace("LONG_QUERY", "x".repeat(300))), "test", null);
        long withHours = lead("990000000000000001"), noHours = lead("990000000000000002"), declined = lead("990000000000000003");
        leads.update(declined, "NOT_INTERESTED", null);

        var result = onboarding.onboard(List.of(withHours, noHours, declined), 21, admin());
        assertEquals(2, result.onboarded());
        assertEquals(1, result.skipped(), result.problems().toString());

        long spaId = jdbc.queryForObject("SELECT spa_id FROM spa_lead WHERE id=?", Long.class, withHours);
        Map<String, Object> spa = jdbc.queryForMap("SELECT * FROM spa WHERE id=?", spaId);
        assertEquals("Onboard Test Spa", spa.get("name"));
        assertEquals("ChIJonboardTestSpa0001", spa.get("google_place_id"));
        assertEquals("APPROVED", spa.get("kyc_status"));
        assertEquals(7, ((Number) spa.get("max_advance_booking_days")).intValue());
        assertEquals(Boolean.TRUE, spa.get("is_active"));
        assertEquals(Boolean.TRUE, spa.get("is_verified"));
        assertEquals("INSTANT", spa.get("booking_mode"), "guests can book a lead spa, not only enquire");
        assertEquals("Haryana", spa.get("state"));
        assertEquals("122001", spa.get("postal_code"));
        assertEquals(5, jdbc.queryForObject("SELECT COUNT(*) FROM service WHERE spa_id=? AND is_active=1", Integer.class, spaId));
        assertEquals(200000, jdbc.queryForObject("SELECT price_cents FROM service WHERE spa_id=? AND name='Swedish Massage'", Integer.class, spaId));
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM service WHERE spa_id=? AND duration_min=45 AND price_cents=150000", Integer.class, spaId));
        assertEquals(5, jdbc.queryForObject("SELECT COUNT(*) FROM standard_room_service m JOIN spa_room r ON r.id=m.room_id WHERE r.spa_id=?", Integer.class, spaId));
        assertEquals(5, jdbc.queryForObject("SELECT COUNT(*) FROM therapist WHERE spa_id=? AND is_active=1", Integer.class, spaId));
        assertEquals("ONBOARDED", jdbc.queryForObject("SELECT status FROM spa_lead WHERE id=?", String.class, withHours));
        // Usable with every active Nirvana package.
        assertEquals(jdbc.queryForObject("SELECT COUNT(*) FROM packages WHERE is_active=1", Integer.class),
                jdbc.queryForObject("SELECT COUNT(*) FROM service_package_spa x JOIN packages p ON p.id=x.package_id WHERE p.is_active=1 AND x.spa_id=?", Integer.class, spaId));
        assertNotNull(jdbc.queryForObject("SELECT permission_confirmed_at FROM spa_lead WHERE id=?", Object.class, withHours));
        assertEquals("NOT_INTERESTED", jdbc.queryForObject("SELECT status FROM spa_lead WHERE id=?", String.class, declined));

        long serviceId = jdbc.queryForObject("SELECT id FROM service WHERE spa_id=? AND name='Deep Tissue Massage'", Long.class, spaId);
        LocalDate from = LocalDate.now(ZoneId.of("Asia/Kolkata")).plusDays(1);
        var week = availability.getAvailableSlotsForServiceRange(spaId, serviceId, from, 7, 1);
        var first = week.days().get(0).slots().get(0);
        assertEquals(java.time.LocalTime.of(11, 0), first.startTs().atZoneSameInstant(ZoneId.of("Asia/Kolkata")).toLocalTime(),
                "appointments start at the spa's local opening time");
        int total = 0;
        for (var day : week.days()) {
            int count = day.slots().size();
            total += count;
            assertEquals(day.date().equals(from.plusDays(6)) ? 0 : 10, count);
        }
        assertEquals(60,total);

        // Guests find it in search under either name for the city.
        for (String city : List.of("Gurgaon", "gurugram"))
            assertTrue(search.searchSpas(city, null, null, null, "Onboard Test Spa", null, null, null, null, null, null, null, null,
                            null, null, null, "name_asc", 0, 10).content().stream().anyMatch(s -> s.id().equals(spaId)), city);

        assertEquals(java.util.Set.of("delhi", "new delhi"),
                com.nirvana.application.repository.spec.SpaAddressSpecifications.cityNames(" New Delhi "));
        assertEquals(java.util.Set.of("pune", "poona"),
                com.nirvana.application.repository.spec.SpaAddressSpecifications.cityNames("Pune"));
        assertEquals(java.util.Set.of("lucknow"),
                com.nirvana.application.repository.spec.SpaAddressSpecifications.cityNames("Lucknow"));

        // Standard hours apply even when the source omits them.
        long other = jdbc.queryForObject("SELECT spa_id FROM spa_lead WHERE id=?", Long.class, noHours);
        assertEquals(7, jdbc.queryForObject("SELECT COUNT(*) FROM spa_working_day WHERE spa_id=?", Integer.class, other));
        // Its website was a search link too long for the spa's field: onboarded without it.
        assertNull(jdbc.queryForObject("SELECT website_url FROM spa WHERE id=?", String.class, other));

        // Running out of appointment times: the top-up refills the booking window from the spa's hours.
        String lastDay = "SELECT DATE(CONVERT_TZ(MAX(start_ts),'+00:00','+05:30')) FROM slot WHERE spa_id=?";
        java.time.LocalDate cut = from.plusDays(4);
        jdbc.update("DELETE FROM generated_room_slot WHERE room_id IN (SELECT id FROM spa_room WHERE spa_id=?) AND DATE(original_start) > ?", spaId, cut);
        jdbc.update("DELETE FROM slot WHERE spa_id=? AND DATE(CONVERT_TZ(start_ts,'+00:00','+05:30')) > ?", spaId, cut);
        assertEquals(cut, jdbc.queryForObject(lastDay, java.time.LocalDate.class, spaId));
        // Retain one manually scheduled appointment well beyond the gap.
        jdbc.update("INSERT INTO slot (created_at,updated_at,spa_id,service_id,room_id,start_ts,end_ts,capacity_unit,booked_units,is_blocked,status,version) SELECT NOW(),NOW(),spa_id,service_id,room_id,DATE_ADD(start_ts, INTERVAL 40 DAY),DATE_ADD(end_ts, INTERVAL 40 DAY),1,0,0,'OPEN',0 FROM slot WHERE spa_id=? AND service_id=? LIMIT 1", spaId, serviceId);
        LocalDate retainedDate = jdbc.queryForObject(lastDay, LocalDate.class, spaId);
        assertTrue(availability.getAvailableSlotsForServiceOnDate(spaId, serviceId, retainedDate, 1, 0).isEmpty(),
                "a retained appointment outside the window cannot be sold");
        var later = availability.getAvailableSlotsForServiceRange(spaId, serviceId, cut.plusDays(1), 7, 1);
        assertEquals(10, later.days().get(0).slots().size(), "refill the last bookable day");
        assertTrue(later.days().stream().skip(1).allMatch(d -> d.slots().isEmpty()));
        assertEquals(0, jdbc.queryForObject("""
                SELECT COUNT(*) FROM (SELECT room_id, start_ts FROM slot WHERE spa_id=? GROUP BY room_id, start_ts HAVING COUNT(*) > 1) d""", Integer.class, spaId));
        long before = jdbc.queryForObject("SELECT COUNT(*) FROM slot WHERE spa_id=?", Long.class, spaId);
        availability.getAvailableSlotsForServiceRange(spaId, serviceId, cut.plusDays(1), 7, 1);
        assertEquals(before, jdbc.queryForObject("SELECT COUNT(*) FROM slot WHERE spa_id=?", Long.class, spaId), "a second run adds nothing");

        // Onboarding again changes nothing.
        var again = onboarding.onboard(List.of(withHours), 14, admin());
        assertEquals(0, again.onboarded());
        assertEquals(1, again.skipped());
    }

    @Test void migrationOpensEnquiryOnlyLeadSpasButKeepsAnOwnersChoice() throws Exception {
        leads.importLeads(json.readTree(SEARCH.replace("LONG_QUERY", "x")), "test", null);
        long first = lead("990000000000000001"), second = lead("990000000000000002");
        onboarding.onboard(List.of(first, second), 7, admin());
        long imported = jdbc.queryForObject("SELECT spa_id FROM spa_lead WHERE id=?", Long.class, first);
        long ownerChose = jdbc.queryForObject("SELECT spa_id FROM spa_lead WHERE id=?", Long.class, second);
        long ordinary = jdbc.queryForObject("SELECT MIN(id) FROM spa WHERE meta IS NULL OR JSON_EXTRACT(meta,'$.onboardedFromLead') IS NULL", Long.class);
        // As V69 left them: lead spas on enquiry; one owner then chose enquiry on purpose.
        jdbc.update("UPDATE spa SET booking_mode='ENQUIRY' WHERE id IN (?,?,?)", imported, ownerChose, ordinary);
        jdbc.update("INSERT INTO booking_policy_history(spa_id,mode,actor,updated_at) VALUES(?,'ENQUIRY',?,UTC_TIMESTAMP())", ownerChose, admin());

        String sql;
        try (var in = getClass().getResourceAsStream("/db/migration/V91__lead_spas_instant_booking.sql")) {
            sql = new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        }
        jdbc.update(sql.lines().filter(l -> !l.startsWith("--")).collect(java.util.stream.Collectors.joining("\n")).replace(";", ""));

        String mode = "SELECT booking_mode FROM spa WHERE id=?";
        assertEquals("INSTANT", jdbc.queryForObject(mode, String.class, imported));
        assertEquals("ENQUIRY", jdbc.queryForObject(mode, String.class, ownerChose), "the owner's own choice stays");
        assertEquals("ENQUIRY", jdbc.queryForObject(mode, String.class, ordinary), "only lead spas change");
    }

    @Test void leadKeepsItsGooglePhotoAndPinAndTheOnboardedSpaShowsThePhoto() throws Exception {
        String photo = "https://lh3.googleusercontent.com/grass-cs/AABkTestPhoto0001";
        leads.importLeads(json.readTree("""
                {"local_results":[
                 {"title":"Photo Test Spa","data_cid":"990000000000000011","reviews":176,"rating":4.6,
                  "address":"12, Anna Salai, Chennai, Tamil Nadu 600002, India","gps_coordinates":{"latitude":13.06,"longitude":80.26},"thumbnail":"%s=w80-h106-k-no"},
                 {"title":"Street View Spa","data_cid":"990000000000000012","address":"Sector 5, Jaipur 302001",
                  "thumbnail":"https://streetviewpixels-pa.googleapis.com/v1/thumbnail?panoid=abc&w=80"}
                ]}""".formatted(photo)), "test", null);
        long withPhoto = lead("990000000000000011"), streetView = lead("990000000000000012");
        var row = jdbc.queryForMap("SELECT photo_url, postal_code, google_review_count FROM spa_lead WHERE id=?", withPhoto);
        assertEquals(photo + "=w800-h600-k-no", row.get("photo_url"), "kept at listing size");
        assertEquals("600002", row.get("postal_code"));
        assertEquals(176, ((Number) row.get("google_review_count")).intValue());
        var plain = jdbc.queryForMap("SELECT photo_url, postal_code FROM spa_lead WHERE id=?", streetView);
        assertNull(plain.get("photo_url"), "a picture of the street isn't the spa's photo");
        assertEquals("302001", plain.get("postal_code"), "a PIN without a state still counts");

        // A later file without a photo keeps the one already known.
        leads.importLeads(json.readTree("""
                [{"title":"Photo Test Spa","data_cid":"990000000000000011","address":"12, Anna Salai, Chennai, Tamil Nadu 600002, India",
                  "gps_coordinates":{"latitude":13.06,"longitude":80.26}}]"""), "test", null);
        assertEquals(photo + "=w800-h600-k-no", jdbc.queryForObject("SELECT photo_url FROM spa_lead WHERE id=?", String.class, withPhoto));

        onboarding.onboard(List.of(withPhoto, streetView), 7, admin());
        long spaId = jdbc.queryForObject("SELECT spa_id FROM spa_lead WHERE id=?", Long.class, withPhoto);
        assertEquals(photo + "=w800-h600-k-no", reads.getPublicSpaDetails(spaId).heroImageUrl());
        var card = search.searchSpas("Chennai", null, null, null, "Photo Test Spa", null, null, null, null, null, null, null, null,
                null, null, null, "name_asc", 0, 10).content().stream().filter(s -> s.id().equals(spaId)).findFirst().orElseThrow();
        assertEquals(photo + "=w800-h600-k-no", card.thumbnailImageUrl(), "search card shows it");
        long noPhoto = jdbc.queryForObject("SELECT spa_id FROM spa_lead WHERE id=?", Long.class, streetView);
        assertNull(reads.getPublicSpaDetails(noPhoto).heroImageUrl());
    }
}
