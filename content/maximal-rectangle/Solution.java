import java.util.ArrayDeque;
import java.util.Deque;

class Solution {
    public int maximalRectangle(char[][] matrix) {
        int cols = matrix[0].length;
        int[] heights = new int[cols];
        int best = 0;

        for (char[] row : matrix) {
            for (int j = 0; j < cols; j++) {
                heights[j] = row[j] == '1' ? heights[j] + 1 : 0;
            }
            best = Math.max(best, largestRectangle(heights));
        }

        return best;
    }

    private int largestRectangle(int[] heights) {
        int cols = heights.length;
        int area = 0;
        Deque<Integer> stack = new ArrayDeque<>();

        for (int j = 0; j <= cols; j++) {
            int current = j == cols ? 0 : heights[j];

            while (!stack.isEmpty() && heights[stack.peek()] > current) {
                int height = heights[stack.pop()];
                int left = stack.isEmpty() ? 0 : stack.peek() + 1;
                area = Math.max(area, height * (j - left));
            }

            if (j < cols) {
                stack.push(j);
            }
        }

        return area;
    }
}
