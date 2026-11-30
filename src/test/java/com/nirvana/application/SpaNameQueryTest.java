package com.nirvana.application;

import com.nirvana.application.service.impl.LocationQuery;
import com.nirvana.application.service.impl.SpaNameQuery;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** What guests type in the "Spa" box, and the spa names it should find. */
class SpaNameQueryTest {

    private static boolean finds(String typed, String name, String address, String... otherCityNames) {
        List<String> where = new ArrayList<>(LocationQuery.words(address));
        for (String n : otherCityNames) where.addAll(LocationQuery.words(n));
        return SpaNameQuery.matches(SpaNameQuery.words(typed), LocationQuery.words(name), where);
    }

    private static final String GURUGRAM = "SCO 12, Sector 46, Gurugram, Haryana 122003";

    @Test void forgivesTyposOrderAndHalfTypedWords() {
        for (String typed : List.of("golden lotus", "Lotus Golden", "goldn lotus", "golden lotos", "gold", "GOLDEN LOTUS SPA", "the golden lotus spa")) {
            assertTrue(finds(typed, "The Golden Lotus Spa", GURUGRAM), typed);
        }
        assertTrue(finds("bodycraft", "Body Craft Spa & Salon", GURUGRAM));
        assertTrue(finds("body craft", "Bodycraft Spa", GURUGRAM));
        assertTrue(finds("o2 spa", "O2 Spa", GURUGRAM));
        assertFalse(finds("silver lotus", "The Golden Lotus Spa", GURUGRAM));
        assertFalse(finds("o3 spa", "O2 Spa", GURUGRAM));
    }

    @Test void letsACityOrAreaRideAlong() {
        assertTrue(finds("golden spa gurgaon", "Golden Lotus Spa", GURUGRAM, "gurgaon"));
        assertTrue(finds("golden spa gugaon sector 46", "Golden Lotus Spa", GURUGRAM, "gurgaon"));
        assertFalse(finds("golden spa noida", "Golden Lotus Spa", GURUGRAM, "gurgaon"));
        // The city alone is not a spa name.
        assertFalse(finds("gurgaon", "Golden Lotus Spa", GURUGRAM, "gurgaon"));
    }

    @Test void hasNothingToGoOnForJustSpa() {
        assertTrue(SpaNameQuery.words("spa").isEmpty());
        assertTrue(SpaNameQuery.words("the best spa near me").isEmpty());
    }
}
