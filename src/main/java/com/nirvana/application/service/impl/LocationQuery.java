package com.nirvana.application.service.impl;

import com.nirvana.application.repository.spec.SpaAddressSpecifications;

import java.util.ArrayList;
import java.util.BitSet;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Reads what a guest types in the "Area or city" box: "gugaon sector 46", "sector 46 spa gurgaon",
 * "gurgaon dlf phase 3". It finds the city (allowing for a typo and its other name) and leaves the
 * rest as places to look for in spa addresses, keeping "sector 46" and "phase 3" together so that
 * "Plot 46, Sector 57" does not count as Sector 46.
 */
public final class LocationQuery {

    private LocationQuery() {}

    /**
     * @param cityKey   the city found, as normalised words, or null
     * @param cityLabel that city as it is usually written
     * @param cityNames every name the city goes by, lower case, for matching the spa's city
     * @param places    places to find in the address, each a run of words that must appear together
     */
    public record Parsed(String cityKey, String cityLabel, Set<String> cityNames, List<List<String>> places) {
        public boolean hasCity() { return cityKey != null; }
        public boolean hasPlaces() { return !places.isEmpty(); }
        /** "DLF Phase 3", for messages. */
        public String placesLabel() {
            return title(places.stream().flatMap(List::stream).toList());
        }
    }

    /** Words that say nothing about where: "spa", "near", "best"... */
    private static final Set<String> STOP = Set.of(
            "spa", "spas", "salon", "salons", "massage", "massages", "wellness", "center", "centre", "centres", "centers",
            "near", "nearby", "me", "in", "at", "around", "the", "best", "top", "good", "and", "of", "area", "areas",
            "locality", "india", "find", "for", "a", "an", "close", "to");

    private static final Map<String, String> SAME = Map.ofEntries(
            Map.entry("sec", "sector"), Map.entry("sect", "sector"), Map.entry("sctr", "sector"), Map.entry("secter", "sector"),
            Map.entry("ph", "phase"), Map.entry("extn", "extension"), Map.entry("ext", "extension"),
            Map.entry("rd", "road"), Map.entry("mkt", "market"), Map.entry("nr", "near"), Map.entry("opp", "opposite"),
            Map.entry("blk", "block"));

    /** Words that take a number after them: "Sector 46", "Phase III", "Alpha II". */
    private static final Set<String> NUMBERED = Set.of(
            "sector", "phase", "block", "pocket", "stage", "part", "extension", "ward", "zone", "layout",
            "alpha", "beta", "gamma", "delta", "omega", "mu", "chi", "pi", "eta", "zeta", "sigma", "omicron");

    private static final Map<String, String> ROMAN = Map.of(
            "i", "1", "ii", "2", "iii", "3", "iv", "4", "v", "5", "vi", "6", "vii", "7", "viii", "8", "ix", "9", "x", "10");

    private static final Set<String> ORDINAL = Set.of("st", "nd", "rd", "th");

    /** Lower-case words with "Sector-46", "sec46" and "Phase III" all read alike. */
    public static List<String> words(String text) {
        if (text == null) return List.of();
        String t = text.toLowerCase(Locale.ROOT).replace("&", " and ")
                .replaceAll("(?<=[a-z])(?=\\d)|(?<=\\d)(?=[a-z])", " ")
                .replaceAll("[^a-z0-9]+", " ").strip();
        if (t.isEmpty()) return List.of();
        List<String> out = new ArrayList<>();
        String prev = null;
        for (String w : t.split(" ")) {
            // "3rd", "1st": the number is enough.
            if (prev != null && ORDINAL.contains(w) && isNumber(prev)) continue;
            w = SAME.getOrDefault(w, w);
            if (prev != null && NUMBERED.contains(prev) && ROMAN.containsKey(w)) w = ROMAN.get(w);
            out.add(w);
            prev = w;
        }
        return out;
    }

    /**
     * Splits the text into a city and places.
     *
     * @param knownCities the cities spas are listed in, as written
     */
    public static Parsed parse(String text, Collection<String> knownCities) {
        List<String> words = new ArrayList<>(words(text).stream().filter(w -> !STOP.contains(w)).toList());

        // Every way of writing each city, keyed by its words, with how it is usually written.
        Map<String, String> labels = new LinkedHashMap<>();
        for (String c : knownCities) {
            if (c == null || c.isBlank()) continue;
            labels.putIfAbsent(String.join(" ", words(c)), c.strip());
        }
        for (String c : new ArrayList<>(labels.values())) {
            for (String alias : SpaAddressSpecifications.cityNames(c)) labels.putIfAbsent(String.join(" ", words(alias)), title(words(alias)));
        }
        for (Set<String> names : SpaAddressSpecifications.allCityNames()) {
            for (String alias : names) labels.putIfAbsent(String.join(" ", words(alias)), title(words(alias)));
        }

        // Catalogue cities can contain address fragments such as "Sector". Reserve numbered
        // localities before city matching so neither half of "Sector 46" can win as a city.
        BitSet localityWords = new BitSet(words.size());
        for (int i = 0; i < words.size(); i++) {
            if (startsNumberedPlace(words, i)) localityWords.set(i, i + 2);
            else if (isNumber(words.get(i))) localityWords.set(i);
        }

        String bestKey = null;
        int bestAt = -1, bestSize = 0, bestDistance = Integer.MAX_VALUE;
        for (int size = Math.min(3, words.size()); size >= 1; size--) {
            for (int at = 0; at + size <= words.size(); at++) {
                int nextLocalityWord = localityWords.nextSetBit(at);
                if (nextLocalityWord >= 0 && nextLocalityWord < at + size) continue;
                List<String> window = words.subList(at, at + size);
                String phrase = String.join(" ", window);
                for (String key : labels.keySet()) {
                    if (key.isEmpty()) continue;
                    int d = distance(phrase, key, allowed(key));
                    if (d <= allowed(key) && (d < bestDistance || (d == bestDistance && size > bestSize))) {
                        bestKey = key; bestAt = at; bestSize = size; bestDistance = d;
                    }
                }
            }
        }

        Set<String> cityNames = new LinkedHashSet<>();
        String cityLabel = null;
        if (bestKey != null) {
            cityLabel = labels.get(bestKey);
            // The names a spa's city might be stored under.
            for (String name : SpaAddressSpecifications.cityNames(bestKey)) cityNames.add(name);
            cityNames.add(bestKey);
            cityNames.add(cityLabel.toLowerCase(Locale.ROOT));
            for (String name : new ArrayList<>(cityNames)) cityNames.addAll(SpaAddressSpecifications.cityNames(name));
            words.subList(bestAt, bestAt + bestSize).clear();
        }

        List<List<String>> places = new ArrayList<>();
        for (int i = 0; i < words.size(); i++) {
            String w = words.get(i);
            if (startsNumberedPlace(words, i)) {
                places.add(List.of(w, words.get(i + 1)));
                i++;
            } else {
                places.add(List.of(w));
            }
        }
        return new Parsed(bestKey, cityLabel, cityNames, places);
    }

    /** Whether every place appears, its words side by side, in an address's words. */
    public static boolean matches(List<List<String>> places, List<String> address) {
        for (List<String> place : places) if (!contains(address, place)) return false;
        return true;
    }

    private static boolean contains(List<String> address, List<String> place) {
        for (int i = 0; i + place.size() <= address.size(); i++) {
            boolean all = true;
            for (int j = 0; j < place.size() && all; j++) all = same(place.get(j), address.get(i + j));
            if (all) return true;
        }
        return false;
    }

    /** Equal, or a long word with one slip ("galeria" for "galleria"). Numbers must be exact. */
    public static boolean similar(String typed, String found) {
        return same(typed, found);
    }

    private static boolean same(String typed, String found) {
        if (typed.equals(found)) return true;
        if (isNumber(typed) || isNumber(found) || typed.length() < 5 || found.length() < 4) return false;
        int allowed = typed.length() >= 8 ? 2 : 1;
        return distance(typed, found, allowed) <= allowed;
    }

    private static int allowed(String key) {
        int letters = key.replace(" ", "").length();
        return letters >= 8 ? 2 : letters >= 5 ? 1 : 0;
    }

    private static boolean startsNumberedPlace(List<String> words, int at) {
        if (!NUMBERED.contains(words.get(at)) || at + 1 >= words.size()) return false;
        String suffix = words.get(at + 1);
        return isNumber(suffix) || suffix.length() <= 2;
    }

    private static boolean isNumber(String w) {
        return !w.isEmpty() && w.chars().allMatch(Character::isDigit);
    }

    /** Edits (insert, delete, change, swap neighbours) between two words; stops counting past {@code limit}. */
    static int distance(String a, String b, int limit) {
        if (Math.abs(a.length() - b.length()) > limit) return limit + 1;
        int[][] d = new int[a.length() + 1][b.length() + 1];
        for (int i = 0; i <= a.length(); i++) d[i][0] = i;
        for (int j = 0; j <= b.length(); j++) d[0][j] = j;
        for (int i = 1; i <= a.length(); i++) {
            int rowMin = Integer.MAX_VALUE;
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                int v = Math.min(Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1), d[i - 1][j - 1] + cost);
                if (i > 1 && j > 1 && a.charAt(i - 1) == b.charAt(j - 2) && a.charAt(i - 2) == b.charAt(j - 1)) {
                    v = Math.min(v, d[i - 2][j - 2] + 1);
                }
                d[i][j] = v;
                rowMin = Math.min(rowMin, v);
            }
            if (rowMin > limit) return limit + 1;
        }
        return d[a.length()][b.length()];
    }

    /** "dlf phase 3" → "DLF Phase 3": short words without vowels are initials. */
    static String title(List<String> words) {
        List<String> out = new ArrayList<>();
        for (String w : words) {
            if (w.length() <= 3 && !isNumber(w) && w.chars().noneMatch(c -> "aeiou".indexOf(c) >= 0)) out.add(w.toUpperCase(Locale.ROOT));
            else out.add(Character.toUpperCase(w.charAt(0)) + w.substring(1));
        }
        return String.join(" ", out);
    }
}
