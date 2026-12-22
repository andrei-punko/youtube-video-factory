class Solution {
    public int islandPerimeter(int[][] grid) {
        if (grid == null || grid.length == 0 || grid[0].length == 0) {
            throw new IllegalArgumentException("Grid must not be empty");
        }

        int rows = grid.length;
        int cols = grid[0].length;
        int perimeter = 0;

        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (grid[r][c] == 0) {
                    continue;
                }
                perimeter += 4;
                if (r > 0 && grid[r - 1][c] == 1) {
                    perimeter -= 2;
                }
                if (c > 0 && grid[r][c - 1] == 1) {
                    perimeter -= 2;
                }
            }
        }

        return perimeter;
    }
}
