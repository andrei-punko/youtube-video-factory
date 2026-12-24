import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import java.util.LinkedList;
import java.util.Queue;

class SolutionTest {

    private final Solution solution = new Solution();

    private static TreeNode build(Integer... values) {
        if (values.length == 0 || values[0] == null) {
            return null;
        }
        TreeNode root = new TreeNode(values[0]);
        Queue<TreeNode> queue = new LinkedList<>();
        queue.add(root);
        int i = 1;
        while (i < values.length && !queue.isEmpty()) {
            TreeNode cur = queue.poll();
            if (i < values.length) {
                Integer left = values[i++];
                if (left != null) {
                    cur.left = new TreeNode(left);
                    queue.add(cur.left);
                }
            }
            if (i < values.length) {
                Integer right = values[i++];
                if (right != null) {
                    cur.right = new TreeNode(right);
                    queue.add(cur.right);
                }
            }
        }
        return root;
    }

    @Test
    void example1_pathThroughRoot() {
        assertEquals(6, solution.maxPathSum(build(1, 2, 3)));
    }

    @Test
    void example2_bestPathBelowRoot() {
        assertEquals(42, solution.maxPathSum(build(-10, 9, 20, null, null, 15, 7)));
    }

    @Test
    void singleNegativeNode() {
        assertEquals(-3, solution.maxPathSum(build(-3)));
    }

    @Test
    void allNegativeNodes() {
        assertEquals(-2, solution.maxPathSum(build(-10, -2, -3)));
    }

    @Test
    void negativeBranchesAreSkipped() {
        assertEquals(12, solution.maxPathSum(build(5, -10, 7)));
    }

    @Test
    void duplicateValues() {
        assertEquals(4, solution.maxPathSum(build(1, 1, 1, 1)));
    }

    @Test
    void classicTree_combinesBothSubtrees() {
        assertEquals(48, solution.maxPathSum(build(5, 4, 8, 11, null, 13, 4, 7, 2, null, null, null, 1)));
    }
}
