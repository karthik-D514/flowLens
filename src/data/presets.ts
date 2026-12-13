import type { CodeLanguage, NetDiagram } from '../types';

export interface CodePreset {
  id: string;
  language: CodeLanguage;
  title: string;
  description: string;
  code: string;
}

export const CODE_PRESETS: CodePreset[] = [
  {
    id: 'py-linked-list',
    language: 'python',
    title: 'Linked List Reversal (Pointers)',
    description: 'Watch ListNode .next pointers rewire in the heap step-by-step.',
    code: `class ListNode:
    def __init__(self, val, nxt=None):
        self.val = val
        self.next = nxt

def reverse_list(head):
    prev = None
    curr = head
    while curr is not None:
        nxt = curr.next
        curr.next = prev
        prev = curr
        curr = nxt
    return prev

head = ListNode(10, ListNode(20, ListNode(30)))
new_head = reverse_list(head)
print("Reversed head:", new_head.val, "->", new_head.next.val)`,
  },
  {
    id: 'py-binary-search',
    language: 'python',
    title: 'Binary Search (Index Pins)',
    description: 'Watch low, mid, and high index pins converge on the array.',
    code: `def binary_search(nums, target):
    low = 0
    high = len(nums) - 1
    while low <= high:
        mid = (low + high) // 2
        guess = nums[mid]
        if guess == target:
            return mid
        elif guess < target:
            low = mid + 1
        else:
            high = mid - 1
    return -1

arr = [3, 8, 12, 19, 25, 31, 42]
idx = binary_search(arr, 25)
print(f"Found 25 at index {idx}")`,
  },
  {
    id: 'py-binary-tree',
    language: 'python',
    title: 'Binary Tree DFS',
    description: 'Auto-renders TreeNode left/right hierarchy and tracks active recursion node.',
    code: `class TreeNode:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right

def sum_tree(node):
    if node is None:
        return 0
    left_sum = sum_tree(node.left)
    right_sum = sum_tree(node.right)
    return node.val + left_sum + right_sum

root = TreeNode(10, TreeNode(5, TreeNode(2), TreeNode(7)), TreeNode(15, None, TreeNode(20)))
total = sum_tree(root)
print("Tree sum:", total)`,
  },
  {
    id: 'py-graph-bfs',
    language: 'python',
    title: 'Graph BFS Traversal',
    description: 'Auto-renders adjacency-list graph with visited and active nodes.',
    code: `graph = {
    "A": ["B", "C"],
    "B": ["D", "E"],
    "C": ["F"],
    "D": [],
    "E": ["F"],
    "F": []
}

visited = []
queue = ["A"]
while queue:
    curr = queue.pop(0)
    if curr not in visited:
        visited.append(curr)
        for nxt in graph[curr]:
            if nxt not in visited:
                queue.append(nxt)

print("BFS order:", visited)`,
  },
  {
    id: 'py-dp-matrix',
    language: 'python',
    title: '2D DP Grid (Unique Paths)',
    description: 'Watch a 2D dynamic programming matrix fill cell-by-cell.',
    code: `rows, cols = 3, 4
dp = [[1] * cols for _ in range(rows)]

for r in range(1, rows):
    for c in range(1, cols):
        dp[r][c] = dp[r - 1][c] + dp[r][c - 1]

print("Paths to bottom-right:", dp[rows - 1][cols - 1])`,
  },
  {
    id: 'py-aliasing',
    language: 'python',
    title: 'Aliasing vs Shallow Copy',
    description: 'See two variables share the exact same heap list vs a cloned copy.',
    code: `a = [1, 2, 3]
b = a
c = a[:]

b.append(99)
c[0] = 777

print("a:", a)
print("b:", b)
print("c:", c)`,
  },
  {
    id: 'py-recursion-fib',
    language: 'python',
    title: 'Memoized Fibonacci',
    description: 'Visualize recursive call stack frames and memo dictionary updates.',
    code: `memo = {}

def fib(n):
    if n in memo:
        return memo[n]
    if n <= 1:
        return n
    res = fib(n - 1) + fib(n - 2)
    memo[n] = res
    return res

answer = fib(5)
print("fib(5) =", answer)`,
  },
  {
    id: 'js-linked-list',
    language: 'javascript',
    title: 'Linked List (class ListNode)',
    description: 'Watch class instances and .next pointer arrows mutate in the heap.',
    code: `class ListNode {
  constructor(val, next = null) {
    this.val = val;
    this.next = next;
  }
}

function reverse(head) {
  let prev = null;
  let curr = head;
  while (curr !== null) {
    const nxt = curr.next;
    curr.next = prev;
    prev = curr;
    curr = nxt;
  }
  return prev;
}

const head = new ListNode(1, new ListNode(2, new ListNode(3)));
const rev = reverse(head);
console.log("New head:", rev.val, "->", rev.next.val);`,
  },
  {
    id: 'js-two-sum',
    language: 'javascript',
    title: 'Two Sum (HashMap + Pins)',
    description: 'Track Map lookups, index pin i, and early return in JavaScript.',
    code: `function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const num = nums[i];
    const need = target - num;
    if (seen.has(need)) {
      return [seen.get(need), i];
    }
    seen.set(num, i);
  }
  return [];
}

const result = twoSum([4, 7, 11, 2, 15], 9);
console.log("Indices:", result);`,
  },
  {
    id: 'js-quicksort',
    language: 'javascript',
    title: 'Recursive QuickSort',
    description: 'Observe divide-and-conquer recursion and array heap allocations.',
    code: `function quickSort(arr) {
  if (arr.length <= 1) {
    return arr;
  }
  const pivot = arr[arr.length - 1];
  const left = [];
  const right = [];
  for (let i = 0; i < arr.length - 1; i++) {
    if (arr[i] < pivot) left.push(arr[i]);
    else right.push(arr[i]);
  }
  return [...quickSort(left), pivot, ...quickSort(right)];
}

const sorted = quickSort([9, 3, 7, 1, 5]);
console.log("Sorted:", sorted);`,
  },
  {
    id: 'java-linked-list',
    language: 'java',
    title: 'Linked List Reversal',
    description: 'Trace Java ListNode heap objects and pointer rewiring.',
    code: `public class LinkedListDemo {
    static class ListNode {
        int val;
        ListNode next;
        ListNode(int val, ListNode next) {
            this.val = val;
            this.next = next;
        }
    }

    public static ListNode reverse(ListNode head) {
        ListNode prev = null;
        ListNode curr = head;
        while (curr != null) {
            ListNode nxt = curr.next;
            curr.next = prev;
            prev = curr;
            curr = nxt;
        }
        return prev;
    }

    public static void main(String[] args) {
        ListNode head = new ListNode(10, new ListNode(20, new ListNode(30, null)));
        ListNode rev = reverse(head);
        System.out.println("New head: " + rev.val + " -> " + rev.next.val);
    }
}`,
  },
  {
    id: 'java-dp-grid',
    language: 'java',
    title: '2D DP Matrix',
    description: 'Visualize a 2D int[][] DP table filling step by step in Java.',
    code: `public class GridPaths {
    public static void main(String[] args) {
        int rows = 3;
        int cols = 4;
        int[][] dp = new int[rows][cols];
        for (int r = 0; r < rows; r++) dp[r][0] = 1;
        for (int c = 0; c < cols; c++) dp[0][c] = 1;

        for (int r = 1; r < rows; r++) {
            for (int c = 1; c < cols; c++) {
                dp[r][c] = dp[r - 1][c] + dp[r][c - 1];
            }
        }
        System.out.println("Unique paths: " + dp[rows - 1][cols - 1]);
    }
}`,
  },
  {
    id: 'java-bubble-sort',
    language: 'java',
    title: 'Array Sort & Stats',
    description: 'Step through nested loops, index pins i/j, and swaps in Java.',
    code: `public class ArraySorter {
    public static int sumArray(int[] arr) {
        int total = 0;
        for (int x : arr) {
            total += x;
        }
        return total;
    }

    public static void main(String[] args) {
        int[] nums = {14, 5, 9, 2, 11};
        for (int i = 0; i < nums.length - 1; i++) {
            for (int j = 0; j < nums.length - i - 1; j++) {
                if (nums[j] > nums[j + 1]) {
                    int tmp = nums[j];
                    nums[j] = nums[j + 1];
                    nums[j + 1] = tmp;
                }
            }
        }
        int total = sumArray(nums);
        System.out.println("Sorted: " + Arrays.toString(nums));
        System.out.println("Total: " + total);
    }
}`,
  },
  {
    id: 'java-oop-cart',
    language: 'java',
    title: 'OOP Class & ArrayList',
    description: 'Trace object construction, fields, and ArrayList references in Java.',
    code: `public class OrderRunner {
    static class Item {
        String name;
        int price;
        Item(String name, int price) {
            this.name = name;
            this.price = price;
        }
    }

    public static void main(String[] args) {
        ArrayList<Item> cart = new ArrayList<>();
        cart.add(new Item("Router", 120));
        cart.add(new Item("Cable", 15));
        int total = 0;
        for (Item item : cart) {
            total += item.price;
            System.out.println(item.name + " -> $" + item.price);
        }
        System.out.println("Checkout total: $" + total);
    }
}`,
  },
];

export interface NetworkPreset {
  id: string;
  title: string;
  category: string;
  docText: string;
  diagram: NetDiagram;
}

export const NETWORK_PRESETS: NetworkPreset[] = [
  {
    id: 'tcp-handshake',
    title: 'TCP 3-Way Handshake & NAT',
    category: 'Transport & L3/L4',
    docText: `# TCP 3-Way Handshake, NAT & Data Transfer
1. Client sends SYN (seq=100, win=65535, MSS=1460) to Edge Router.
2. Edge Router creates NAT mapping 192.168.1.24:51422 -> 203.0.113.5:41002, decrements TTL 64->63, forwards SYN to Origin Server.
3. Origin Server allocates TCB, picks ISN=300, sends SYN-ACK (seq=300, ack=101).
4. Edge Router reverses NAT to 192.168.1.24:51422 and delivers SYN-ACK to Client.
5. Client sends final ACK (seq=101, ack=301); both sockets enter ESTABLISHED.
6. Client sends HTTP GET /index.html (18 bytes) and seq advances 101 -> 119.`,
    diagram: {
      title: 'TCP 3-Way Handshake, NAT Rewrite & Stream Mechanics',
      summary: 'Watch ISN/Seq/Ack math, NAT port translation, TTL decrements, and TCB state transitions.',
      sourceKind: 'preset',
      nodes: [
        { id: 'client', label: 'Client Host', role: 'client', x: 150, y: 270, subtitle: '192.168.1.24:51422', initialState: 'CLOSED' },
        { id: 'router', label: 'Edge NAT Router', role: 'router', x: 500, y: 270, subtitle: '203.0.113.5 (GW)', initialState: 'FORWARDING' },
        { id: 'server', label: 'Origin Server', role: 'server', x: 850, y: 270, subtitle: '10.0.4.18:443', initialState: 'LISTEN' },
      ],
      edges: [
        { id: 'e1', from: 'client', to: 'router', protocol: 'Ethernet/IP/TCP', bidirectional: true },
        { id: 'e2', from: 'router', to: 'server', protocol: 'IP/TCP (NAT)', bidirectional: true },
      ],
      steps: [
        {
          index: 0,
          title: 'Step 1: Client -> Router (TCP SYN)',
          description: 'Client opens socket, chooses random ISN=100, sets SYN=1, and enters SYN_SENT.',
          technicalDetail: 'SYN consumes 1 virtual sequence number (so server will ACK 100 + 1 = 101). MSS=1460 advertises max segment size.',
          fromId: 'client',
          toId: 'router',
          protocol: 'TCP',
          osiLayer: 'L4 Transport',
          packetLabel: 'SYN seq=100 win=65535',
          wireFrame: {
            l2: { SrcMAC: 'aa:11:22:33:44:01', DstMAC: 'aa:11:22:33:44:fe (GW)', EtherType: '0x0800 (IPv4)' },
            l3: { SrcIP: '192.168.1.24', DstIP: '10.0.4.18', TTL: '64', Proto: '6 (TCP)' },
            l4: { SrcPort: '51422', DstPort: '443', Seq: '100', Ack: '0', Flags: 'SYN=1, ACK=0', Window: '65535', Options: 'MSS=1460, SACK_OK' },
            changedFields: ['Flags', 'Seq'],
          },
          nodeTables: {
            client: {
              title: 'Client TCB (Socket)',
              rows: [
                { key: 'State', value: 'SYN_SENT', highlight: true },
                { key: 'SND.UNA / NXT', value: '100 / 101', highlight: true },
                { key: 'RCV.NXT', value: '0' },
                { key: 'MSS / rwnd', value: '1460 / 65535' },
              ],
            },
          },
          nodeStates: { client: 'SYN_SENT', router: 'NAT_LOOKUP', server: 'LISTEN' },
          latencyMs: 3,
          status: 'info',
        },
        {
          index: 1,
          title: 'Step 2: Router NAT Rewrite -> Server (TCP SYN)',
          description: 'Edge Router rewrites private SrcIP:Port to public WAN 203.0.113.5:41002 and decrements TTL (64 -> 63).',
          technicalDetail: 'Because 192.168.1.24 is RFC1918 private space, SNAT records a 5-tuple entry in the NAT table and updates IP/TCP checksums.',
          fromId: 'router',
          toId: 'server',
          protocol: 'TCP',
          osiLayer: 'L3/L4 NAT',
          packetLabel: 'SYN seq=100 (SNAT :41002)',
          wireFrame: {
            l2: { SrcMAC: '00:50:56:aa:00:10', DstMAC: '00:50:56:bb:00:99', EtherType: '0x0800 (IPv4)' },
            l3: { SrcIP: '203.0.113.5 (NAT)', DstIP: '10.0.4.18', TTL: '63 (was 64)', Proto: '6 (TCP)' },
            l4: { SrcPort: '41002 (NAT)', DstPort: '443', Seq: '100', Ack: '0', Flags: 'SYN=1', Window: '65535' },
            changedFields: ['SrcMAC', 'DstMAC', 'SrcIP', 'TTL', 'SrcPort'],
          },
          nodeTables: {
            router: {
              title: 'Router NAT & RIB',
              rows: [
                { key: 'NAT Private', value: '192.168.1.24:51422', highlight: true },
                { key: 'NAT Public', value: '203.0.113.5:41002', highlight: true },
                { key: 'Route 10.0.0.0/8', value: 'via eth1 (WAN)' },
              ],
            },
            server: {
              title: 'Server TCB (Socket)',
              rows: [
                { key: 'State', value: 'SYN_RCVD', highlight: true },
                { key: 'SND.ISS', value: '300' },
                { key: 'RCV.NXT', value: '101 (100+1)', highlight: true },
              ],
            },
          },
          nodeStates: { client: 'SYN_SENT', router: 'NAT_MAPPED', server: 'SYN_RCVD' },
          latencyMs: 12,
          status: 'info',
        },
        {
          index: 2,
          title: 'Step 3: Server -> Router (TCP SYN-ACK)',
          description: 'Server picks ISN=300, sets ACK=101 (Client ISN + 1), and replies with SYN+ACK.',
          technicalDetail: 'Server enters SYN_RCVD in its half-open SYN backlog queue until Client confirms with the final ACK.',
          fromId: 'server',
          toId: 'router',
          protocol: 'TCP',
          osiLayer: 'L4 Transport',
          packetLabel: 'SYN-ACK seq=300 ack=101',
          wireFrame: {
            l2: { SrcMAC: '00:50:56:bb:00:99', DstMAC: '00:50:56:aa:00:10', EtherType: '0x0800 (IPv4)' },
            l3: { SrcIP: '10.0.4.18', DstIP: '203.0.113.5', TTL: '64', Proto: '6 (TCP)' },
            l4: { SrcPort: '443', DstPort: '41002', Seq: '300', Ack: '101', Flags: 'SYN=1, ACK=1', Window: '64240', Options: 'MSS=1460' },
            changedFields: ['Seq', 'Ack', 'Flags'],
          },
          nodeStates: { client: 'SYN_SENT', router: 'NAT_REV', server: 'SYN_RCVD' },
          latencyMs: 12,
          status: 'warning',
        },
        {
          index: 3,
          title: 'Step 4: Router Reverse-NAT -> Client (SYN-ACK)',
          description: 'Router matches DstPort 41002 in NAT table, rewrites destination to 192.168.1.24:51422, TTL 64->63.',
          technicalDetail: 'Client verifies Ack=101 matches its SND.NXT and records Server RCV.NXT = 301.',
          fromId: 'router',
          toId: 'client',
          protocol: 'TCP',
          osiLayer: 'L3/L4 NAT',
          packetLabel: 'SYN-ACK -> 192.168.1.24:51422',
          wireFrame: {
            l2: { SrcMAC: 'aa:11:22:33:44:fe', DstMAC: 'aa:11:22:33:44:01', EtherType: '0x0800 (IPv4)' },
            l3: { SrcIP: '10.0.4.18', DstIP: '192.168.1.24 (DNAT)', TTL: '63 (was 64)', Proto: '6 (TCP)' },
            l4: { SrcPort: '443', DstPort: '51422 (DNAT)', Seq: '300', Ack: '101', Flags: 'SYN=1, ACK=1' },
            changedFields: ['DstIP', 'DstPort', 'TTL'],
          },
          nodeTables: {
            client: {
              title: 'Client TCB (Socket)',
              rows: [
                { key: 'State', value: 'ESTABLISHED', highlight: true },
                { key: 'SND.NXT', value: '101' },
                { key: 'RCV.NXT', value: '301 (300+1)', highlight: true },
                { key: 'cwnd', value: '10 MSS (14600 B)' },
              ],
            },
          },
          nodeStates: { client: 'ESTABLISHED', router: 'FORWARDED', server: 'SYN_RCVD' },
          latencyMs: 3,
          status: 'success',
        },
        {
          index: 4,
          title: 'Step 5: Client -> Server (Final ACK)',
          description: 'Client sends ACK (seq=101, ack=301). Pure ACKs consume 0 sequence bytes, so Seq stays 101.',
          technicalDetail: 'Server promotes socket from SYN queue to Accept queue (ESTABLISHED) ready for recv().',
          fromId: 'client',
          toId: 'server',
          protocol: 'TCP',
          osiLayer: 'L4 Transport',
          packetLabel: 'ACK seq=101 ack=301',
          wireFrame: {
            l3: { SrcIP: '203.0.113.5', DstIP: '10.0.4.18', TTL: '63', Proto: '6 (TCP)' },
            l4: { SrcPort: '41002', DstPort: '443', Seq: '101', Ack: '301', Flags: 'ACK=1', PayloadLen: '0 B' },
            changedFields: ['Flags', 'Ack'],
          },
          nodeTables: {
            server: {
              title: 'Server TCB (Socket)',
              rows: [
                { key: 'State', value: 'ESTABLISHED', highlight: true },
                { key: 'SND.NXT / RCV.NXT', value: '301 / 101', highlight: true },
              ],
            },
          },
          nodeStates: { client: 'ESTABLISHED', router: 'ACTIVE', server: 'ESTABLISHED' },
          latencyMs: 15,
          status: 'success',
        },
        {
          index: 5,
          title: 'Step 6: HTTP GET Data Stream (PSH, ACK)',
          description: 'Client sends 24-byte HTTP GET /index.html; TCP Seq advances 101 -> 125 (101 + 24 bytes).',
          technicalDetail: 'PSH=1 tells the receiving TCP stack to immediately flush bytes to the user-space HTTP server instead of buffering.',
          fromId: 'client',
          toId: 'server',
          protocol: 'HTTP',
          osiLayer: 'L7 Application',
          packetLabel: 'PSH,ACK GET /index.html (24 B)',
          wireFrame: {
            l3: { SrcIP: '203.0.113.5', DstIP: '10.0.4.18', TTL: '63' },
            l4: { SrcPort: '41002', DstPort: '443', Seq: '101 -> next 125', Ack: '301', Flags: 'PSH=1, ACK=1', PayloadLen: '24 bytes' },
            l7: { Method: 'GET', Path: '/index.html', Host: 'api.example.com', Connection: 'keep-alive' },
            changedFields: ['Seq', 'PayloadLen', 'Method'],
          },
          payload: 'GET /index.html HTTP/1.1\r\nHost: api.example.com',
          nodeStates: { client: 'STREAMING', server: 'RCV_NXT=125' },
          latencyMs: 16,
          status: 'success',
        },
      ],
    },
  },
  {
    id: 'nat-arp-routing',
    title: 'ARP, L2 Switching & L3 Routing',
    category: 'Network & Data Link (L2/L3)',
    docText: `# ARP, L2 Switching & L3 Hop-by-Hop Routing
1. Host A checks routing table: 93.184.216.34 is outside 192.168.1.0/24, so next hop is Default Gateway 192.168.1.1.
2. Host A broadcasts ARP Request (ff:ff:ff:ff:ff:ff): Who has 192.168.1.1?
3. Gateway replies with ARP Reply (is-at 00:1a:2b:3c:4d:01). Host A caches ARP entry.
4. Host A sends Ethernet frame (DstMAC=GW) containing IP packet (DstIP=93.184.216.34, TTL=64) through L2 Switch.
5. Gateway strips L2 header, decrements TTL 64->63, looks up longest-prefix match in RIB, re-encapsulates with ISP Router MAC.
6. ISP Core decrements TTL 63->62 and delivers packet to Server 93.184.216.34.`,
    diagram: {
      title: 'L2 ARP Resolution & L3 Hop-by-Hop Routing Mechanics',
      summary: 'See why MAC addresses rewrite at every hop while End-to-End IP addresses stay constant (and TTL decrements).',
      sourceKind: 'preset',
      nodes: [
        { id: 'host', label: 'Host A', role: 'client', x: 105, y: 270, subtitle: '192.168.1.10/24', initialState: 'ARP_MISS' },
        { id: 'sw', label: 'L2 Switch', role: 'router', x: 325, y: 270, subtitle: 'MAC Cam Table', initialState: 'LEARNING' },
        { id: 'gw', label: 'Gateway Router', role: 'gateway', x: 560, y: 270, subtitle: '192.168.1.1 (L3)', initialState: 'ROUTING' },
        { id: 'isp', label: 'ISP Core Router', role: 'router', x: 760, y: 150, subtitle: 'AS15169 BGP', initialState: 'BGP_RIB' },
        { id: 'srv', label: 'Web Server', role: 'server', x: 900, y: 310, subtitle: '93.184.216.34', initialState: 'READY' },
      ],
      edges: [
        { id: 'e1', from: 'host', to: 'sw', protocol: '802.3 Ethernet', bidirectional: true },
        { id: 'e2', from: 'sw', to: 'gw', protocol: '802.3 Ethernet', bidirectional: true },
        { id: 'e3', from: 'gw', to: 'isp', protocol: 'IP / MPLS', bidirectional: true },
        { id: 'e4', from: 'isp', to: 'srv', protocol: 'IPv4', bidirectional: true },
      ],
      steps: [
        {
          index: 0,
          title: 'Step 1: ARP Broadcast (Who has 192.168.1.1?)',
          description: 'Dst IP 93.184.216.34 is off-subnet, so Host A needs the MAC address of its Default Gateway 192.168.1.1.',
          technicalDetail: 'Switch floods DstMAC ff:ff:ff:ff:ff:ff out all LAN ports and learns Host A MAC on port Fa0/1.',
          fromId: 'host',
          toId: 'gw',
          protocol: 'ARP',
          osiLayer: 'L2 Data Link',
          packetLabel: 'ARP Who-has 192.168.1.1?',
          wireFrame: {
            l2: { SrcMAC: 'aa:00:00:00:00:10', DstMAC: 'ff:ff:ff:ff:ff:ff (Broadcast)', EtherType: '0x0806 (ARP)' },
            l3: { Opcode: '1 (Request)', SenderIP: '192.168.1.10', TargetIP: '192.168.1.1', TargetMAC: '00:00:00:00:00:00' },
            changedFields: ['DstMAC', 'Opcode'],
          },
          nodeTables: {
            sw: {
              title: 'Switch MAC Table',
              rows: [{ key: 'aa:00:00:00:00:10', value: 'Port Fa0/1 (Learned)', highlight: true }],
            },
          },
          nodeStates: { host: 'ARP_WAIT', sw: 'FLOOD_BCAST', gw: 'ARP_MATCH' },
          latencyMs: 1,
          status: 'info',
        },
        {
          index: 1,
          title: 'Step 2: ARP Reply (192.168.1.1 is-at GW_MAC)',
          description: 'Gateway sends unicast ARP Reply with MAC 00:1a:2b:3c:4d:01; Host A populates its ARP cache.',
          technicalDetail: 'Now Host A can encapsulate its L3 IP packet inside an L2 Ethernet frame addressed to Gateway MAC.',
          fromId: 'gw',
          toId: 'host',
          protocol: 'ARP',
          osiLayer: 'L2 Data Link',
          packetLabel: 'ARP Reply 00:1a:2b:3c:4d:01',
          wireFrame: {
            l2: { SrcMAC: '00:1a:2b:3c:4d:01', DstMAC: 'aa:00:00:00:00:10', EtherType: '0x0806 (ARP)' },
            l3: { Opcode: '2 (Reply)', SenderIP: '192.168.1.1', SenderMAC: '00:1a:2b:3c:4d:01' },
            changedFields: ['Opcode', 'SenderMAC'],
          },
          nodeTables: {
            host: {
              title: 'Host A ARP & Route Table',
              rows: [
                { key: 'ARP 192.168.1.1', value: '00:1a:2b:3c:4d:01', highlight: true },
                { key: '0.0.0.0/0 (Default)', value: 'via 192.168.1.1' },
              ],
            },
          },
          nodeStates: { host: 'ARP_CACHED', sw: 'UNICAST_FWD' },
          latencyMs: 1,
          status: 'success',
        },
        {
          index: 2,
          title: 'Step 3: Host A -> Switch -> Gateway (TTL=64)',
          description: 'Host A sends IPv4 packet (Src=192.168.1.10, Dst=93.184.216.34, TTL=64) in L2 frame to Gateway MAC.',
          technicalDetail: 'Notice L2 DstMAC is the next hop (Gateway), while L3 DstIP is the final destination (93.184.216.34)!',
          fromId: 'host',
          toId: 'gw',
          protocol: 'IP/TCP',
          osiLayer: 'L3 Network',
          packetLabel: 'IP Dst=93.184.216.34 TTL=64',
          wireFrame: {
            l2: { SrcMAC: 'aa:00:00:00:00:10', DstMAC: '00:1a:2b:3c:4d:01 (GW)', EtherType: '0x0800 (IPv4)' },
            l3: { SrcIP: '192.168.1.10', DstIP: '93.184.216.34', TTL: '64', Checksum: '0x7c1a' },
            l4: { SrcPort: '52014', DstPort: '443', Flags: 'SYN' },
            changedFields: ['DstMAC', 'TTL'],
          },
          nodeStates: { sw: 'L2_SWITCHED', gw: 'DECAPSULATE_L2' },
          latencyMs: 2,
          status: 'info',
        },
        {
          index: 3,
          title: 'Step 4: Gateway L3 Lookup -> ISP Core (TTL=63)',
          description: 'Gateway strips old L2 frame, decrements TTL (64 -> 63), performs longest-prefix match, and re-frames for ISP.',
          technicalDetail: 'Every L3 router hop rewrites Src/Dst MAC addresses and recomputes the IPv4 header checksum after decrementing TTL.',
          fromId: 'gw',
          toId: 'isp',
          protocol: 'IP/TCP',
          osiLayer: 'L3 Network',
          packetLabel: 'L2 Rewrite + TTL 64->63',
          wireFrame: {
            l2: { SrcMAC: '00:1a:2b:3c:4d:02 (GW WAN)', DstMAC: 'cc:dd:ee:00:01:01 (ISP)', EtherType: '0x0800' },
            l3: { SrcIP: '203.0.113.9', DstIP: '93.184.216.34', TTL: '63 (decremented)', Checksum: '0x4b91' },
            l4: { SrcPort: '40001', DstPort: '443', Flags: 'SYN' },
            changedFields: ['SrcMAC', 'DstMAC', 'SrcIP', 'TTL', 'Checksum'],
          },
          nodeTables: {
            gw: {
              title: 'Gateway RIB (Longest Prefix)',
              rows: [
                { key: '192.168.1.0/24', value: 'Connected eth0' },
                { key: '93.184.0.0/16', value: 'via ISP (eth1)', highlight: true },
              ],
            },
          },
          nodeStates: { gw: 'FORWARDED', isp: 'BGP_LOOKUP' },
          latencyMs: 9,
          status: 'warning',
        },
        {
          index: 4,
          title: 'Step 5: ISP Core -> Web Server (TTL=62)',
          description: 'ISP Core decrements TTL (63 -> 62), strips/rewrites L2 Ethernet header for server VLAN, and delivers packet.',
          technicalDetail: 'Web Server accepts packet because L3 DstIP matches its interface 93.184.216.34.',
          fromId: 'isp',
          toId: 'srv',
          protocol: 'IP/TCP',
          osiLayer: 'L3 Network',
          packetLabel: 'Delivered (TTL=62)',
          wireFrame: {
            l2: { SrcMAC: 'cc:dd:ee:00:02:ff', DstMAC: 'de:ad:be:ef:00:34 (Srv)', EtherType: '0x0800' },
            l3: { SrcIP: '203.0.113.9', DstIP: '93.184.216.34', TTL: '62 (decremented)', Proto: '6 (TCP)' },
            l4: { SrcPort: '40001', DstPort: '443', Flags: 'SYN' },
            changedFields: ['SrcMAC', 'DstMAC', 'TTL'],
          },
          nodeStates: { isp: 'DELIVERED', srv: 'SYN_RCVD' },
          latencyMs: 11,
          status: 'success',
        },
      ],
    },
  },
  {
    id: 'dns-resolution',
    title: 'DNS Recursive Resolution & Cache',
    category: 'Naming & Discovery',
    docText: `# Recursive DNS Lookup
1. Browser checks local cache and queries Recursive Resolver (UDP/53, RD=1) for api.example.com.
2. Resolver misses cache and sends iterative query (RD=0) to Root Nameserver (.).
3. Root returns .com TLD NS referral + glue IP (192.5.6.30).
4. Resolver queries .com TLD Server and receives ns1.example.com referral.
5. Resolver queries Authoritative NS and receives A record 93.184.216.34 (TTL=300s).
6. Resolver caches record and replies to Browser.`,
    diagram: {
      title: 'Recursive DNS Resolution, Glue Records & Cache Mechanics',
      summary: 'Distinguishes RD=1 recursive queries from RD=0 iterative queries, NS referrals, glue IPs, and TTL caching.',
      sourceKind: 'preset',
      nodes: [
        { id: 'browser', label: 'Browser', role: 'client', x: 120, y: 270, subtitle: 'Stub Resolver', initialState: 'CACHE_MISS' },
        { id: 'resolver', label: 'Recursive DNS', role: 'dns', x: 380, y: 270, subtitle: '1.1.1.1 (ISP/DoH)', initialState: 'LOOKUP' },
        { id: 'root', label: 'Root Server (.)', role: 'dns', x: 690, y: 110, subtitle: '198.41.0.4', initialState: 'READY' },
        { id: 'tld', label: '.com TLD Server', role: 'dns', x: 840, y: 270, subtitle: '192.5.6.30', initialState: 'READY' },
        { id: 'auth', label: 'Authoritative NS', role: 'server', x: 690, y: 440, subtitle: 'ns1.example.com', initialState: 'ZONE_READY' },
      ],
      edges: [
        { id: 'e1', from: 'browser', to: 'resolver', protocol: 'DNS/UDP:53', bidirectional: true },
        { id: 'e2', from: 'resolver', to: 'root', protocol: 'DNS (RD=0)', bidirectional: true },
        { id: 'e3', from: 'resolver', to: 'tld', protocol: 'DNS (RD=0)', bidirectional: true },
        { id: 'e4', from: 'resolver', to: 'auth', protocol: 'DNS (AA=1)', bidirectional: true },
      ],
      steps: [
        {
          index: 0,
          title: 'Browser -> Recursive Resolver (RD=1)',
          description: 'OS & browser DNS caches miss. Stub resolver sends UDP/53 query with Recursion Desired (RD=1).',
          technicalDetail: 'DNS TxID=0x4a2f prevents cache poisoning; source port is randomized (58102 -> 53).',
          fromId: 'browser',
          toId: 'resolver',
          protocol: 'DNS',
          osiLayer: 'L7 Application',
          packetLabel: 'Q: api.example.com (A) RD=1',
          wireFrame: {
            l3: { SrcIP: '192.168.1.24', DstIP: '1.1.1.1', TTL: '64' },
            l4: { SrcPort: '58102', DstPort: '53', Protocol: 'UDP' },
            l7: { TxID: '0x4a2f', Flags: 'QR=0 (Query), RD=1', Question: 'api.example.com IN A' },
            changedFields: ['TxID', 'Flags'],
          },
          nodeTables: {
            resolver: {
              title: 'Resolver Cache',
              rows: [
                { key: 'api.example.com', value: 'MISS', highlight: true },
                { key: 'Root Hints', value: 'a.root-servers.net (198.41.0.4)' },
              ],
            },
          },
          nodeStates: { browser: 'WAITING', resolver: 'CACHE_MISS' },
          latencyMs: 5,
          status: 'info',
        },
        {
          index: 1,
          title: 'Resolver -> Root Server (Iterative RD=0)',
          description: 'Resolver queries Root Server with RD=0 (iterative). Root only knows top-level domain delegations.',
          technicalDetail: 'Root servers never do recursive lookups for clients; they return referrals down the DNS hierarchy.',
          fromId: 'resolver',
          toId: 'root',
          protocol: 'DNS',
          osiLayer: 'L7 Application',
          packetLabel: 'Q: api.example.com (RD=0)',
          wireFrame: {
            l3: { SrcIP: '1.1.1.1', DstIP: '198.41.0.4', TTL: '60' },
            l4: { SrcPort: '39110', DstPort: '53', Protocol: 'UDP' },
            l7: { TxID: '0x88b1', Flags: 'QR=0, RD=0 (Iterative)', Question: 'api.example.com IN A' },
            changedFields: ['DstIP', 'Flags'],
          },
          nodeStates: { root: 'REFERRAL_.COM' },
          latencyMs: 14,
          status: 'info',
        },
        {
          index: 2,
          title: 'Root -> Resolver (.com Referral + Glue)',
          description: 'Root replies with Authority NS (a.gtld-servers.net) and Additional glue A record (192.5.6.30).',
          technicalDetail: 'Glue A records in the Additional section prevent chicken-and-egg loops when resolving nameserver hostnames.',
          fromId: 'root',
          toId: 'resolver',
          protocol: 'DNS',
          osiLayer: 'L7 Application',
          packetLabel: 'NS: a.gtld-servers.net + Glue',
          wireFrame: {
            l7: { TxID: '0x88b1', Flags: 'QR=1 (Resp), AA=0', Authority: '.com NS a.gtld-servers.net', Additional_Glue: '192.5.6.30 (TTL 172800s)' },
            changedFields: ['Authority', 'Additional_Glue'],
          },
          latencyMs: 14,
          status: 'warning',
        },
        {
          index: 3,
          title: 'Resolver -> .com TLD Server',
          description: 'Resolver queries 192.5.6.30 (.com TLD) and gets delegated to ns1.example.com.',
          fromId: 'resolver',
          toId: 'tld',
          protocol: 'DNS',
          osiLayer: 'L7 Application',
          packetLabel: 'Q: api.example.com -> NS ns1',
          wireFrame: {
            l3: { SrcIP: '1.1.1.1', DstIP: '192.5.6.30', TTL: '60' },
            l7: { TxID: '0x91c0', Question: 'api.example.com IN A', Referral: 'ns1.example.com (198.51.100.2)' },
          },
          nodeStates: { tld: 'REFERRAL_NS1' },
          latencyMs: 18,
          status: 'info',
        },
        {
          index: 4,
          title: 'Resolver -> Authoritative NS (AA=1)',
          description: 'Resolver queries ns1.example.com directly for the final authoritative A record.',
          fromId: 'resolver',
          toId: 'auth',
          protocol: 'DNS',
          osiLayer: 'L7 Application',
          packetLabel: 'Q: api.example.com IN A',
          wireFrame: {
            l3: { SrcIP: '1.1.1.1', DstIP: '198.51.100.2', TTL: '60' },
            l7: { TxID: '0xc012', Flags: 'QR=0, RD=0', Question: 'api.example.com IN A' },
          },
          nodeStates: { auth: 'ZONE_HIT' },
          latencyMs: 16,
          status: 'info',
        },
        {
          index: 5,
          title: 'Authoritative -> Resolver -> Browser (Cached)',
          description: 'Authoritative NS returns AA=1 A=93.184.216.34 (TTL=300s). Resolver caches it and responds to Browser.',
          technicalDetail: 'Subsequent queries within 300s are served in ~2ms directly from Resolver Cache without hitting Root/TLD.',
          fromId: 'resolver',
          toId: 'browser',
          protocol: 'DNS',
          osiLayer: 'L7 Application',
          packetLabel: 'A: 93.184.216.34 (TTL 300s)',
          wireFrame: {
            l3: { SrcIP: '1.1.1.1', DstIP: '192.168.1.24', TTL: '60' },
            l4: { SrcPort: '53', DstPort: '58102', Protocol: 'UDP' },
            l7: { TxID: '0x4a2f', Flags: 'QR=1, AA=1, RA=1', Answer: 'api.example.com 300 IN A 93.184.216.34' },
            changedFields: ['Answer', 'Flags'],
          },
          nodeTables: {
            resolver: {
              title: 'Resolver Cache (Updated)',
              rows: [
                { key: 'api.example.com (A)', value: '93.184.216.34 (TTL 300s)', highlight: true },
                { key: 'example.com (NS)', value: 'ns1.example.com (TTL 86400s)' },
              ],
            },
          },
          payload: '{"name":"api.example.com","type":"A","ip":"93.184.216.34","ttl":300}',
          nodeStates: { browser: 'IP_RESOLVED', resolver: 'CACHED_300S' },
          latencyMs: 5,
          status: 'success',
        },
      ],
    },
  },
  {
    id: 'microservices-flow',
    title: 'Cloud Microservices, LB & Cache',
    category: 'Distributed Systems',
    docText: `# API Request Architecture
Client -> WAF Firewall: HTTPS POST /orders
WAF Firewall -> Load Balancer: Inspect & forward clean traffic
Load Balancer -> API Gateway: Route to healthy pod
API Gateway -> Auth Service: Verify JWT token
API Gateway -> Redis Cache: Check cached inventory
API Gateway -> Postgres DB: Commit order transaction`,
    diagram: {
      title: 'Cloud Microservices Request Lifecycle',
      summary: 'Edge WAF inspection, least-conn load balancing, JWT validation, Redis lookup, and ACID persistence.',
      sourceKind: 'preset',
      nodes: [
        { id: 'client', label: 'Web Client', role: 'client', x: 95, y: 270, subtitle: 'SPA / Mobile', initialState: 'REQUESTING' },
        { id: 'waf', label: 'WAF Firewall', role: 'firewall', x: 275, y: 270, subtitle: 'Rate Limit & TLS', initialState: 'FILTERING' },
        { id: 'lb', label: 'Load Balancer', role: 'loadbalancer', x: 460, y: 270, subtitle: 'L7 Least-Conn', initialState: 'BALANCING' },
        { id: 'gw', label: 'API Gateway', role: 'gateway', x: 660, y: 270, subtitle: 'Order Service', initialState: 'IDLE' },
        { id: 'auth', label: 'Auth Service', role: 'auth', x: 660, y: 95, subtitle: 'JWKS / OAuth2', initialState: 'READY' },
        { id: 'redis', label: 'Redis Cache', role: 'cache', x: 875, y: 155, subtitle: 'In-Memory KV', initialState: 'WARM' },
        { id: 'db', label: 'Postgres DB', role: 'database', x: 875, y: 390, subtitle: 'Primary ACID', initialState: 'READY' },
      ],
      edges: [
        { id: 'e1', from: 'client', to: 'waf', protocol: 'HTTPS', bidirectional: true },
        { id: 'e2', from: 'waf', to: 'lb', protocol: 'HTTPS', bidirectional: true },
        { id: 'e3', from: 'lb', to: 'gw', protocol: 'HTTP/2', bidirectional: true },
        { id: 'e4', from: 'gw', to: 'auth', protocol: 'gRPC', bidirectional: true },
        { id: 'e5', from: 'gw', to: 'redis', protocol: 'RESP', bidirectional: true },
        { id: 'e6', from: 'gw', to: 'db', protocol: 'SQL/TLS', bidirectional: true },
      ],
      steps: [
        {
          index: 0,
          title: 'Client -> WAF Firewall',
          description: 'Client submits HTTPS POST /orders with Bearer JWT token.',
          fromId: 'client',
          toId: 'waf',
          protocol: 'HTTPS',
          osiLayer: 'L7 Application',
          packetLabel: 'POST /orders (TLS 1.3)',
          wireFrame: {
            l3: { SrcIP: '198.51.100.44', DstIP: '203.0.113.10 (Edge)', TTL: '64' },
            l4: { SrcPort: '55190', DstPort: '443', Flags: 'PSH, ACK' },
            l7: { Method: 'POST /orders', Authorization: 'Bearer eyJhbGci...', ContentType: 'application/json' },
          },
          payload: '{"sku":"NET-42","qty":2}',
          nodeStates: { waf: 'TLS_TERM_INSPECT' },
          latencyMs: 9,
          status: 'info',
        },
        {
          index: 1,
          title: 'WAF -> Load Balancer',
          description: 'WAF terminates external TLS, verifies rate limit token bucket (99/100 left), forwards HTTP/2.',
          fromId: 'waf',
          toId: 'lb',
          protocol: 'HTTPS',
          osiLayer: 'L7 Application',
          packetLabel: 'Clean HTTP/2 + X-Forwarded-For',
          wireFrame: {
            l7: { 'X-Forwarded-For': '198.51.100.44', 'X-RateLimit-Remaining': '99', WAF_Rule: 'PASS' },
            changedFields: ['X-Forwarded-For', 'WAF_Rule'],
          },
          nodeTables: {
            lb: {
              title: 'LB Upstream Pool',
              rows: [
                { key: 'gw-pod-1 (10.2.0.11)', value: '2 active conns (SELECTED)', highlight: true },
                { key: 'gw-pod-2 (10.2.0.12)', value: '7 active conns' },
              ],
            },
          },
          nodeStates: { waf: 'ALLOWED', lb: 'SELECT_POD_1' },
          latencyMs: 2,
          status: 'success',
        },
        {
          index: 2,
          title: 'Load Balancer -> API Gateway',
          description: 'Load balancer routes HTTP/2 stream to gw-pod-1 using least-connections.',
          fromId: 'lb',
          toId: 'gw',
          protocol: 'HTTP/2',
          osiLayer: 'L7 Application',
          packetLabel: 'POST /orders (Stream #7)',
          wireFrame: {
            l3: { SrcIP: '10.2.0.2', DstIP: '10.2.0.11', TTL: '64' },
            l7: { StreamID: '7', Method: 'POST /orders' },
          },
          nodeStates: { gw: 'VERIFY_AUTH' },
          latencyMs: 2,
          status: 'info',
        },
        {
          index: 3,
          title: 'API Gateway -> Auth Service (gRPC)',
          description: 'Gateway verifies JWT RS256 signature & scopes via internal gRPC call to Auth Service.',
          fromId: 'gw',
          toId: 'auth',
          protocol: 'gRPC',
          osiLayer: 'L7 RPC',
          packetLabel: 'VerifyToken(jwt) -> VALID',
          wireFrame: {
            l7: { RPC: 'AuthService/VerifyToken', Sub: 'user_914', Scope: 'orders:write', Exp: 'valid (+14m)' },
          },
          nodeStates: { auth: 'TOKEN_VALID' },
          latencyMs: 4,
          status: 'success',
        },
        {
          index: 4,
          title: 'API Gateway -> Redis Cache (RESP)',
          description: 'Gateway checks Redis for cached stock level of SKU NET-42 (HIT: 18 units).',
          fromId: 'gw',
          toId: 'redis',
          protocol: 'REDIS',
          osiLayer: 'L7 Data',
          packetLabel: 'GET stock:NET-42 -> "18"',
          wireFrame: {
            l4: { SrcPort: '44210', DstPort: '6379', Protocol: 'TCP' },
            l7: { Command: 'GET stock:NET-42', Reply: '$2\\r\\n18\\r\\n (HIT)' },
          },
          nodeTables: {
            redis: {
              title: 'Redis Key-Value Store',
              rows: [
                { key: 'stock:NET-42', value: '18 -> 16 (HIT)', highlight: true },
                { key: 'rate:198.51.100.44', value: '1 / 100s' },
              ],
            },
          },
          nodeStates: { redis: 'CACHE_HIT' },
          latencyMs: 1,
          status: 'success',
        },
        {
          index: 5,
          title: 'API Gateway -> Postgres DB (ACID Txn)',
          description: 'Gateway commits INSERT INTO orders + UPDATE inventory inside SERIALIZABLE transaction.',
          fromId: 'gw',
          toId: 'db',
          protocol: 'SQL',
          osiLayer: 'L7 Data',
          packetLabel: 'COMMIT order #8821',
          wireFrame: {
            l4: { SrcPort: '44218', DstPort: '5432', Protocol: 'TCP' },
            l7: { Query: 'INSERT INTO orders(sku,qty) VALUES($1,$2)', TxnStatus: 'COMMITTED (WAL flushed)' },
          },
          nodeTables: {
            db: {
              title: 'Postgres Orders Table',
              rows: [{ key: 'order_id=8821', value: 'sku=NET-42, qty=2, COMMITTED', highlight: true }],
            },
          },
          nodeStates: { db: 'COMMITTED' },
          latencyMs: 7,
          status: 'success',
        },
        {
          index: 6,
          title: 'API Gateway -> Client (201 Created)',
          description: 'Order ID #8821 returns through LB & WAF to the Web Client.',
          fromId: 'gw',
          toId: 'client',
          protocol: 'HTTPS',
          osiLayer: 'L7 Application',
          packetLabel: '201 Created {"orderId":8821}',
          wireFrame: {
            l7: { Status: '201 Created', ContentType: 'application/json', CacheControl: 'no-store' },
          },
          payload: '{"status":"confirmed","orderId":8821}',
          nodeStates: { client: 'CONFIRMED', gw: 'DONE' },
          latencyMs: 11,
          status: 'success',
        },
      ],
    },
  },
  {
    id: 'tls-handshake',
    title: 'HTTPS / TLS 1.3 Key Schedule',
    category: 'Security & Crypto',
    docText: `# TLS 1.3 1-RTT Handshake
1. Client sends ClientHello with supported cipher suites and X25519 key_share to Server.
2. Server responds with ServerHello, Certificate, CertificateVerify, and Finished.
3. Both derive symmetric session keys via ECDHE.
4. Client sends Finished + encrypted HTTP application data in 1-RTT.`,
    diagram: {
      title: 'TLS 1.3 1-RTT Handshake & Key Derivation',
      summary: 'Watch ephemeral X25519 key exchange, certificate verification, and symmetric AES-256-GCM traffic keys.',
      sourceKind: 'preset',
      nodes: [
        { id: 'client', label: 'TLS Client', role: 'client', x: 160, y: 270, subtitle: 'Browser / curl', initialState: 'INIT' },
        { id: 'ca', label: 'Cert Authority', role: 'auth', x: 500, y: 105, subtitle: 'Root Trust Store', initialState: 'TRUSTED' },
        { id: 'server', label: 'HTTPS Server', role: 'server', x: 840, y: 270, subtitle: 'TLS 1.3 Endpoint', initialState: 'LISTEN' },
      ],
      edges: [
        { id: 'e1', from: 'client', to: 'server', protocol: 'TLS 1.3', bidirectional: true },
        { id: 'e2', from: 'client', to: 'ca', protocol: 'X.509 Verify', bidirectional: true },
      ],
      steps: [
        {
          index: 0,
          title: 'Client -> Server (ClientHello + key_share)',
          description: 'Client proposes TLS 1.3 ciphers and sends its ephemeral X25519 public key_share in the first flight.',
          technicalDetail: 'TLS 1.3 eliminates the extra round-trip of TLS 1.2 by guessing the key exchange group (x25519) upfront.',
          fromId: 'client',
          toId: 'server',
          protocol: 'TLS',
          osiLayer: 'L6 Presentation',
          packetLabel: 'ClientHello + X25519 pubkey',
          wireFrame: {
            l4: { SrcPort: '53210', DstPort: '443', Protocol: 'TCP' },
            l7: { Record: 'Handshake (22)', LegacyVersion: '0x0303', SupportedVersions: 'TLS 1.3', CipherSuites: 'TLS_AES_256_GCM_SHA384', KeyShare: 'x25519:0x9f3a...' },
            changedFields: ['KeyShare', 'CipherSuites'],
          },
          nodeTables: {
            client: {
              title: 'Client Key Schedule',
              rows: [{ key: 'Ephemeral Priv/Pub', value: 'x25519 generated', highlight: true }],
            },
          },
          nodeStates: { client: 'WAIT_SH', server: 'ECDHE_DERIVE' },
          latencyMs: 15,
          status: 'info',
        },
        {
          index: 1,
          title: 'Server -> Client (ServerHello + Encrypted Cert)',
          description: 'Server derives Handshake Traffic Keys from ECDHE shared secret, then sends ServerHello + encrypted Certificate + Finished.',
          technicalDetail: 'Everything after ServerHello is already encrypted using the derived Handshake Traffic Key (protecting cert identity).',
          fromId: 'server',
          toId: 'client',
          protocol: 'TLS',
          osiLayer: 'L6 Presentation',
          packetLabel: 'ServerHello + {Cert, Verify, Fin}',
          wireFrame: {
            l7: { SelectedCipher: 'TLS_AES_256_GCM_SHA384', ServerKeyShare: 'x25519:0x4b12...', EncryptedExtensions: 'ALPN=h2', CertVerify: 'RSA-PSS-SHA256 sig' },
            changedFields: ['ServerKeyShare', 'CertVerify'],
          },
          nodeTables: {
            server: {
              title: 'Server Key Schedule',
              rows: [
                { key: 'Shared Secret (ECDHE)', value: '0x71c9... (Forward Secret)', highlight: true },
                { key: 'Server App Key', value: 'AES-256-GCM Derived', highlight: true },
              ],
            },
          },
          nodeStates: { client: 'VERIFY_CERT', server: 'ENCRYPTED_READY' },
          latencyMs: 15,
          status: 'warning',
        },
        {
          index: 2,
          title: 'Client Verifies X.509 Certificate Chain',
          description: 'Client validates Leaf -> Intermediate -> Root CA signature, SAN hostname, and OCSP revocation.',
          fromId: 'client',
          toId: 'ca',
          protocol: 'X.509',
          osiLayer: 'L6 Security',
          packetLabel: 'Verify Chain & SAN=api.example.com',
          wireFrame: {
            l7: { SubjectSAN: 'api.example.com', Issuer: 'ISRG Root X1', OCSP: 'GOOD (valid 7d)' },
          },
          nodeStates: { client: 'CERT_VALID', ca: 'VERIFIED' },
          latencyMs: 2,
          status: 'success',
        },
        {
          index: 3,
          title: 'Client -> Server (Finished + Encrypted HTTP)',
          description: 'Client verifies Server Finished HMAC, sends Client Finished, and pipelines encrypted HTTP/2 GET in 1-RTT.',
          fromId: 'client',
          toId: 'server',
          protocol: 'HTTPS',
          osiLayer: 'L7 Encrypted',
          packetLabel: 'Finished + [AES-256-GCM GET /]',
          wireFrame: {
            l7: { RecordType: 'Application Data (23)', Cipher: 'AES-256-GCM (AEAD)', Nonce: 'seq=0 ^ IV', PayloadSize: '412 encrypted bytes' },
            changedFields: ['RecordType', 'Nonce'],
          },
          payload: '🔒 AES-256-GCM Ciphertext (412 bytes)',
          nodeStates: { client: 'SECURE_TUNNEL', server: 'SECURE_TUNNEL' },
          latencyMs: 15,
          status: 'success',
        },
      ],
    },
  },
];
