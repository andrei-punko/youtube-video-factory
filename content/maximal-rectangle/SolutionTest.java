import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1() {
        char[][] matrix = {
            {'1','0','1','0','0'},
            {'1','0','1','1','1'},
            {'1','1','1','1','1'},
            {'1','0','0','1','0'}
        };
        assertEquals(6, solution.maximalRectangle(matrix));
    }

    @Test
    void example2_allZero() {
        assertEquals(0, solution.maximalRectangle(new char[][] {{'0'}}));
    }

    @Test
    void example3_singleOne() {
        assertEquals(1, solution.maximalRectangle(new char[][] {{'1'}}));
    }

    @Test
    void allOnes() {
        char[][] matrix = {
            {'1','1','1'},
            {'1','1','1'},
            {'1','1','1'}
        };
        assertEquals(9, solution.maximalRectangle(matrix));
    }

    @Test
    void singleRow() {
        char[][] matrix = {{'1','0','1','1','0','1'}};
        assertEquals(2, solution.maximalRectangle(matrix));
    }

    @Test
    void singleColumn() {
        char[][] matrix = {{'1'},{'1'},{'1'}};
        assertEquals(3, solution.maximalRectangle(matrix));
    }

    @Test
    void rectangleAcrossRows() {
        char[][] matrix = {
            {'1','1','0'},
            {'1','1','1'}
        };
        assertEquals(4, solution.maximalRectangle(matrix));
    }

    @Test
    void isolatedOnes() {
        char[][] matrix = {
            {'1','0','1'},
            {'0','1','0'},
            {'1','0','1'}
        };
        assertEquals(1, solution.maximalRectangle(matrix));
    }

    @Test
    void maximumGrid() {
        char[][] matrix = new char[200][200];
        for (char[] row : matrix) {
            java.util.Arrays.fill(row, '1');
        }
        assertEquals(40000, solution.maximalRectangle(matrix));
    }
}
