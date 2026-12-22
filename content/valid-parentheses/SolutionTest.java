import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1And2_simplePairs() {
        assertTrue(solution.isValid("()"));
        assertTrue(solution.isValid("()[]{}"));
    }

    @Test
    void example3_wrongType() {
        assertFalse(solution.isValid("(]"));
    }

    @Test
    void example4_nested() {
        assertTrue(solution.isValid("([])"));
    }

    @Test
    void example5_wrongOrder() {
        assertFalse(solution.isValid("([)]"));
    }

    @Test
    void unclosedAndStrayClosing() {
        assertFalse(solution.isValid("([{"));
        assertFalse(solution.isValid(")("));
    }

    @Test
    void invalidCharacterThrows() {
        assertThrows(IllegalArgumentException.class,
            () -> solution.isValid("(a)"));
    }
}
