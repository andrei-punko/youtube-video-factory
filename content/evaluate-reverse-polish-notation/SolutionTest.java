import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_additionAndMultiplication() {
        assertEquals(9, solution.evalRPN(new String[] {"2", "1", "+", "3", "*"}));
    }

    @Test
    void example2_divisionThenAddition() {
        assertEquals(6, solution.evalRPN(new String[] {"4", "13", "5", "/", "+"}));
    }

    @Test
    void example3_longExpression() {
        assertEquals(22, solution.evalRPN(new String[] {
            "10", "6", "9", "3", "+", "-11", "*", "/", "*", "17", "+", "5", "+"
        }));
    }

    @Test
    void singleOperand() {
        assertEquals(42, solution.evalRPN(new String[] {"42"}));
    }

    @Test
    void subtractionOrderMatters() {
        assertEquals(2, solution.evalRPN(new String[] {"5", "3", "-"}));
        assertEquals(-2, solution.evalRPN(new String[] {"3", "5", "-"}));
    }

    @Test
    void divisionTruncatesTowardZero() {
        assertEquals(-3, solution.evalRPN(new String[] {"-7", "2", "/"}));
        assertEquals(-3, solution.evalRPN(new String[] {"7", "-2", "/"}));
        assertEquals(0, solution.evalRPN(new String[] {"1", "2", "/"}));
    }

    @Test
    void negativeAndExtremeOperands() {
        assertEquals(12, solution.evalRPN(new String[] {"-3", "-4", "*"}));
        assertEquals(-40000, solution.evalRPN(new String[] {"200", "-200", "*"}));
    }
}
