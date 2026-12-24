import java.util.HashMap;
import java.util.Map;

class Solution {
    public String minWindow(String s, String t) {
        Map<Character, Integer> need = new HashMap<>();
        for (char c : t.toCharArray()) {
            need.merge(c, 1, Integer::sum);
        }
        int missing = t.length();
        int left = 0;
        int bestLeft = 0;
        int bestLen = Integer.MAX_VALUE;

        for (int right = 0; right < s.length(); right++) {
            char c = s.charAt(right);
            Integer remaining = need.get(c);
            if (remaining != null) {
                if (remaining > 0) {
                    missing--;
                }
                need.put(c, remaining - 1);
            }

            while (missing == 0) {
                if (right - left + 1 < bestLen) {
                    bestLen = right - left + 1;
                    bestLeft = left;
                }
                char l = s.charAt(left);
                Integer leftRemaining = need.get(l);
                if (leftRemaining != null) {
                    if (leftRemaining >= 0) {
                        missing++;
                    }
                    need.put(l, leftRemaining + 1);
                }
                left++;
            }
        }

        return bestLen == Integer.MAX_VALUE ? "" : s.substring(bestLeft, bestLeft + bestLen);
    }
}
