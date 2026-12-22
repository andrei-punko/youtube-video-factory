import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SolutionTest {

    private final Solution solution = new Solution();

    @Test
    void example1_bestBuyAndSell() {
        assertEquals(5, solution.maxProfit(new int[] {7, 1, 5, 3, 6, 4}));
    }

    @Test
    void example2_pricesOnlyFall() {
        assertEquals(0, solution.maxProfit(new int[] {7, 6, 4, 3, 1}));
    }

    @Test
    void singleDayNoTransaction() {
        assertEquals(0, solution.maxProfit(new int[] {5}));
    }

    @Test
    void strictlyIncreasingPrices() {
        assertEquals(4, solution.maxProfit(new int[] {1, 2, 3, 4, 5}));
    }

    @Test
    void equalPricesNoProfit() {
        assertEquals(0, solution.maxProfit(new int[] {3, 3, 3, 3}));
    }

    @Test
    void minAndMaxPriceBounds() {
        assertEquals(10000, solution.maxProfit(new int[] {10000, 0, 10000}));
    }
}
