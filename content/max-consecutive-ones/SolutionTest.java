import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_multipleRuns() {
        assertEquals(3, solution.findMaxConsecutiveOnes(new int[] {1, 1, 0, 1, 1, 1}));
    }

    @Test
    void example2_twoPairs() {
        assertEquals(2, solution.findMaxConsecutiveOnes(new int[] {1, 0, 1, 1, 0, 1}));
    }

    @Test
    void singleOne() {
        assertEquals(1, solution.findMaxConsecutiveOnes(new int[] {1}));
    }

    @Test
    void singleZero() {
        assertEquals(0, solution.findMaxConsecutiveOnes(new int[] {0}));
    }

    @Test
    void allZeros() {
        assertEquals(0, solution.findMaxConsecutiveOnes(new int[] {0, 0, 0, 0, 0}));
    }

    @Test
    void allOnes() {
        assertEquals(5, solution.findMaxConsecutiveOnes(new int[] {1, 1, 1, 1, 1}));
    }
}
