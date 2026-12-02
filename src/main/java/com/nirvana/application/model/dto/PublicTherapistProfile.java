package com.nirvana.application.model.dto;

import com.nirvana.application.model.Spa;
import com.nirvana.application.model.Therapist;
import java.util.Comparator;
import java.util.List;

/** Guest directory data follows the same name and category visibility settings as booking. */
public record PublicTherapistProfile(String category, String name, String bio, Integer experienceYears) {
    public static List<PublicTherapistProfile> forSpa(Spa spa) {
        boolean names = Boolean.TRUE.equals(spa.getAllowTherapistSelection());
        boolean categories = Boolean.TRUE.equals(spa.getAllowTherapistTypeSelection());
        if ((!names && !categories) || spa.getTherapists() == null) return List.of();
        return spa.getTherapists().stream()
                .filter(t -> Boolean.TRUE.equals(t.getIsActive()))
                .sorted(Comparator.comparing(Therapist::getId))
                .map(t -> {
                    String name = names ? clean(t.getPublicName()) : null;
                    String category = categories ? clean(t.getType()) : null;
                    return new PublicTherapistProfile(category, name, name == null ? null : clean(t.getBio()),
                            name == null ? null : t.getExperienceYears());
                })
                .filter(p -> p.category() != null || p.name() != null)
                .toList();
    }

    private static String clean(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }
}
