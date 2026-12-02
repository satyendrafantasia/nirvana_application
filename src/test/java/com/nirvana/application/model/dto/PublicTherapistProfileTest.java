package com.nirvana.application.model.dto;

import com.nirvana.application.model.Spa;
import com.nirvana.application.model.Therapist;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class PublicTherapistProfileTest {
    private final Therapist maya = Therapist.builder().id(1L).name("Payroll name")
            .publicName(" Maya ").type("THAI").isActive(true).bio("Deep tissue specialist").experienceYears(6).build();
    private final Therapist unnamed = Therapist.builder().id(2L).name("Internal name").displayName("Staff alias")
            .publicName(" ").type("African").isActive(true).bio("Private bio").experienceYears(4).build();
    private final Therapist inactive = Therapist.builder().id(3L).publicName("Former therapist").isActive(false).build();

    private List<PublicTherapistProfile> profiles(boolean names, boolean categories) {
        Spa spa = new Spa();
        spa.setAllowTherapistSelection(names);
        spa.setAllowTherapistTypeSelection(categories);
        spa.setTherapists(List.of(unnamed, inactive, maya));
        return PublicTherapistProfile.forSpa(spa);
    }

    @Test void publishesOnlyActiveStaffWithExplicitNamesOrPublicCategories() {
        assertThat(profiles(true, true)).containsExactly(
                new PublicTherapistProfile("THAI", "Maya", "Deep tissue specialist", 6),
                new PublicTherapistProfile("African", null, null, null));
    }

    @Test void appliesBothVisibilitySwitchesIndependently() {
        assertThat(profiles(false, true)).containsExactly(
                new PublicTherapistProfile("THAI", null, null, null), new PublicTherapistProfile("African", null, null, null));
        assertThat(profiles(true, false)).containsExactly(new PublicTherapistProfile(null, "Maya", "Deep tissue specialist", 6));
        assertThat(profiles(false, false)).isEmpty();
    }
}
