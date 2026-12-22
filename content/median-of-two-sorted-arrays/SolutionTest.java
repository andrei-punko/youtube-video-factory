import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1() {
        assertEquals(2.0, solution.findMedianSortedArrays(new int[] {1, 3}, new int[] {2}), 1e-9);
    }

    @Test
    void example2() {
        assertEquals(2.5, solution.findMedianSortedArrays(new int[] {1, 2}, new int[] {3, 4}), 1e-9);
    }

    @Test
    void oneArrayEmpty() {
        assertEquals(2.0, solution.findMedianSortedArrays(new int[] {}, new int[] {2}), 1e-9);
        assertEquals(2.0, solution.findMedianSortedArrays(new int[] {2}, new int[] {}), 1e-9);
    }

    @Test
    void singleElementInEach() {
        assertEquals(1.5, solution.findMedianSortedArrays(new int[] {1}, new int[] {2}), 1e-9);
    }

    @Test
    void firstArrayLonger() {
        assertEquals(6.5,
            solution.findMedianSortedArrays(new int[] {1, 3, 8, 9, 15, 20}, new int[] {2, 5}), 1e-9);
    }

    @Test
    void duplicates() {
        assertEquals(2.0, solution.findMedianSortedArrays(new int[] {1, 2, 2}, new int[] {2, 3}), 1e-9);
    }

    @Test
    void negativeValues() {
        assertEquals(-37.5,
            solution.findMedianSortedArrays(new int[] {-100, -50, 0}, new int[] {-25}), 1e-9);
    }

    @Test
    void largeValuesDoNotOverflow() {
        assertEquals(1000000.0,
            solution.findMedianSortedArrays(new int[] {-1000000, 1000000}, new int[] {1000000}), 1e-9);
        assertEquals(2147483647.0,
            solution.findMedianSortedArrays(new int[] {Integer.MAX_VALUE}, new int[] {Integer.MAX_VALUE}), 1e-9);
    }

    @Test
    void walkthroughCase() {
        assertEquals(8.5,
            solution.findMedianSortedArrays(new int[] {1, 3, 8, 9, 15}, new int[] {2, 5, 10, 11, 12}), 1e-9);
    }
}
