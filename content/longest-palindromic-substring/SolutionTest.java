import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1() {
        assertEquals("bab", solution.longestPalindrome("babad"));
    }

    @Test
    void example2() {
        assertEquals("bb", solution.longestPalindrome("cbbd"));
    }

    @Test
    void singleCharacter() {
        assertEquals("a", solution.longestPalindrome("a"));
    }

    @Test
    void allSameCharacters() {
        assertEquals("aaaa", solution.longestPalindrome("aaaa"));
    }

    @Test
    void palindromeInTheMiddle() {
        assertEquals("aba", solution.longestPalindrome("xabay"));
    }

    @Test
    void noLongPalindrome() {
        assertEquals("a", solution.longestPalindrome("abc"));
    }

    @Test
    void emptyAndNullInput() {
        assertEquals("", solution.longestPalindrome(""));
        assertEquals("", solution.longestPalindrome(null));
    }
}
