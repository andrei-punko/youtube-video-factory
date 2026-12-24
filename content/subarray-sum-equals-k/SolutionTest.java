import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_threeOnes() {
        assertEquals(2, solution.subarraySum(new int[] {1, 1, 1}, 2));
    }

    @Test
    void example2_prefixAndElement() {
        assertEquals(2, solution.subarraySum(new int[] {1, 2, 3}, 3));
    }

    @Test
    void singleElementMatches() {
        assertEquals(1, solution.subarraySum(new int[] {5}, 5));
    }

    @Test
    void noSubarrayMatches() {
        assertEquals(0, solution.subarraySum(new int[] {1, 2, 3}, 7));
    }

    @Test
    void zerosGiveAllSubarrays() {
        assertEquals(6, solution.subarraySum(new int[] {0, 0, 0}, 0));
    }

    @Test
    void negativeNumbersAndZero() {
        assertEquals(3, solution.subarraySum(new int[] {1, -1, 0}, 0));
    }

    @Test
    void negativeK() {
        assertEquals(2, solution.subarraySum(new int[] {2, -3, 1, -2}, -1));
    }

    @Test
    void maxLengthExtremeValues() {
        int[] nums = new int[20_000];
        java.util.Arrays.fill(nums, 1000);
        assertEquals(20_000, solution.subarraySum(nums, 1000));
    }
}
