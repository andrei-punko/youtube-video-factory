import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_simpleNumber() {
        assertEquals(42, solution.myAtoi("42"));
    }

    @Test
    void example2_leadingSpaceAndSign() {
        assertEquals(-42, solution.myAtoi(" -042"));
    }

    @Test
    void example3_stopsAtLetter() {
        assertEquals(1337, solution.myAtoi("1337c0d3"));
    }

    @Test
    void example4_zeroThenNonDigit() {
        assertEquals(0, solution.myAtoi("0-1"));
    }

    @Test
    void example5_startsAtLetter() {
        assertEquals(0, solution.myAtoi("words and 987"));
    }

    @Test
    void emptyAndSignOnly() {
        assertEquals(0, solution.myAtoi(""));
        assertEquals(0, solution.myAtoi("+"));
        assertEquals(0, solution.myAtoi("-"));
        assertEquals(0, solution.myAtoi("+-12"));
    }

    @Test
    void positiveSignAndLeadingZeros() {
        assertEquals(42, solution.myAtoi("   +0042"));
        assertEquals(0, solution.myAtoi("00000-42a1234"));
    }

    @Test
    void exactIntBounds() {
        assertEquals(Integer.MAX_VALUE, solution.myAtoi("2147483647"));
        assertEquals(Integer.MIN_VALUE, solution.myAtoi("-2147483648"));
    }

    @Test
    void overflowClampsToBounds() {
        assertEquals(Integer.MAX_VALUE, solution.myAtoi("2147483648"));
        assertEquals(Integer.MIN_VALUE, solution.myAtoi("-2147483649"));
        assertEquals(Integer.MAX_VALUE, solution.myAtoi("99999999999999999999"));
        assertEquals(Integer.MIN_VALUE, solution.myAtoi("-99999999999999999999"));
    }

    @Test
    void nullInputThrows() {
        assertThrows(IllegalArgumentException.class, () -> solution.myAtoi(null));
    }
}
