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
    void example1_interleaved() {
        assertArrayEquals(new int[] {1, 1, 2, 3, 4, 4},
            toArray(solution.mergeTwoLists(build(1, 2, 4), build(1, 3, 4))));
    }

    @Test
    void example2_bothEmpty() {
        assertNull(solution.mergeTwoLists(null, null));
    }

    @Test
    void example3_firstEmpty() {
        assertArrayEquals(new int[] {0},
            toArray(solution.mergeTwoLists(null, build(0))));
    }

    @Test
    void secondListEmpty() {
        assertArrayEquals(new int[] {1, 2},
            toArray(solution.mergeTwoLists(build(1, 2), null)));
    }

    @Test
    void duplicatesAndNegatives() {
        assertArrayEquals(new int[] {-5, -5, -1, 0, 0, 3},
            toArray(solution.mergeTwoLists(build(-5, -1, 0), build(-5, 0, 3))));
    }

    @Test
    void oneListExhaustedEarly() {
        assertArrayEquals(new int[] {1, 2, 3, 4, 5, 6, 7},
            toArray(solution.mergeTwoLists(build(1, 2, 3), build(4, 5, 6, 7))));
    }
}
