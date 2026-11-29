package com.nirvana.application;

import com.nirvana.application.service.impl.AddressArea;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

/** The neighbourhood on search cards comes from the part of the address just before the city. */
class AddressAreaTest {
    @Test void picksTheNeighbourhoodBeforeTheCity() {
        assertEquals("Sector Alpha II", AddressArea.area(null,
                "Shop No-123, 2nd Floor, Satyam Complex 2, near Munshiram namkeen, Pocket G, Sector Alpha II, Greater Noida, Brahmpur Rajraula Urf Nawada, Uttar Pradesh 201310",
                "Greater Noida"));
        assertEquals("Alpha I", AddressArea.area(null,
                "Shop No 404 4th Floor, SL Tower, Alpha-I Commercial Belt, Block E, Alpha I, Greater Noida, Uttar Pradesh 201310", "Greater Noida"));
        assertEquals("Surajpur", AddressArea.area(null,
                "an IHG Hotel, Crowne Plaza, Chowk Institutional Green, Surajpur, Greater Noida, Uttar Pradesh 201306", "Greater Noida"));
    }

    @Test void skipsUnitsFloorsPlotsAndHighways() {
        assertEquals("Sector 135", AddressArea.area(null,
                "Basement,Plot No G-2231, Noida-Greater Noida Expy, Sector 135, Noida, Uttar Pradesh 201304", "Greater Noida"));
        assertEquals("Bani Park", AddressArea.area(null, "B-12, 1st Floor, Bani Park, Jaipur, Rajasthan 302016, India", "Jaipur"));
        assertNull(AddressArea.area(null, "Shop 4, Ground Floor, Jaipur, Rajasthan 302001", "Jaipur"));
    }

    @Test void prefersARecordedLocalityAndCopesWithLittle() {
        assertEquals("Indiranagar", AddressArea.area("Indiranagar", "12, 100 Feet Rd, Bengaluru", "Bengaluru"));
        assertNull(AddressArea.area(null, null, "Pune"));
        assertNull(AddressArea.area(null, "Uttar Pradesh 201310", "Noida"));
        String longName = "A Very Long Neighbourhood Name That Goes On And On Forever";
        assertTrue(AddressArea.area(null, "Shop 1, " + longName + ", Pune", "Pune").length() <= 40);
    }
}
