package com.nirvana.application.service.impl;

import java.util.List;
import java.util.Set;

/**
 * Reads what a guest types in the "Spa" box: "golden lotus", "lotus golden", "goldn lotus", "gold",
 * "golden spa gurgaon", "o2 spa sector 29". Each word must be in the spa's name (whole, as the
 * start of a name word, or with a slip), or else in where the spa is, its city by either name or
 * its address; at least one word must be in the name. "bodycraft" also finds "Body Craft".
 */
public final class SpaNameQuery {

    private SpaNameQuery() {}

    /** Words that every other spa name has too. */
    private static final Set<String> NOISE = Set.of(
            "spa", "spas", "the", "and", "salon", "salons", "wellness", "center", "centre", "by", "of", "a", "an",
            "in", "at", "near", "me", "best");

    /** The words worth matching, or empty when the text has none ("spa"). */
    public static List<String> words(String text) {
        return LocationQuery.words(text).stream().filter(w -> !NOISE.contains(w)).toList();
    }

    /**
     * @param query   from {@link #words}
     * @param name    the spa name's words, from {@link LocationQuery#words}
     * @param where   the spa's address and city words, including the city's other names
     */
    public static boolean matches(List<String> query, List<String> name, List<String> where) {
        if (query.isEmpty()) return false;
        // "bodycraft" for "Body Craft", "body craft" for "Bodycraft".
        String joinedQuery = String.join("", query), joinedName = String.join("", name);
        if (joinedQuery.length() >= 5 && joinedName.contains(joinedQuery)) return true;
        boolean inName = false;
        for (String q : query) {
            if (inName(q, name)) inName = true;
            else if (where.stream().noneMatch(w -> LocationQuery.similar(q, w))) return false;
        }
        return inName;
    }

    private static boolean inName(String q, List<String> name) {
        for (String n : name) {
            if (LocationQuery.similar(q, n)) return true;
            // Still typing: "gold" for "Golden". Numbers stay whole.
            if (q.length() >= 3 && n.startsWith(q) && !Character.isDigit(q.charAt(0))) return true;
        }
        return false;
    }
}
