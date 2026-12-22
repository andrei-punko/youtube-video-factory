import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    private static ListNode build(int... values) {
        ListNode dummy = new ListNode(0);
        ListNode tail = dummy;
        for (int v : values) {
            tail.next = new ListNode(v);
            tail = tail.next;
        }
        return dummy.next;
    }

    private static int[] toArray(ListNode head) {
        int size = 0;
        for (ListNode cur = head; cur != null; cur = cur.next) {
            size++;
        }
        int[] result = new int[size];
        int i = 0;
        for (ListNode cur = head; cur != null; cur = cur.next) {
            result[i++] = cur.val;
        }
        return result;
    }

    @Test
    void example1_fiveNodes() {
        assertArrayEquals(new int[] {5, 4, 3, 2, 1},
            toArray(solution.reverseList(build(1, 2, 3, 4, 5))));
    }

    @Test
    void example2_twoNodes() {
        assertArrayEquals(new int[] {2, 1},
            toArray(solution.reverseList(build(1, 2))));
    }

    @Test
    void example3_emptyList() {
        assertNull(solution.reverseList(null));
    }

    @Test
    void singleNode() {
        assertArrayEquals(new int[] {7},
            toArray(solution.reverseList(build(7))));
    }

    @Test
    void duplicatesAndNegatives() {
        assertArrayEquals(new int[] {5000, -5000, 0, -5000},
            toArray(solution.reverseList(build(-5000, 0, -5000, 5000))));
    }
}
