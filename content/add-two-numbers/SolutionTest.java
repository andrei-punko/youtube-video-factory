import java.util.Arrays;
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
    void example1_withCarry() {
        assertArrayEquals(new int[] {7, 0, 8},
            toArray(solution.addTwoNumbers(build(2, 4, 3), build(5, 6, 4))));
    }

    @Test
    void example2_zeros() {
        assertArrayEquals(new int[] {0},
            toArray(solution.addTwoNumbers(build(0), build(0))));
    }

    @Test
    void example3_extraDigit() {
        assertArrayEquals(new int[] {8, 9, 9, 9, 0, 0, 0, 1},
            toArray(solution.addTwoNumbers(build(9, 9, 9, 9, 9, 9, 9), build(9, 9, 9, 9))));
    }

    @Test
    void singleNodesWithCarry() {
        assertArrayEquals(new int[] {0, 1},
            toArray(solution.addTwoNumbers(build(5), build(5))));
    }

    @Test
    void secondListLonger() {
        assertArrayEquals(new int[] {0, 0, 0, 1},
            toArray(solution.addTwoNumbers(build(1), build(9, 9, 9))));
    }

    @Test
    void maxLengthAllNines() {
        int[] nines = new int[100];
        Arrays.fill(nines, 9);
        int[] expected = new int[101];
        expected[100] = 1;
        assertArrayEquals(expected,
            toArray(solution.addTwoNumbers(build(nines), build(1))));
    }
}
