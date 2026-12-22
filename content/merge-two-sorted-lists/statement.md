# 21. Merge Two Sorted Lists

**Difficulty:** Easy  
**Tags:** Linked List, Recursion  
**LeetCode:** https://leetcode.com/problems/merge-two-sorted-lists/

You are given the heads of two sorted linked lists `list1` and `list2`.

Merge the two lists into one **sorted** list. The merged list must contain all the original nodes, with their links rearranged so that the values are in non-decreasing order.

Return *the head of the merged linked list*.

Example 1:**

```

**Input:** list1 = [1,2,4], list2 = [1,3,4]
**Output:** [1,1,2,3,4,4]

```

Example 2:**

```

**Input:** list1 = [], list2 = []
**Output:** []

```

Example 3:**

```

**Input:** list1 = [], list2 = [0]
**Output:** [0]

```

**Constraints:**

- The number of nodes in both lists is in the range `[0, 50]`.

- `-100 <= Node.val <= 100`

- Both `list1` and `list2` are sorted in **non-decreasing** order.

## Java signature

```java
/**
 * Definition for singly-linked list.
 * public class ListNode {
 *     int val;
 *     ListNode next;
 *     ListNode() {}
 *     ListNode(int val) { this.val = val; }
 *     ListNode(int val, ListNode next) { this.val = val; this.next = next; }
 * }
 */
class Solution {
    public ListNode mergeTwoLists(ListNode list1, ListNode list2) {
        
    }
}
```

## Examples (raw testcases)

```
[1,2,4]
[1,3,4]
[]
[]
[]
[0]
```
