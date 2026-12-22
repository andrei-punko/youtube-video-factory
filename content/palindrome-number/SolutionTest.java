import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_positivePalindrome() {
        assertTrue(solution.isPalindrome(121));
    }

    @Test
    void example2_negative() {
        assertFalse(solution.isPalindrome(-121));
    }

    @Test
    void example3_trailingZero() {
        assertFalse(solution.isPalindrome(10));
    }

    @Test
    void zeroAndSingleDigit() {
        assertTrue(solution.isPalindrome(0));
        assertTrue(solution.isPalindrome(7));
    }

    @Test
    void evenLengthPalindrome() {
        assertTrue(solution.isPalindrome(1221));
    }

    @Test
    void oddLengthNotPalindrome() {
        assertFalse(solution.isPalindrome(123));
    }

    @Test
    void maxIntDoesNotOverflow() {
        assertFalse(solution.isPalindrome(2147483647));
    }

    @Test
    void largePalindrome() {
        assertTrue(solution.isPalindrome(1000000001));
    }
}
