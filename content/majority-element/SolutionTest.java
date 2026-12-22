import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1() {
        assertEquals(3, solution.majorityElement(new int[] {3, 2, 3}));
    }

    @Test
    void example2() {
        assertEquals(2, solution.majorityElement(new int[] {2, 2, 1, 1, 1, 2, 2}));
    }

    @Test
    void singleElement() {
        assertEquals(42, solution.majorityElement(new int[] {42}));
    }

    @Test
    void negativeValuesAndExtremes() {
        assertEquals(-1000000000,
            solution.majorityElement(new int[] {-1000000000, 1000000000, -1000000000}));
    }

    @Test
    void allElementsSame() {
        assertEquals(7, solution.majorityElement(new int[] {7, 7, 7, 7}));
    }

    @Test
    void majorityAfterCancellations() {
        assertEquals(5, solution.majorityElement(new int[] {6, 5, 6, 5, 5}));
    }
}
