import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1() {
        assertArrayEquals(new int[] {0, 1},
            solution.twoSum(new int[] {2, 7, 11, 15}, 9));
    }

    @Test
    void example2() {
        assertArrayEquals(new int[] {1, 2},
            solution.twoSum(new int[] {3, 2, 4}, 6));
    }

    @Test
    void example3_sameValues() {
        assertArrayEquals(new int[] {0, 1},
            solution.twoSum(new int[] {3, 3}, 6));
    }

    @Test
    void negativeNumbers() {
        assertArrayEquals(new int[] {0, 2},
            solution.twoSum(new int[] {-3, 4, 3, 0}, 0));
    }

    @Test
    void answerAtTheEnd() {
        assertArrayEquals(new int[] {2, 3},
            solution.twoSum(new int[] {1, 5, 9, 12}, 21));
    }

    @Test
    void noSolutionThrows() {
        assertThrows(IllegalArgumentException.class,
            () -> solution.twoSum(new int[] {1, 2, 3}, 100));
    }
}
