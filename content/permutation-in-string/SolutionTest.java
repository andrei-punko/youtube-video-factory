import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_found() {
        assertTrue(solution.checkInclusion("ab", "eidbaooo"));
    }

    @Test
    void example2_notFound() {
        assertFalse(solution.checkInclusion("ab", "eidboaoo"));
    }

    @Test
    void s1LongerThanS2() {
        assertFalse(solution.checkInclusion("abcd", "abc"));
    }

    @Test
    void sameLengthPermutation() {
        assertTrue(solution.checkInclusion("abc", "cba"));
    }

    @Test
    void singleCharMatch() {
        assertTrue(solution.checkInclusion("a", "a"));
    }

    @Test
    void singleCharMissing() {
        assertFalse(solution.checkInclusion("a", "bbb"));
    }

    @Test
    void duplicatesInS1() {
        assertTrue(solution.checkInclusion("aab", "cabaab"));
    }

    @Test
    void duplicateCountsMismatch() {
        assertFalse(solution.checkInclusion("aab", "abb"));
    }
}
