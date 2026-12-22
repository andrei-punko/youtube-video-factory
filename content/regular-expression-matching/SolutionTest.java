import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1() {
        assertFalse(solution.isMatch("aa", "a"));
    }

    @Test
    void example2() {
        assertTrue(solution.isMatch("aa", "a*"));
    }

    @Test
    void example3() {
        assertTrue(solution.isMatch("ab", ".*"));
    }

    @Test
    void singleCharacter() {
        assertTrue(solution.isMatch("a", "a"));
        assertFalse(solution.isMatch("a", "b"));
    }

    @Test
    void emptyStringWithStar() {
        assertTrue(solution.isMatch("", "a*"));
        assertFalse(solution.isMatch("", "."));
    }

    @Test
    void starMatchesZeroTimes() {
        assertTrue(solution.isMatch("aab", "c*a*b"));
    }

    @Test
    void starFollowedBySameCharacter() {
        assertTrue(solution.isMatch("aaa", "a*a"));
    }

    @Test
    void dotStarCannotCoverMissingTail() {
        assertFalse(solution.isMatch("ab", ".*c"));
    }

    @Test
    void longPatternWithBacktracking() {
        assertFalse(solution.isMatch("mississippi", "mis*is*p*."));
    }
}
