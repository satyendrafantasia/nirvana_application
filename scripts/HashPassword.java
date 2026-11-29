import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.io.BufferedReader;
import java.io.Console;
import java.io.InputStreamReader;
import java.util.Arrays;

/**
 * Prints the stored form of a new password ("{bcrypt}$2a$..."), for resetting a staff or admin
 * password directly in the database when self-service reset is refused. The password is typed
 * at a hidden prompt and never printed. See scripts/README.md.
 */
public class HashPassword {
    public static void main(String[] args) throws Exception {
        char[] first, second;
        Console console = System.console();
        if (console != null) {
            first = console.readPassword("New password: ");
            second = console.readPassword("Type it again: ");
        } else {
            BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
            first = in.readLine().toCharArray();
            second = in.readLine().toCharArray();
        }
        if (!Arrays.equals(first, second)) { System.err.println("The two passwords don't match."); System.exit(1); }
        if (first.length < 12) { System.err.println("Use at least 12 characters for an admin password."); System.exit(1); }
        System.out.println("{bcrypt}" + new BCryptPasswordEncoder(12).encode(new String(first)));
        Arrays.fill(first, ' ');
        Arrays.fill(second, ' ');
    }
}
