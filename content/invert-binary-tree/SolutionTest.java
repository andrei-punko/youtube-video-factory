import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import java.util.ArrayList;
import java.util.LinkedList;
import java.util.List;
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
        TreeNode result = solution.invertTree(build(4, 2, 7, 1, 3, 6, 9));
        assertArrayEquals(new Integer[] {4, 7, 2, 9, 6, 3, 1}, toArray(result));
    }

    @Test
    void example2_threeNodes() {
        TreeNode result = solution.invertTree(build(2, 1, 3));
        assertArrayEquals(new Integer[] {2, 3, 1}, toArray(result));
    }

    @Test
    void example3_emptyTree() {
        assertNull(solution.invertTree(null));
    }

    @Test
    void singleNode_staysTheSame() {
        TreeNode result = solution.invertTree(build(42));
        assertArrayEquals(new Integer[] {42}, toArray(result));
    }

    @Test
    void asymmetricTreeWithMissingChildren() {
        TreeNode result = solution.invertTree(build(1, 2, 3, null, 4));
        assertArrayEquals(new Integer[] {1, 3, 2, null, null, 4}, toArray(result));
    }

    @Test
    void skewedLeftChain_negativeAndDuplicateValues() {
        TreeNode result = solution.invertTree(build(-1, -2, null, -2));
        assertArrayEquals(new Integer[] {-1, null, -2, null, -2}, toArray(result));
    }
}
