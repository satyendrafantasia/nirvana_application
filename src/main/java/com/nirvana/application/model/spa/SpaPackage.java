package com.nirvana.application.model.spa;

import com.nirvana.application.model.BaseEntity;
import com.nirvana.application.model.Spa;
import com.nirvana.application.model.enums.spa.SpaPackageLevel;
import com.nirvana.application.model.enums.spa.SpaPackageStatus;
import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;

@Entity
@Table(name = "spa_packages",
        uniqueConstraints = @UniqueConstraint(name = "uk_spa_package_level", columnNames = {"spa_id", "level"}),
        indexes = {
                @Index(name = "idx_spa_package_spa", columnList = "spa_id"),
                @Index(name = "idx_spa_package_status", columnList = "status")
        })
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SpaPackage extends BaseEntity {
    private String title;
    private String description;
    private Integer validityDays;
    private boolean archived;
    private boolean publishedOnce;
    /** One line under the plan name, e.g. "For a monthly reset". */
    @Column(length = 120)
    private String tagline;
    /** The owner's own pill on the plan card, e.g. "Best value". Blank shows the level. */
    @Column(name = "tier_label", length = 24)
    private String tierLabel;
    /** The one plan the spa wants to stand out. At most one per spa. */
    private boolean highlighted;
    /** What the plan includes, in the owner's order, one short line each. */
    @ElementCollection
    @CollectionTable(name = "spa_package_inclusion", joinColumns = @JoinColumn(name = "package_id"))
    @OrderColumn(name = "position")
    @Column(name = "inclusion", length = 120, nullable = false)
    @Builder.Default
    private java.util.List<String> inclusions = new java.util.ArrayList<>();
    @jakarta.persistence.ElementCollection
    @jakarta.persistence.CollectionTable(name="spa_package_service",joinColumns=@jakarta.persistence.JoinColumn(name="package_id"))
    @jakarta.persistence.Column(name="service_id")
    @lombok.Builder.Default
    private java.util.Set<Long> serviceIds = new java.util.HashSet<>();

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "spa_id", nullable = false)
    private Spa spa;

    @Enumerated(EnumType.STRING)
    @Column(name = "level", nullable = false, length = 32)
    private SpaPackageLevel level;

    @Column(name = "price", nullable = false, precision = 19, scale = 2)
    private BigDecimal price;

    @Column(name = "free_sessions_count", nullable = false)
    private Integer freeSessionsCount;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private SpaPackageStatus status = SpaPackageStatus.ACTIVE;

    @Version
    private Long version;
}
