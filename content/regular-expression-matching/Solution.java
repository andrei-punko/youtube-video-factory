class Solution {
    public boolean isMatch(String s, String p) {
        int m = s.length();
        int n = p.length();
        boolean[] dp = new boolean[n + 1];
        dp[0] = true;
        for (int j = 1; j <= n; j++) {
            if (p.charAt(j - 1) == '*') {
                dp[j] = dp[j - 2];
            }
        }
        for (int i = 1; i <= m; i++) {
            boolean prev = dp[0];
            dp[0] = false;
            for (int j = 1; j <= n; j++) {
                boolean old = dp[j];
                char pc = p.charAt(j - 1);
                if (pc == '*') {
                    char before = p.charAt(j - 2);
                    boolean matches = before == '.' || before == s.charAt(i - 1);
                    dp[j] = dp[j - 2] || (matches && (dp[j] || prev));
                } else {
                    boolean matches = pc == '.' || pc == s.charAt(i - 1);
                    dp[j] = matches && prev;
                }
                prev = old;
            }
        }
        return dp[n];
    }
}
