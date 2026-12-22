import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_found() {
        assertEquals(2, solution.searchInsert(new int[] {1, 3, 5, 6}, 5));
    }

    @Test
    void example2_insertInMiddle() {
        assertEquals(1, solution.searchInsert(new int[] {1, 3, 5, 6}, 2));
    }

    @Test
    void example3_insertAtEnd() {
        assertEquals(4, solution.searchInsert(new int[] {1, 3, 5, 6}, 7));
    }

    @Test
    void insertAtBeginning() {
        assertEquals(0, solution.searchInsert(new int[] {1, 3, 5, 6}, 0));
    }

    @Test
    void singleElement_found() {
        assertEquals(0, solution.searchInsert(new int[] {1}, 1));
    }

    @Test
    void singleElement_insertAround() {
        assertEquals(0, solution.searchInsert(new int[] {1}, 0));
        assertEquals(1, solution.searchInsert(new int[] {1}, 2));
    }

    @Test
    void negativeValues() {
        assertEquals(1, solution.searchInsert(new int[] {-5, -2, 0, 3}, -3));
    }

    @Test
    void extremeBounds() {
        assertEquals(0, solution.searchInsert(new int[] {-10000, 10000}, -10000));
        assertEquals(1, solution.searchInsert(new int[] {-10000, 10000}, 10000));
    }
}
