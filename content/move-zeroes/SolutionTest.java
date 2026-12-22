import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_zeroesInTheMiddle() {
        int[] nums = {0, 1, 0, 3, 12};
        solution.moveZeroes(nums);
        assertArrayEquals(new int[] {1, 3, 12, 0, 0}, nums);
    }

    @Test
    void example2_singleZero() {
        int[] nums = {0};
        solution.moveZeroes(nums);
        assertArrayEquals(new int[] {0}, nums);
    }

    @Test
    void singleNonZero() {
        int[] nums = {7};
        solution.moveZeroes(nums);
        assertArrayEquals(new int[] {7}, nums);
    }

    @Test
    void allZeroes() {
        int[] nums = {0, 0, 0};
        solution.moveZeroes(nums);
        assertArrayEquals(new int[] {0, 0, 0}, nums);
    }

    @Test
    void negativesAndSeveralZeroes() {
        int[] nums = {-1, 0, -2, 0, 3};
        solution.moveZeroes(nums);
        assertArrayEquals(new int[] {-1, -2, 3, 0, 0}, nums);
    }

    @Test
    void extremeValuesPreserveOrder() {
        int[] nums = {-2147483648, 0, 2147483647};
        solution.moveZeroes(nums);
        assertArrayEquals(new int[] {-2147483648, 2147483647, 0}, nums);
    }
}
