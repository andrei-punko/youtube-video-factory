import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1() {
        assertEquals("BANC", solution.minWindow("ADOBECODEBANC", "ABC"));
    }

    @Test
    void example2_singleCharacter() {
        assertEquals("a", solution.minWindow("a", "a"));
    }

    @Test
    void example3_notEnoughCharacters() {
        assertEquals("", solution.minWindow("a", "aa"));
    }

    @Test
    void tLongerThanS() {
        assertEquals("", solution.minWindow("ab", "abc"));
    }

    @Test
    void duplicatesInT() {
        assertEquals("abbbc", solution.minWindow("aaabbbccc", "abbc"));
    }

    @Test
    void extraCharactersAndShrinking() {
        assertEquals("acb", solution.minWindow("abxacb", "abc"));
    }

    @Test
    void caseSensitive() {
        assertEquals("AbBcC", solution.minWindow("aAbBcC", "ABC"));
    }

    @Test
    void minimalWindowInTheMiddle() {
        assertEquals("xy", solution.minWindow("xxxyyy", "xy"));
    }
}
