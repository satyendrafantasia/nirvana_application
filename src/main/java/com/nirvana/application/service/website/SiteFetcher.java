package com.nirvana.application.service.website;

import com.nirvana.application.service.googledata.ScrapeDoClient;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads a spa's website: its home page and the few pages most likely to list prices, services,
 * memberships and contact details, as plain text. Fetches directly (robots.txt respected, public
 * addresses only, size and time capped) and falls back to scrape.do's general API (1 credit a page,
 * 5 with its browser) when the site refuses a plain request or only shows text after JavaScript runs.
 */
@Slf4j
@Component
public class SiteFetcher {

    static final String USER_AGENT = "NirvanaSpaBot/1.0 (+https://nirvana.spa/about)";
    /** Pages read per site, the home page included. */
    static final int MAX_PAGES = 6;
    private static final int MAX_BYTES = 1_500_000;
    /** Text below this many characters means the page needs JavaScript (or says nothing). */
    private static final int THIN_TEXT = 300;
    private static final int MAX_REDIRECTS = 4;
    /** Photos kept per page. */
    static final int MAX_IMAGES = 12;
    private static final Pattern IMG = Pattern.compile("<img\\b[^>]*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern IMG_SRC = Pattern.compile("\\b(?:data-src|data-lazy-src|src)\\s*=\\s*([\"'])(.*?)\\1", Pattern.CASE_INSENSITIVE);
    private static final Pattern OG_IMAGE = Pattern.compile(
            "<meta[^>]+property\\s*=\\s*[\"']og:image[\"'][^>]*content\\s*=\\s*[\"'](.*?)[\"']", Pattern.CASE_INSENSITIVE);
    /** Logos, icons, badges and the like are not photos of the spa. */
    private static final Pattern NOT_A_PHOTO = Pattern.compile(
            "logo|icon|favicon|sprite|placeholder|loader|spinner|avatar|badge|payment|whatsapp|facebook|instagram|twitter|youtube|"
                    + "google-play|app-store|arrow|banner-ad|pixel|blank|\\.svg|\\.gif|^data:", Pattern.CASE_INSENSITIVE);
    private static final Pattern LINK = Pattern.compile("<a\\b[^>]*?href\\s*=\\s*([\"'])(.*?)\\1[^>]*>(.*?)</a>",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern USEFUL = Pattern.compile(
            "price|pricing|rate|tariff|menu|service|treatment|therap|massage|facial|spa-|body|membership|member|package|plan|"
                    + "offer|deal|discount|combo|contact|reach|location|about|book|appointment|timing|hours",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern NOT_A_PAGE = Pattern.compile(
            "\\.(jpe?g|png|gif|webp|svg|pdf|zip|mp4|mp3|css|js|ico|xml|json)(\\?.*)?$|^(mailto|tel|javascript|whatsapp|sms):",
            Pattern.CASE_INSENSITIVE);

    private final ScrapeDoClient scrapeDo;
    private final boolean allowPrivateHosts;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    public SiteFetcher(ScrapeDoClient scrapeDo,
                       @Value("${website-info.allow-private-hosts:false}") boolean allowPrivateHosts) {
        this.scrapeDo = scrapeDo;
        this.allowPrivateHosts = allowPrivateHosts;
    }

    /** One page as read: where it ended up, its text, the links on it and its photos (https, best first). */
    public record Page(String url, String text, List<Link> links, List<String> images) {
        public Page(String url, String text, List<Link> links) {
            this(url, text, links, List.of());
        }
    }

    public record Link(String url, String text) {}

    /** What was read from a site, and whether scrape.do had to be used. */
    public record Site(List<Page> pages, String via) {
        /** The site's photos across its pages, each once, at most {@code max}. */
        public List<String> photos(int max) {
            return pages.stream().flatMap(p -> p.images().stream()).distinct().limit(max).toList();
        }
    }

    public static class SiteException extends RuntimeException {
        public SiteException(String message) {
            super(message);
        }
    }

    /** The home page and up to {@link #MAX_PAGES}-1 useful pages linked from it, on the same site. */
    public Site read(String websiteUrl) {
        URI home = normalise(websiteUrl);
        Robots robots = robots(home);
        if (!robots.allows(home.getRawPath())) throw new SiteException("The site's robots.txt asks crawlers not to read it.");
        String[] via = {"direct"};
        Page first = page(home, via);
        List<Page> pages = new ArrayList<>();
        pages.add(first);
        for (Link link : usefulLinks(first, URI.create(first.url()))) {
            if (pages.size() >= MAX_PAGES) break;
            URI u = URI.create(link.url());
            if (!robots.allows(u.getRawPath())) continue;
            if (pages.stream().anyMatch(p -> sameDocument(p.url(), link.url()))) continue;
            try {
                pages.add(page(u, via));
            } catch (SiteException e) {
                log.debug("Skipped {}: {}", link.url(), e.getMessage());
            }
        }
        return new Site(pages, via[0]);
    }

    /** A page directly, or through scrape.do when the site refuses us or needs JavaScript. */
    private Page page(URI url, String[] via) {
        String direct = null, failure = null;
        URI landed = url;
        try {
            Fetched f = fetch(url);
            landed = f.url;
            direct = f.html;
        } catch (SiteException e) {
            failure = e.getMessage();
        }
        if (direct != null) {
            Page p = parse(landed, direct);
            if (p.text().length() >= THIN_TEXT) return p;
        }
        if (!scrapeDo.configured()) {
            if (direct != null) return parse(landed, direct);
            throw new SiteException(failure);
        }
        try {
            via[0] = "scrape.do";
            Page p = parse(landed, scrapeDo.webPage(landed.toString(), false));
            if (p.text().length() >= THIN_TEXT) return p;
            return parse(landed, scrapeDo.webPage(landed.toString(), true));
        } catch (ScrapeDoClient.ScrapeDoException e) {
            if (direct != null) return parse(landed, direct);
            throw new SiteException(failure != null ? failure : "scrape.do: " + e.getMessage());
        }
    }

    private record Fetched(URI url, String html) {}

    private Fetched fetch(URI url) {
        URI current = url;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            checkPublic(current);
            try {
                HttpResponse<InputStream> res = http.send(HttpRequest.newBuilder(current)
                        .timeout(Duration.ofSeconds(20))
                        .header("User-Agent", USER_AGENT)
                        .header("Accept", "text/html,application/xhtml+xml")
                        .header("Accept-Language", "en-IN,en;q=0.9")
                        .GET().build(), HttpResponse.BodyHandlers.ofInputStream());
                int code = res.statusCode();
                if (code >= 300 && code < 400) {
                    res.body().close();
                    String location = res.headers().firstValue("location").orElseThrow(() -> new SiteException("Redirect without a location"));
                    current = normalise(current.resolve(location.strip()).toString());
                    continue;
                }
                if (code != 200) {
                    res.body().close();
                    throw new SiteException("The site answered " + code + ".");
                }
                String type = res.headers().firstValue("content-type").orElse("text/html").toLowerCase(Locale.ROOT);
                if (!type.contains("html")) {
                    res.body().close();
                    throw new SiteException("Not a web page (" + type + ").");
                }
                return new Fetched(current, new String(readCapped(res.body()), charset(type)));
            } catch (IOException e) {
                throw new SiteException("Could not reach the site (" + e.getClass().getSimpleName() + ").");
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new SiteException("Interrupted");
            }
        }
        throw new SiteException("Too many redirects.");
    }

    private static byte[] readCapped(InputStream in) throws IOException {
        try (in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16_384];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, Math.min(n, MAX_BYTES - out.size()));
                if (out.size() >= MAX_BYTES) break;
            }
            return out.toByteArray();
        }
    }

    private static Charset charset(String contentType) {
        Matcher m = Pattern.compile("charset=([\\w-]+)").matcher(contentType);
        try {
            return m.find() ? Charset.forName(m.group(1)) : StandardCharsets.UTF_8;
        } catch (RuntimeException e) {
            return StandardCharsets.UTF_8;
        }
    }

    /** Only http(s) on the default ports, to public addresses: a listed website must not reach our own network. */
    void checkPublic(URI url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https")) throw new SiteException("Not a web address.");
        if (url.getHost() == null) throw new SiteException("Not a web address.");
        if (url.getPort() != -1 && url.getPort() != 80 && url.getPort() != 443 && !allowPrivateHosts) {
            throw new SiteException("Unusual port.");
        }
        if (allowPrivateHosts) return;
        try {
            for (InetAddress a : InetAddress.getAllByName(url.getHost())) {
                if (!isPublic(a)) throw new SiteException("The site's address is not a public one.");
            }
        } catch (UnknownHostException e) {
            throw new SiteException("The site's name does not resolve.");
        }
    }

    static boolean isPublic(InetAddress a) {
        if (a.isAnyLocalAddress() || a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress()) {
            return false;
        }
        byte[] b = a.getAddress();
        if (a instanceof Inet6Address) return (b[0] & 0xfe) != 0xfc; // fc00::/7, unique local
        int first = b[0] & 0xff, second = b[1] & 0xff;
        return !(first == 0 || first == 100 && second >= 64 && second <= 127 || first == 192 && second == 0 || first >= 224);
    }

    static URI normalise(String url) {
        String u = url == null ? "" : url.strip();
        if (!u.matches("(?i)^https?://.*")) u = "https://" + u;
        try {
            URI uri = new URI(u).normalize();
            if (uri.getHost() == null) throw new SiteException("Not a web address.");
            String path = uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath();
            return new URI(uri.getScheme().toLowerCase(Locale.ROOT), null, uri.getHost().toLowerCase(Locale.ROOT), uri.getPort(),
                    null, null, null).resolve(path + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery()));
        } catch (java.net.URISyntaxException | IllegalArgumentException e) {
            throw new SiteException("Not a web address.");
        }
    }

    // ---- robots.txt ----

    record Robots(List<String> disallowed, List<String> allowed) {
        boolean allows(String path) {
            String p = path == null || path.isEmpty() ? "/" : path;
            int deny = disallowed.stream().filter(p::startsWith).mapToInt(String::length).max().orElse(-1);
            int allow = allowed.stream().filter(p::startsWith).mapToInt(String::length).max().orElse(-1);
            return deny < 0 || allow >= deny;
        }
    }

    private Robots robots(URI home) {
        try {
            return parseRobots(fetchText(home.resolve("/robots.txt")));
        } catch (SiteException e) {
            return new Robots(List.of(), List.of());
        }
    }

    private String fetchText(URI url) {
        checkPublic(url);
        try {
            HttpResponse<InputStream> res = http.send(HttpRequest.newBuilder(url).timeout(Duration.ofSeconds(10))
                    .header("User-Agent", USER_AGENT).GET().build(), HttpResponse.BodyHandlers.ofInputStream());
            if (res.statusCode() != 200) {
                res.body().close();
                throw new SiteException("No robots.txt");
            }
            return new String(readCapped(res.body()), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new SiteException("No robots.txt");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new SiteException("Interrupted");
        }
    }

    /** The rules for our crawler, or for every crawler when none name ours. */
    static Robots parseRobots(String txt) {
        Map<String, List<String[]>> groups = new LinkedHashMap<>();
        List<String> agents = new ArrayList<>();
        boolean inRules = false;
        for (String raw : txt.split("\\r?\\n")) {
            String line = raw.replaceFirst("#.*", "").strip();
            int colon = line.indexOf(':');
            if (colon < 0) continue;
            String key = line.substring(0, colon).strip().toLowerCase(Locale.ROOT), value = line.substring(colon + 1).strip();
            if (key.equals("user-agent")) {
                if (inRules) { agents = new ArrayList<>(); inRules = false; }
                agents.add(value.toLowerCase(Locale.ROOT));
                groups.putIfAbsent(value.toLowerCase(Locale.ROOT), new ArrayList<>());
            } else if (key.equals("allow") || key.equals("disallow")) {
                inRules = true;
                for (String a : agents) groups.get(a).add(new String[]{key, value});
            }
        }
        List<String[]> rules = groups.getOrDefault("nirvanaspabot", groups.getOrDefault("*", List.of()));
        List<String> deny = new ArrayList<>(), allow = new ArrayList<>();
        for (String[] r : rules) {
            if (r[1].isEmpty()) continue;
            String prefix = r[1].replace("*", "").replaceFirst("\\$$", "");
            (r[0].equals("allow") ? allow : deny).add(prefix.isEmpty() ? "/" : prefix);
        }
        return new Robots(deny, allow);
    }

    // ---- HTML to text ----

    static Page parse(URI url, String html) {
        String h = html == null ? "" : html;
        StringBuilder structured = new StringBuilder();
        Matcher ld = Pattern.compile("<script[^>]*application/ld\\+json[^>]*>(.*?)</script>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL).matcher(h);
        while (ld.find() && structured.length() < 6000) structured.append(ld.group(1).strip()).append('\n');
        List<Link> links = new ArrayList<>();
        StringBuilder contacts = new StringBuilder();
        Matcher a = LINK.matcher(h);
        while (a.find()) {
            String href = unescape(a.group(2).strip()), text = text(a.group(3));
            String lower = href.toLowerCase(Locale.ROOT);
            if (lower.startsWith("tel:") || lower.startsWith("mailto:") || lower.contains("wa.me/") || lower.contains("api.whatsapp.com")
                    || lower.contains("instagram.com/") || lower.contains("facebook.com/")) {
                if (contacts.length() < 2000) contacts.append(href).append('\n');
                continue;
            }
            if (NOT_A_PAGE.matcher(href).find() || href.startsWith("#")) continue;
            try {
                URI target = url.resolve(href.replace(" ", "%20"));
                if (target.getHost() != null && sameSite(url.getHost(), target.getHost())) {
                    links.add(new Link(new URI(target.getScheme(), target.getAuthority(), target.getPath(), target.getQuery(), null).toString(), text));
                }
            } catch (IllegalArgumentException | java.net.URISyntaxException ignored) {
                // An unusable link.
            }
        }
        String title = "";
        Matcher t = Pattern.compile("<title[^>]*>(.*?)</title>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL).matcher(h);
        if (t.find()) title = text(t.group(1));
        String body = text(h);
        StringBuilder out = new StringBuilder();
        if (!title.isEmpty()) out.append("Title: ").append(title).append('\n');
        out.append(body);
        if (contacts.length() > 0) out.append("\n\nContact links on the page:\n").append(contacts);
        if (structured.length() > 0) out.append("\n\nStructured data on the page:\n").append(structured);
        return new Page(url.toString(), out.toString().strip(), links, images(url, h));
    }

    /** The page's photos: its share image first, then its images, as https addresses. */
    static List<String> images(URI url, String html) {
        java.util.LinkedHashSet<String> found = new java.util.LinkedHashSet<>();
        Matcher og = OG_IMAGE.matcher(html);
        if (og.find()) addImage(found, url, og.group(1));
        Matcher img = IMG.matcher(html);
        while (img.find() && found.size() < MAX_IMAGES) {
            String tag = img.group();
            if (tag.matches("(?is).*\\b(width|height)\\s*=\\s*[\"']?([1-9]|[1-9]\\d)[\"'\\s>].*")) continue; // tiny
            String src = null;
            Matcher m = IMG_SRC.matcher(tag);
            while (m.find()) {
                if (!m.group(2).startsWith("data:")) { src = m.group(2); if (!m.group().toLowerCase(Locale.ROOT).startsWith("src")) break; }
            }
            if (src != null) addImage(found, url, src);
        }
        return found.stream().limit(MAX_IMAGES).toList();
    }

    private static void addImage(java.util.Set<String> out, URI page, String src) {
        String s = unescape(src.strip());
        if (s.isEmpty() || NOT_A_PHOTO.matcher(s).find()) return;
        try {
            URI u = page.resolve(s.replace(" ", "%20"));
            if (u.getHost() == null) return;
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
            if (!scheme.equals("http") && !scheme.equals("https")) return;
            String text = "https" + u.toString().substring(scheme.length());
            if (text.length() <= 1000 && text.matches("(?i)^https://[^\\s\"'<>]+$")) out.add(text);
        } catch (IllegalArgumentException ignored) {
            // An unusable image address.
        }
    }

    /** Visible text of an HTML fragment, a line per block. */
    static String text(String html) {
        String s = html.replaceAll("(?is)<(script|style|noscript|svg|template|iframe|head)\\b.*?</\\1\\s*>", " ")
                .replaceAll("(?is)<!--.*?-->", " ")
                .replaceAll("(?i)<br\\s*/?>", "\n")
                .replaceAll("(?i)</(p|div|li|tr|h[1-6]|section|article|header|footer|ul|ol|table|dt|dd)\\s*>", "\n")
                .replaceAll("(?i)</t[dh]\\s*>", " | ")
                .replaceAll("(?s)<[^>]+>", " ");
        s = unescape(s);
        StringBuilder out = new StringBuilder();
        for (String line : s.split("\n")) {
            String l = line.replaceAll("[\\s\\u00a0]+", " ").strip();
            if (!l.isEmpty() && !l.equals("|")) out.append(l).append('\n');
        }
        return out.toString().strip();
    }

    private static String unescape(String s) {
        Matcher m = Pattern.compile("&#(x?)([0-9a-fA-F]+);").matcher(s);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            String rep;
            try {
                int cp = Integer.parseInt(m.group(2), m.group(1).isEmpty() ? 10 : 16);
                rep = Character.isValidCodePoint(cp) ? new String(Character.toChars(cp)) : " ";
            } catch (NumberFormatException e) {
                rep = " ";
            }
            m.appendReplacement(sb, Matcher.quoteReplacement(rep));
        }
        m.appendTail(sb);
        return sb.toString().replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
                .replace("&quot;", "\"").replace("&#39;", "'").replace("&apos;", "'").replace("&rupee;", "₹").replace("&#8377;", "₹");
    }

    /** The same-site links most likely to list prices, services, plans or contact details, best first. */
    static List<Link> usefulLinks(Page page, URI base) {
        Map<String, Link> unique = new LinkedHashMap<>();
        for (Link l : page.links()) {
            String key = l.url().replaceFirst("/$", "");
            if (sameDocument(key, base.toString())) continue;
            unique.putIfAbsent(key, l);
        }
        return unique.values().stream()
                .filter(l -> score(l) > 0)
                .sorted(Comparator.comparingInt(SiteFetcher::score).reversed())
                .limit(MAX_PAGES * 2L)
                .toList();
    }

    private static int score(Link l) {
        String path = URI.create(l.url()).getPath().toLowerCase(Locale.ROOT), text = l.text().toLowerCase(Locale.ROOT);
        int s = 0;
        Matcher m = USEFUL.matcher(path + " " + text);
        while (m.find()) {
            String w = m.group().toLowerCase(Locale.ROOT);
            s += w.startsWith("pric") || w.startsWith("rate") || w.startsWith("tariff") || w.startsWith("member") || w.equals("menu") ? 3 : 1;
        }
        return s;
    }

    private static boolean sameSite(String a, String b) {
        return a.replaceFirst("^www\\.", "").equalsIgnoreCase(b.replaceFirst("^www\\.", ""));
    }

    private static boolean sameDocument(String a, String b) {
        return a.replaceFirst("^https?://(www\\.)?", "").replaceFirst("/$", "")
                .equalsIgnoreCase(b.replaceFirst("^https?://(www\\.)?", "").replaceFirst("/$", ""));
    }
}
