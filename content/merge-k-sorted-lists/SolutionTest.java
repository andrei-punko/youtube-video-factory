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
    void example1_threeLists() {
        ListNode[] lists = {
            build(1, 4, 5),
            build(1, 3, 4),
            build(2, 6)
        };
        assertArrayEquals(new int[] {1, 1, 2, 3, 4, 4, 5, 6},
            toArray(solution.mergeKLists(lists)));
    }

    @Test
    void example2_emptyArray() {
        assertNull(solution.mergeKLists(new ListNode[0]));
    }

    @Test
    void example3_singleEmptyList() {
        assertNull(solution.mergeKLists(new ListNode[] { null }));
    }

    @Test
    void singleListReturned() {
        ListNode[] lists = { build(1, 2, 3, 4, 5) };
        assertArrayEquals(new int[] {1, 2, 3, 4, 5},
            toArray(solution.mergeKLists(lists)));
    }

    @Test
    void allListsEmpty() {
        ListNode[] lists = { null, null, null };
        assertNull(solution.mergeKLists(lists));
    }

    @Test
    void negativesAndDuplicates() {
        ListNode[] lists = {
            build(-5, -1),
            build(-5, 0, 0),
            build(-1, 3)
        };
        assertArrayEquals(new int[] {-5, -5, -1, -1, 0, 0, 3},
            toArray(solution.mergeKLists(lists)));
    }

    @Test
    void emptyListsBetweenNonEmpty() {
        ListNode[] lists = {
            null,
            build(2, 5),
            null,
            build(1, 3, 4)
        };
        assertArrayEquals(new int[] {1, 2, 3, 4, 5},
            toArray(solution.mergeKLists(lists)));
    }

    @Test
    void fiveListsWithExtremes() {
        ListNode[] lists = {
            build(10000),
            build(-10000, 0),
            build(0),
            build(10000),
            build(-10000)
        };
        assertArrayEquals(new int[] {-10000, -10000, 0, 0, 10000, 10000},
            toArray(solution.mergeKLists(lists)));
    }
}
