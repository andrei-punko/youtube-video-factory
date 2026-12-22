import org.junit.jupiter.api.Test;
import java.util.Arrays;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    private void assertUniquePrefix(int[] nums, int expectedK, int... expectedValues) {
        int k = solution.removeDuplicates(nums);
        assertEquals(expectedK, k);
        assertArrayEquals(expectedValues, Arrays.copyOf(nums, k));
    }

    @Test
    void example1_basicDuplicates() {
        assertUniquePrefix(new int[] {1, 1, 2}, 2, 1, 2);
    }

    @Test
    void example2_manyGroups() {
        assertUniquePrefix(new int[] {0, 0, 1, 1, 1, 2, 2, 3, 3, 4}, 5, 0, 1, 2, 3, 4);
    }

    @Test
    void singleElement() {
        assertUniquePrefix(new int[] {7}, 1, 7);
    }

    @Test
    void allElementsEqual() {
        assertUniquePrefix(new int[] {5, 5, 5, 5}, 1, 5);
    }

    @Test
    void alreadyUnique() {
        assertUniquePrefix(new int[] {1, 2, 3}, 3, 1, 2, 3);
    }

    @Test
    void negativeValuesAndBounds() {
        assertUniquePrefix(new int[] {-100, -100, -1, 0, 0, 100, 100}, 4, -100, -1, 0, 100);
    }

    @Test
    void emptyArrayReturnsZero() {
        assertUniquePrefix(new int[] {}, 0);
    }
}
