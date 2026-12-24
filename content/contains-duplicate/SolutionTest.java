import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_duplicateAtEnds() {
        assertTrue(solution.containsDuplicate(new int[] {1, 2, 3, 1}));
    }

    @Test
    void example2_allDistinct() {
        assertFalse(solution.containsDuplicate(new int[] {1, 2, 3, 4}));
    }

    @Test
    void example3_manyDuplicates() {
        assertTrue(solution.containsDuplicate(new int[] {1, 1, 1, 3, 3, 4, 3, 2, 4, 2}));
    }

    @Test
    void singleElement() {
        assertFalse(solution.containsDuplicate(new int[] {42}));
    }

    @Test
    void negativeDuplicate() {
        assertTrue(solution.containsDuplicate(new int[] {-5, 3, -5, 8}));
    }

    @Test
    void extremesDistinct() {
        assertFalse(solution.containsDuplicate(
            new int[] {-1000000000, 0, 1000000000}));
    }

    @Test
    void adjacentDuplicates() {
        assertTrue(solution.containsDuplicate(new int[] {7, 7}));
    }

    @Test
    void duplicateAtLargeArrayEnd() {
        int[] nums = new int[100_000];
        for (int i = 0; i < nums.length - 1; i++) {
            nums[i] = i;
        }
        nums[nums.length - 1] = 0;
        assertTrue(solution.containsDuplicate(nums));
    }
}
