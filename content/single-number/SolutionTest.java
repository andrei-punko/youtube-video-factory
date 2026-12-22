import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_pairAndSingle() {
        assertEquals(1, solution.singleNumber(new int[] {2, 2, 1}));
    }

    @Test
    void example2_mixedPairs() {
        assertEquals(4, solution.singleNumber(new int[] {4, 1, 2, 1, 2}));
    }

    @Test
    void example3_singleElement() {
        assertEquals(1, solution.singleNumber(new int[] {1}));
    }

    @Test
    void negativeValues() {
        assertEquals(-2, solution.singleNumber(new int[] {-3, -2, -3}));
    }

    @Test
    void nonAdjacentPairs_singleInMiddle() {
        assertEquals(4, solution.singleNumber(new int[] {7, 9, 7, 4, 9}));
    }

    @Test
    void boundaryValues() {
        assertEquals(30000, solution.singleNumber(new int[] {-30000, 30000, -30000}));
    }

    @Test
    void singleZero() {
        assertEquals(0, solution.singleNumber(new int[] {0, 7, 7}));
    }
}
