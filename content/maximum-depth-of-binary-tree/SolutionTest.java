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
    void example1_deepestPath() {
        assertEquals(3, solution.maxDepth(build(3, 9, 20, null, null, 15, 7)));
    }

    @Test
    void example2_onlyRightChild() {
        assertEquals(2, solution.maxDepth(build(1, null, 2)));
    }

    @Test
    void emptyTree_returnsZero() {
        assertEquals(0, solution.maxDepth(null));
    }

    @Test
    void singleNode_returnsOne() {
        assertEquals(1, solution.maxDepth(build(-100)));
    }

    @Test
    void skewedLeftChain_withDuplicatesAndNegatives() {
        assertEquals(4, solution.maxDepth(build(5, 4, null, 4, null, -2)));
    }

    @Test
    void deeperRightSubtree_withGaps() {
        assertEquals(4, solution.maxDepth(build(0, -1, 2, null, null, 3, null, 4)));
    }
}
