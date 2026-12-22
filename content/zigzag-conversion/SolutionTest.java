import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_threeRows() {
        assertEquals("PAHNAPLSIIGYIR", solution.convert("PAYPALISHIRING", 3));
    }

    @Test
    void example2_fourRows() {
        assertEquals("PINALSIGYAHRPI", solution.convert("PAYPALISHIRING", 4));
    }

    @Test
    void example3_singleCharacter() {
        assertEquals("A", solution.convert("A", 1));
    }

    @Test
    void singleRowReturnsInput() {
        assertEquals("ABCDEF", solution.convert("ABCDEF", 1));
    }

    @Test
    void rowsAtLeastLengthReturnsInput() {
        assertEquals("ABC", solution.convert("ABC", 5));
    }

    @Test
    void twoRowsAlternate() {
        assertEquals("ACEBDF", solution.convert("ABCDEF", 2));
    }

    @Test
    void punctuationAndLowercase() {
        assertEquals("abc,.", solution.convert("a,b.c", 2));
    }

    @Test
    void emptyString() {
        assertEquals("", solution.convert("", 3));
    }
}
