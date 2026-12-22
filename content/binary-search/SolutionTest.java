import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_found() {
        assertEquals(4, solution.search(new int[] {-1, 0, 3, 5, 9, 12}, 9));
    }

    @Test
    void example2_notFound() {
        assertEquals(-1, solution.search(new int[] {-1, 0, 3, 5, 9, 12}, 2));
    }

    @Test
    void targetAtFirstIndex() {
        assertEquals(0, solution.search(new int[] {-1, 0, 3, 5, 9, 12}, -1));
    }

    @Test
    void targetAtLastIndex() {
        assertEquals(5, solution.search(new int[] {1, 2, 3, 4, 5, 6}, 6));
    }

    @Test
    void singleElementFound() {
        assertEquals(0, solution.search(new int[] {7}, 7));
    }

    @Test
    void singleElementNotFound() {
        assertEquals(-1, solution.search(new int[] {7}, 3));
    }

    @Test
    void extremeValueBounds() {
        assertEquals(0, solution.search(new int[] {-9999, 0, 9999}, -9999));
        assertEquals(2, solution.search(new int[] {-9999, 0, 9999}, 9999));
    }
}
