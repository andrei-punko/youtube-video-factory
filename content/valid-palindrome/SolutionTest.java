import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_phraseWithPunctuation() {
        assertTrue(solution.isPalindrome("A man, a plan, a canal: Panama"));
    }

    @Test
    void example2_notPalindrome() {
        assertFalse(solution.isPalindrome("race a car"));
    }

    @Test
    void example3_onlySpaces() {
        assertTrue(solution.isPalindrome(" "));
    }

    @Test
    void singleCharacter() {
        assertTrue(solution.isPalindrome("a"));
    }

    @Test
    void onlyNonAlphanumeric() {
        assertTrue(solution.isPalindrome(".,;!?"));
    }

    @Test
    void caseInsensitiveWithDigits() {
        assertTrue(solution.isPalindrome("A1b2B1a"));
    }

    @Test
    void mismatchInTheMiddle() {
        assertFalse(solution.isPalindrome("abca"));
    }
}
