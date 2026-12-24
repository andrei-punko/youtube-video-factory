import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_largeGrid() {
        int[][] grid = {
            {0, 1, 0, 0},
            {1, 1, 1, 0},
            {0, 1, 0, 0},
            {1, 1, 0, 0}
        };
        assertEquals(16, solution.islandPerimeter(grid));
    }

    @Test
    void example2_singleCell() {
        assertEquals(4, solution.islandPerimeter(new int[][] {{1}}));
    }

    @Test
    void example3_singleRow() {
        assertEquals(4, solution.islandPerimeter(new int[][] {{1, 0}}));
    }

    @Test
    void singleColumn() {
        int[][] grid = {
            {1},
            {1},
            {1}
        };
        assertEquals(8, solution.islandPerimeter(grid));
    }

    @Test
    void square2x2() {
        assertEquals(8, solution.islandPerimeter(new int[][] {{1, 1}, {1, 1}}));
    }

    @Test
    void full3x3Grid() {
        int[][] grid = {
            {1, 1, 1},
            {1, 1, 1},
            {1, 1, 1}
        };
        assertEquals(12, solution.islandPerimeter(grid));
    }

    @Test
    void invalidGridThrows() {
        assertThrows(IllegalArgumentException.class,
            () -> solution.islandPerimeter(null));
        assertThrows(IllegalArgumentException.class,
            () -> solution.islandPerimeter(new int[][] {}));
        assertThrows(IllegalArgumentException.class,
            () -> solution.islandPerimeter(new int[][] {{}}));
    }
}
