package com.nirvana.application.controller;

import com.nirvana.application.repository.spec.SpaAddressSpecifications;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
public class CatalogueCityController {
    private final JdbcTemplate db;
    public record City(String city) {}

    /** Resolve against live catalogue addresses. Near a city boundary, let the visitor choose. */
    @PostMapping("/api/public/discovery/catalogue-city")
    public City resolve(@Valid @RequestBody PublicDiscoveryController.NearbyRequest point) {
        double lat = point.latitude(), lon = point.longitude();
        // The longitude window widens towards the poles. The circle itself stays at 3 km.
        double latRange = 3.0 / 110;
        double lonRange = latRange / Math.max(0.0001, Math.cos(Math.toRadians(lat)));
        var cities = db.queryForList("""
                SELECT DISTINCT TRIM(city) FROM spa
                WHERE is_active = 1 AND is_verified = 1 AND kyc_status = 'APPROVED'
                  AND city IS NOT NULL AND TRIM(city) <> ''
                  AND latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?
                  AND 6371 * ACOS(LEAST(1, GREATEST(-1, SIN(RADIANS(?)) * SIN(RADIANS(latitude))
                      + COS(RADIANS(?)) * COS(RADIANS(latitude)) * COS(RADIANS(longitude - ?))))) <= 3
                ORDER BY TRIM(city)
                """, String.class, lat - latRange, lat + latRange, lon - lonRange, lon + lonRange, lat, lat, lon);
        return new City(cities.stream().map(SpaAddressSpecifications::cityNames).distinct().count() == 1
                ? cities.get(0) : null);
    }
}
