import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_positive() {
        assertEquals(321, solution.reverse(123));
    }

    @Test
    void example2_negative() {
        assertEquals(-321, solution.reverse(-123));
    }

    @Test
    void example3_trailingZero() {
        assertEquals(21, solution.reverse(120));
    }

    @Test
    void zeroAndSingleDigit() {
        assertEquals(0, solution.reverse(0));
        assertEquals(7, solution.reverse(7));
        assertEquals(-5, solution.reverse(-5));
    }

    @Test
    void negativeTrailingZero() {
        assertEquals(-21, solution.reverse(-120));
    }

    @Test
    void overflowsReturnZero() {
        assertEquals(0, solution.reverse(1534236469));
        assertEquals(0, solution.reverse(-1563847412));
        assertEquals(0, solution.reverse(Integer.MAX_VALUE));
        assertEquals(0, solution.reverse(Integer.MIN_VALUE));
    }

    @Test
    void nearBoundaryStillValid() {
        assertEquals(2147483641, solution.reverse(1463847412));
        assertEquals(-2147483641, solution.reverse(-1463847412));
    }
}
