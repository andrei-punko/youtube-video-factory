import java.util.ArrayDeque;
import java.util.Deque;

class Solution {
    public boolean isValid(String s) {
        Deque<Character> stack = new ArrayDeque<>();
        for (char c : s.toCharArray()) {
            int idx = "()[]{}".indexOf(c);
            if (idx < 0) {
                throw new IllegalArgumentException("Unexpected character: " + c);
            }
            if (idx % 2 == 0) {
                stack.push(c);
            } else if (stack.isEmpty() || stack.pop() != "()[]{}".charAt(idx - 1)) {
                return false;
            }
        }
        return stack.isEmpty();
    }
}
