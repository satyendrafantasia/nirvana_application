package com.nirvana.application;

import com.nirvana.application.service.impl.LocationQuery;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** What guests type in the "Area or city" box, and the spa addresses it should find. */
class LocationQueryTest {

    private static final List<String> CITIES = List.of("Gurugram", "Noida", "Greater Noida", "New Delhi", "Bengaluru", "Mumbai", "Navi Mumbai");

    private static LocationQuery.Parsed read(String text) { return LocationQuery.parse(text, CITIES); }

    private static boolean finds(String text, String address) {
        return LocationQuery.matches(read(text).places(), LocationQuery.words(address));
    }

    @Test void findsTheCityByEitherNameAndDespiteATypo() {
        for (String typed : List.of("gurgaon", "Gurugram", "gugaon", "gurgoan", "GURGAON ")) {
            var q = read(typed);
            assertTrue(q.hasCity(), typed);
            assertTrue(q.cityNames().containsAll(List.of("gurgaon", "gurugram")), typed);
            assertFalse(q.hasPlaces(), typed);
        }
        assertEquals("greater noida", read("greater noida sector 1").cityKey());
        assertEquals("Navi Mumbai", read("navi mumbai").cityLabel());
        assertFalse(read("sector 46").hasCity());
    }

    @Test void addressFragmentsInImportedCityNamesCannotSplitANumberedLocality() {
        var cities = List.of("Sector", "Sector 46", "Phase", "IV", "Gurugram");
        var expected = LocationQuery.parse("Gurgaon Sector 46", cities);
        assertEquals("gurgaon", expected.cityKey());
        assertEquals(List.of(List.of("sector", "46")), expected.places());
        for (String typed : List.of("gugaon sector 46", "Sec-46 gugaon", "Gurgaon sec46")) {
            assertEquals(expected, LocationQuery.parse(typed, cities), typed);
        }
        assertFalse(LocationQuery.parse("Sector 46", cities).hasCity());
        assertEquals(List.of(List.of("phase", "4")), LocationQuery.parse("gugaon phase IV", cities).places());
    }

    @Test void keepsTheAreaWhateverTheOrder() {
        for (String typed : List.of("gugaon sector 46", "sector 46 spa gurgaon", "Sec-46 Gurgaon", "gurgaon sec46", "spa near sector 46, gurugram")) {
            var q = read(typed);
            assertTrue(q.hasCity(), typed);
            assertEquals(List.of(List.of("sector", "46")), q.places(), typed);
            assertEquals("Sector 46", q.placesLabel(), typed);
        }
        var dlf = read("gurgaon dlf phase 3");
        assertEquals(List.of(List.of("dlf"), List.of("phase", "3")), dlf.places());
        assertEquals("DLF Phase 3", dlf.placesLabel());
    }

    @Test void matchesTheAddressWithoutBeingFooledByHouseNumbers() {
        assertTrue(finds("gurgaon sector 46", "SCO 12, Huda Market, Sector-46, Gurugram, Haryana 122003"));
        assertTrue(finds("sector 46 gurgaon", "Shop 4, Sector 46, Gurugram"));
        assertFalse(finds("sector 46 gurgaon", "Plot 46, Sector 57, Gurugram, Haryana"));
        assertFalse(finds("sector 46 gurgaon", "Sector 146, Noida"));
        assertTrue(finds("dlf phase 3", "U-12, DLF Phase III, Gurugram"));
        assertTrue(finds("gurgaon dlf phase-3", "Block U, Dlf Phase 3, Sector 24, Gurugram"));
        assertFalse(finds("dlf phase 3", "DLF Phase 2, Gurugram"));
        assertTrue(finds("alpha 2 greater noida", "Pocket G, Sector Alpha II, Greater Noida"));
        assertTrue(finds("golf course road", "Golf Course Rd, Sector 54, Gurugram"));
        assertTrue(finds("galeria market", "Galleria Market, DLF Phase IV, Gurugram"));
        assertTrue(finds("122003", "Sector 46, Gurugram, Haryana 122003"));
    }

    @Test void copesWithEmptyOrNoiseOnly() {
        assertFalse(read("").hasCity());
        assertFalse(read("best spa near me").hasPlaces());
        assertTrue(LocationQuery.words(null).isEmpty());
        assertEquals(List.of("sector", "3"), LocationQuery.words("Sector III"));
        assertEquals(List.of("3", "floor"), LocationQuery.words("3rd floor"));
    }
}
