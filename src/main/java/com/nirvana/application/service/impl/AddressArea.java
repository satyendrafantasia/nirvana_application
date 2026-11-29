package com.nirvana.application.service.impl;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The neighbourhood a guest recognises ("Sector Alpha II", "Bandra West") from a full Google-style
 * address, for a tidy one-line location on search results. Shop numbers, floors, plots, building
 * names with unit numbers and "near ..." landmarks are skipped.
 */
public final class AddressArea {

    private AddressArea() {}

    private static final Pattern UNIT = Pattern.compile(
            "^(shop|unit|flat|floor|plot|basement|ground|lower|upper|first|second|third|1st|2nd|3rd|\\d+(st|nd|rd|th)|"
                    + "no\\b|no\\.|#|h\\.? ?no|house|office|suite|room|level|tower|block [a-z0-9]?$|[a-z]?-? ?\\d+[a-z]?$|near\\b|opp|opposite|behind|above|below|next to|beside)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern STATE_OR_PIN = Pattern.compile(".*\\b\\d{6}\\b.*|india", Pattern.CASE_INSENSITIVE);
    private static final Pattern FLOOR = Pattern.compile(".*\\b(floor|flr|foor)\\b.*", Pattern.CASE_INSENSITIVE);

    /** The area to show beside the city, or null when none can be told apart. */
    public static String area(String locality, String address, String city) {
        if (locality != null && !locality.isBlank()) return clip(locality.strip());
        if (address == null || address.isBlank()) return null;
        List<String> parts = new ArrayList<>();
        for (String p : address.split(",")) if (!p.isBlank()) parts.add(p.strip());
        // Drop the state with its PIN and the country from the end.
        while (!parts.isEmpty() && STATE_OR_PIN.matcher(parts.get(parts.size() - 1)).matches()) parts.remove(parts.size() - 1);
        if (parts.isEmpty()) return null;
        String c = city == null ? "" : city.strip().toLowerCase(Locale.ROOT);
        int at = -1;
        for (int i = parts.size() - 1; i >= 0; i--) if (parts.get(i).toLowerCase(Locale.ROOT).equals(c)) { at = i; break; }
        // Without the city in the address, its last part is taken to be the town.
        int from = (at >= 0 ? at : parts.size() - 1) - 1;
        for (int i = from; i >= 0; i--) {
            String p = parts.get(i);
            if (usable(p, c)) return clip(p);
        }
        return null;
    }

    private static boolean usable(String part, String city) {
        String p = part.toLowerCase(Locale.ROOT);
        if (p.length() < 3 || p.equals(city)) return false;
        // A highway is not a place people name ("Noida-Greater Noida Expy").
        if (p.endsWith(" expy") || p.endsWith(" expressway") || p.endsWith(" highway")) return false;
        if (UNIT.matcher(p).find() || FLOOR.matcher(p).matches()) return false;
        // Mostly digits: a plot or door number.
        long digits = p.chars().filter(Character::isDigit).count();
        return digits * 2 <= p.length();
    }

    private static String clip(String s) {
        return s.length() <= 40 ? s : s.substring(0, 39).strip() + "…";
    }
}
