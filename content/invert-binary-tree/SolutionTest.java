import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import java.util.ArrayList;
import java.util.LinkedList;
import java.util.List;
import java.util.Queue;

class SolutionTest {

    private final Solution solution = new Solution();

    private static Integer[] toArray(TreeNode root) {
        List<Integer> out = new ArrayList<>();
        if (root == null) {
            return out.toArray(new Integer[0]);
        }
        Queue<TreeNode> queue = new LinkedList<>();
        queue.add(root);
        while (!queue.isEmpty()) {
            TreeNode node = queue.poll();
            if (node == null) {
                out.add(null);
                continue;
            }
            out.add(node.val);
            queue.add(node.left);
            queue.add(node.right);
        }
        while (!out.isEmpty() && out.get(out.size() - 1) == null) {
            out.remove(out.size() - 1);
        }
        return out.toArray(new Integer[0]);
    }

    @Test
    void example1_fullTree() {
        TreeNode root = new TreeNode(4,
            new TreeNode(2, new TreeNode(1, null, null), new TreeNode(3, null, null)),
            new TreeNode(7, new TreeNode(6, null, null), new TreeNode(9, null, null)));
        TreeNode result = solution.invertTree(root);
        assertArrayEquals(new Integer[] {4, 7, 2, 9, 6, 3, 1}, toArray(result));
    }

    @Test
    void example2_threeNodes() {
        TreeNode root = new TreeNode(2,
            new TreeNode(1, null, null),
            new TreeNode(3, null, null));
        TreeNode result = solution.invertTree(root);
        assertArrayEquals(new Integer[] {2, 3, 1}, toArray(result));
    }

    @Test
    void example3_emptyTree() {
        assertNull(solution.invertTree(null));
    }

    @Test
    void singleNode_staysTheSame() {
        TreeNode result = solution.invertTree(new TreeNode(42, null, null));
        assertArrayEquals(new Integer[] {42}, toArray(result));
    }

    @Test
    void asymmetricTreeWithMissingChildren() {
        TreeNode root = new TreeNode(1,
            new TreeNode(2, null, new TreeNode(4, null, null)),
            new TreeNode(3, null, null));
        TreeNode result = solution.invertTree(root);
        assertArrayEquals(new Integer[] {1, 3, 2, null, null, 4}, toArray(result));
    }

    @Test
    void skewedLeftChain_negativeAndDuplicateValues() {
        TreeNode root = new TreeNode(-1,
            new TreeNode(-2, new TreeNode(-2, null, null), null),
            null);
        TreeNode result = solution.invertTree(root);
        assertArrayEquals(new Integer[] {-1, null, -2, null, -2}, toArray(result));
    }
}
