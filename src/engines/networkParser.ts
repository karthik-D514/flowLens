import { NETWORK_PRESETS } from '../data/presets';
import type { NetDiagram, NetEdge, NetNode, NetNodeRole, NetStep } from '../types';

function detectRole(label: string): NetNodeRole {
  const lower = label.toLowerCase();
  if (/dns|nameserver|root|tld|resolver/.test(lower)) return 'dns';
  if (/waf|firewall|shield|ids|ips/.test(lower)) return 'firewall';
  if (/load\s*balanc|elb|alb|nginx|haproxy|lb\b/.test(lower)) return 'loadbalancer';
  if (/gateway|api\s*gw|ingress|proxy|envoy/.test(lower)) return 'gateway';
  if (/auth|oauth|idp|keycloak|jwt|cognito|ca\b|cert/.test(lower)) return 'auth';
  if (/redis|cache|memcached|cdn/.test(lower)) return 'cache';
  if (/db|database|postgres|mysql|mongo|sql|dynamo|storage|s3/.test(lower)) return 'database';
  if (/queue|kafka|rabbit|sqs|broker|pub|sub/.test(lower)) return 'queue';
  if (/router|switch|nat|subnet|bgp|ospf|hop/.test(lower)) return 'router';
  if (/cloud|internet|vpc|region/.test(lower)) return 'cloud';
  if (/client|browser|user|mobile|app|device|curl|host\s*a/.test(lower)) return 'client';
  return 'server';
}

function detectProtocol(text: string): { protocol: string; osiLayer: string } {
  const upper = text.toUpperCase();
  if (/\bSYN\b|\bACK\b|\bFIN\b|\bTCP\b/.test(upper)) return { protocol: 'TCP', osiLayer: 'L4 Transport' };
  if (/\bUDP\b/.test(upper)) return { protocol: 'UDP', osiLayer: 'L4 Transport' };
  if (/\bTLS\b|\bSSL\b|HELLO|CERT/.test(upper)) return { protocol: 'TLS', osiLayer: 'L6 Presentation' };
  if (/\bHTTPS\b/.test(upper)) return { protocol: 'HTTPS', osiLayer: 'L7 Application' };
  if (/\bHTTP\b|\bGET\b|\bPOST\b|\bPUT\b|\bREST\b/.test(upper)) return { protocol: 'HTTP', osiLayer: 'L7 Application' };
  if (/\bDNS\b|\bA RECORD\b|\bNS\b|\bQUERY\b/.test(upper)) return { protocol: 'DNS', osiLayer: 'L7 Application' };
  if (/\bGRPC\b|\bRPC\b/.test(upper)) return { protocol: 'gRPC', osiLayer: 'L7 RPC' };
  if (/\bSQL\b|\bPOSTGRES\b|\bMYSQL\b|\bDB\b|\bINSERT\b|\bSELECT\b/.test(upper)) return { protocol: 'SQL', osiLayer: 'L7 Data' };
  if (/\bREDIS\b|\bCACHE\b/.test(upper)) return { protocol: 'REDIS', osiLayer: 'L7 Cache' };
  if (/\bWS\b|\bWEBSOCKET\b/.test(upper)) return { protocol: 'WebSocket', osiLayer: 'L7 Realtime' };
  if (/\bARP\b|\bMAC\b/.test(upper)) return { protocol: 'ARP', osiLayer: 'L2 Data Link' };
  if (/\bICMP\b|\bPING\b|\bIP\b|\bROUTE\b/.test(upper)) return { protocol: 'IP/ICMP', osiLayer: 'L3 Network' };
  if (/\bJWT\b|\bOAUTH\b|\bTOKEN\b/.test(upper)) return { protocol: 'OAuth2', osiLayer: 'L7 Auth' };
  if (/\bKAFKA\b|\bQUEUE\b|\bEVENT\b/.test(upper)) return { protocol: 'AMQP/Kafka', osiLayer: 'L7 Messaging' };
  return { protocol: 'PACKET', osiLayer: 'L7 Message' };
}

function layoutNodes(nodes: NetNode[]): NetNode[] {
  const count = nodes.length;
  if (count === 0) return nodes;
  if (count === 1) return [{ ...nodes[0], x: 500, y: 270 }];
  if (count === 2) {
    return [
      { ...nodes[0], x: 240, y: 270 },
      { ...nodes[1], x: 760, y: 270 },
    ];
  }
  // Elliptical layout for 3+ nodes prevents edges from cutting through intermediate nodes
  const cx = 500;
  const cy = 275;
  const rx = count <= 4 ? 330 : 365;
  const ry = count <= 4 ? 145 : 175;
  return nodes.map((n, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
    return {
      ...n,
      x: Math.round(cx + rx * Math.cos(angle)),
      y: Math.round(cy + ry * Math.sin(angle)),
    };
  });
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'node';
}

/**
 * Parses Docker Compose, Kubernetes YAML, or OpenAPI specs into arrow lines if detected.
 */
function preprocessStructuredInfra(trimmed: string): string | null {
  // 1. Docker Compose: services: + service blocks + depends_on
  if (/^services\s*:/m.test(trimmed)) {
    const lines = trimmed.split(/\r?\n/);
    const services: string[] = [];
    const deps: Array<{ from: string; to: string }> = [];
    let currentSvc: string | null = null;
    let inDepends = false;

    for (const raw of lines) {
      const mSvc = raw.match(/^  ([a-zA-Z0-9_-]+)\s*:\s*$/);
      if (mSvc) {
        currentSvc = mSvc[1];
        services.push(currentSvc);
        inDepends = false;
        continue;
      }
      if (currentSvc && /^\s{4}depends_on\s*:/.test(raw)) {
        inDepends = true;
        continue;
      }
      if (currentSvc && inDepends) {
        const mDep = raw.match(/^\s{6}-\s*([a-zA-Z0-9_-]+)/) || raw.match(/^\s{6}([a-zA-Z0-9_-]+)\s*:/);
        if (mDep) {
          deps.push({ from: currentSvc, to: mDep[1] });
          continue;
        }
        if (/^\s{4}[a-zA-Z0-9_-]+\s*:/.test(raw)) inDepends = false;
      }
    }

    if (services.length > 0) {
      const flow: string[] = [`# Docker Compose Service Topology`, `Client -> ${services[0]}: HTTP Request`];
      for (const d of deps) {
        flow.push(`${d.from} -> ${d.to}: Internal Service Call`);
      }
      if (deps.length === 0 && services.length > 1) {
        for (let i = 0; i < services.length - 1; i++) {
          flow.push(`${services[i]} -> ${services[i + 1]}: Docker Bridge Network`);
        }
      }
      return flow.join('\n');
    }
  }

  // 2. Kubernetes YAML (kind: Ingress / Service / Deployment)
  if (/^kind\s*:\s*(Ingress|Service|Deployment)/m.test(trimmed)) {
    const names = Array.from(trimmed.matchAll(/^\s*name\s*:\s*([a-zA-Z0-9_-]+)/gm)).map((m) => m[1]);
    const unique = Array.from(new Set(names)).slice(0, 5);
    if (unique.length >= 1) {
      const svc = unique[0];
      return `# Kubernetes Service Routing
Client -> Ingress Controller: HTTPS External Traffic
Ingress Controller -> ${svc} Service: ClusterIP Route
${svc} Service -> ${svc} Pod: Load-balance port 8080
${svc} Pod -> Client: HTTP 200 OK`;
    }
  }

  // 3. OpenAPI spec (openapi: + paths:)
  if (/^openapi\s*:/m.test(trimmed) && /^paths\s*:/m.test(trimmed)) {
    const paths = Array.from(trimmed.matchAll(/^\s{2}(\/[^\s:]+)\s*:/gm)).map((m) => m[1]).slice(0, 4);
    if (paths.length > 0) {
      const flow = ['# OpenAPI Endpoint Flow'];
      for (const p of paths) {
        flow.push(`Client -> API Gateway: Request ${p}`);
        flow.push(`API Gateway -> Backend Service: Dispatch ${p}`);
      }
      return flow.join('\n');
    }
  }

  return null;
}

/**
 * Parses arbitrary docs, Markdown, Mermaid diagrams, arrow syntax, or natural-language steps
 * into a structured animated NetDiagram completely offline.
 */
export function parseDocumentToNetworkDiagram(inputText: string): NetDiagram {
  const trimmed = inputText.trim();
  if (!trimmed) {
    return NETWORK_PRESETS[0].diagram;
  }

  const structured = preprocessStructuredInfra(trimmed);
  const sourceText = structured ?? trimmed;

  // Extract title from Markdown heading if present
  const lines = sourceText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let title = 'Document Network Flow Visualization';
  const headingLine = lines.find((l) => l.startsWith('#'));
  if (headingLine) {
    title = headingLine.replace(/^#+\s*/, '').trim();
  }

  const nodeMap = new Map<string, NetNode>();
  const ensureNode = (rawName: string): NetNode => {
    const clean = rawName.replace(/^[`*"'\[]+|[`*"'\]]+$/g, '').trim();
    const id = slugify(clean);
    if (!nodeMap.has(id)) {
      nodeMap.set(id, {
        id,
        label: clean.length > 22 ? `${clean.slice(0, 20)}..` : clean,
        role: detectRole(clean),
        x: 500,
        y: 270,
        subtitle: detectRole(clean).toUpperCase(),
        initialState: 'READY',
      });
    }
    return nodeMap.get(id)!;
  };

  const rawSteps: Array<{
    from: NetNode;
    to: NetNode;
    msg: string;
    rawLine: string;
  }> = [];

  for (const line of lines) {
    if (line.startsWith('#') || line.startsWith('```') || /^(sequenceDiagram|flowchart|graph)\b/i.test(line)) {
      continue;
    }
    const cleanLine = line.replace(/^\d+[.)]\s*/, '').replace(/^[-*•]\s*/, '').trim();

    // Pattern 1: Arrow syntax: "Client -> Server: SYN" or "A -->> B : message" or "A --> B |msg|"
    const arrowMatch = cleanLine.match(/^([A-Za-z0-9_ .\-/()]+?)\s*(?:-->>|-->|->>|->|=>|==>)\s*([A-Za-z0-9_ .\-/()]+?)(?:\s*[:|-]\s*(.+))?$/);
    if (arrowMatch) {
      const from = ensureNode(arrowMatch[1]);
      const to = ensureNode(arrowMatch[2]);
      const msg = (arrowMatch[3] || `${from.label} to ${to.label}`).trim();
      rawSteps.push({ from, to, msg, rawLine: cleanLine });
      continue;
    }

    // Pattern 2: Natural prose verbs: "<Actor> sends/queries/forwards/returns/connects ... to/from <Target>"
    const proseMatch = cleanLine.match(
      /^([A-Z]?[A-Za-z0-9_ .\-/]{2,32}?)\s+(?:sends?|queries?|forwards?|routes?|transmits?|pushes?|publishes?|calls?|connects?\s+to|authenticates?\s+with|reads?\s+from|writes?\s+to|responds?\s+(?:with|to)|returns?|delivers?|acks?)\s+(.+?)\s+(?:to|from|with|at|into|toward)\s+(?:the\s+)?([A-Za-z0-9_ .\-/]{2,32}?)(?:[.;,]|$)/i
    );
    if (proseMatch) {
      const from = ensureNode(proseMatch[1].replace(/^the\s+/i, ''));
      const to = ensureNode(proseMatch[3].replace(/^the\s+/i, ''));
      const msg = proseMatch[2].trim();
      rawSteps.push({ from, to, msg, rawLine: cleanLine });
      continue;
    }

    // Pattern 3: "<Actor> responds/replies to <Target> with <msg>"
    const replyMatch = cleanLine.match(
      /^([A-Z]?[A-Za-z0-9_ .\-/]{2,30}?)\s+(?:responds?|replies?)\s+to\s+(?:the\s+)?([A-Za-z0-9_ .\-/]{2,30}?)\s+(?:with\s+)?(.+)$/i
    );
    if (replyMatch) {
      const from = ensureNode(replyMatch[1]);
      const to = ensureNode(replyMatch[2]);
      rawSteps.push({ from, to, msg: replyMatch[3].trim(), rawLine: cleanLine });
      continue;
    }
  }

  // Fallback keyword matching to built-in concepts if user typed a short concept prompt
  if (rawSteps.length === 0) {
    const lower = trimmed.toLowerCase();
    if (/oauth|pkce|oidc|authorization\s*code/.test(lower)) {
      return parseDocumentToNetworkDiagram(`# OAuth 2.0 Authorization Code + PKCE Flow
1. Browser -> Auth Server: GET /authorize (client_id, code_challenge)
2. Auth Server -> Browser: 302 Redirect with authorization_code
3. Browser -> Auth Server: POST /token (code, code_verifier)
4. Auth Server -> Browser: 200 OK (access_token JWT, refresh_token)
5. Browser -> Resource API: GET /api/data (Authorization: Bearer JWT)
6. Resource API -> Browser: 200 OK protected JSON payload`);
    }
    if (/arp|nat|routing|subnet|mac\s*address|ttl/.test(lower)) {
      return { ...NETWORK_PRESETS[1].diagram, sourceKind: 'doc-parser' };
    }
    if (/tcp|handshake|syn/.test(lower)) return { ...NETWORK_PRESETS[0].diagram, sourceKind: 'doc-parser' };
    if (/dns|domain|nameserver/.test(lower)) return { ...NETWORK_PRESETS[2].diagram, sourceKind: 'doc-parser' };
    if (/tls|ssl|https|cert/.test(lower)) return { ...NETWORK_PRESETS[4].diagram, sourceKind: 'doc-parser' };
    if (/microservice|gateway|cache|load\s*balanc|redis|waf/.test(lower)) {
      return { ...NETWORK_PRESETS[3].diagram, sourceKind: 'doc-parser' };
    }
    if (/websocket|ws\b|duplex/.test(lower)) {
      return parseDocumentToNetworkDiagram(`# WebSocket Upgrade & Full-Duplex Frames
1. Browser -> Reverse Proxy: HTTP GET /ws (Upgrade: websocket, Sec-WebSocket-Key)
2. Reverse Proxy -> App Server: Forward HTTP/1.1 Upgrade handshake
3. App Server -> Browser: HTTP 101 Switching Protocols (Sec-WebSocket-Accept)
4. Browser -> App Server: WebSocket Text Frame (FIN=1, Masked, "subscribe:btc")
5. App Server -> Browser: WebSocket Push Frame (Unmasked, "price:94200")`);
    }

    // Generic concept extraction: extract capitalized or technical nouns as nodes in a sequential pipeline
    const knownTerms = trimmed.match(
      /\b(Client|Browser|User|DNS|Firewall|WAF|Router|Switch|Load Balancer|Gateway|API|Server|Auth|Cache|Redis|Database|Postgres|Queue|Kafka|Worker|CDN)\b/gi
    );
    const uniqueNames = Array.from(new Set((knownTerms || ['Client', 'Router', 'Server']).map((s) => s.trim())));
    if (uniqueNames.length < 2) uniqueNames.push('Server');
    const nodes = uniqueNames.map((n) => ensureNode(n));
    for (let i = 0; i < nodes.length - 1; i++) {
      rawSteps.push({
        from: nodes[i],
        to: nodes[i + 1],
        msg: `Forward request (${i + 1})`,
        rawLine: `${nodes[i].label} communicates with ${nodes[i + 1].label}`,
      });
    }
    rawSteps.push({
      from: nodes[nodes.length - 1],
      to: nodes[0],
      msg: 'Return response',
      rawLine: `${nodes[nodes.length - 1].label} returns response to ${nodes[0].label}`,
    });
  }

  const laidOutNodes = layoutNodes(Array.from(nodeMap.values()));
  const nodeIp = new Map<string, string>();
  const nodeMac = new Map<string, string>();
  laidOutNodes.forEach((n, idx) => {
    const oct = 10 + idx;
    nodeIp.set(n.id, `10.0.${idx + 1}.${oct}`);
    nodeMac.set(n.id, `aa:bb:cc:00:01:${oct.toString(16).padStart(2, '0')}`);
    if (!n.subtitle) n.subtitle = `10.0.${idx + 1}.${oct}`;
  });

  // Build unique edges
  const edgeMap = new Map<string, NetEdge>();
  let seqNum = 1000;
  const steps: NetStep[] = rawSteps.map((st, idx) => {
    const pairKey = [st.from.id, st.to.id].sort().join('__');
    const proto = detectProtocol(`${st.msg} ${st.rawLine}`);
    if (!edgeMap.has(pairKey)) {
      edgeMap.set(pairKey, {
        id: `edge_${pairKey}`,
        from: st.from.id,
        to: st.to.id,
        protocol: proto.protocol,
        bidirectional: true,
      });
    }
    const srcIp = nodeIp.get(st.from.id) ?? '10.0.1.10';
    const dstIp = nodeIp.get(st.to.id) ?? '10.0.2.20';
    const srcMac = nodeMac.get(st.from.id) ?? 'aa:bb:cc:00:01:0a';
    const dstMac = nodeMac.get(st.to.id) ?? 'aa:bb:cc:00:01:0b';
    const ttl = Math.max(1, 64 - idx);
    const bytes = Math.max(24, st.msg.length * 4);
    const prevSeq = seqNum;
    seqNum += bytes;

    const l4Fields: Record<string, string> =
      proto.protocol === 'DNS' || proto.protocol === 'UDP'
        ? { SrcPort: `${50000 + idx}`, DstPort: '53', Protocol: 'UDP', Length: `${bytes} B` }
        : {
            SrcPort: `${51000 + idx}`,
            DstPort: proto.protocol === 'SQL' ? '5432' : proto.protocol === 'REDIS' ? '6379' : '443',
            Seq: `${prevSeq} -> ${seqNum}`,
            Flags: 'PSH, ACK',
          };

    return {
      index: idx,
      title: `${st.from.label} -> ${st.to.label}`,
      description: st.rawLine,
      technicalDetail: `Hop ${idx + 1}: ${st.from.label} (${srcIp}) transmits ${proto.protocol} segment (${bytes} B) to ${st.to.label} (${dstIp}), TTL=${ttl}.`,
      fromId: st.from.id,
      toId: st.to.id,
      protocol: proto.protocol,
      osiLayer: proto.osiLayer,
      packetLabel: st.msg.length > 36 ? `${st.msg.slice(0, 33)}...` : st.msg,
      wireFrame: {
        l2: { SrcMAC: srcMac, DstMAC: dstMac, EtherType: proto.protocol === 'ARP' ? '0x0806' : '0x0800' },
        l3: { SrcIP: srcIp, DstIP: dstIp, TTL: `${ttl}`, Proto: proto.protocol === 'DNS' || proto.protocol === 'UDP' ? '17 (UDP)' : '6 (TCP)' },
        l4: l4Fields,
        l7: { Message: st.msg, Protocol: proto.protocol },
        changedFields: ['SrcMAC', 'DstMAC', 'TTL', 'Seq', 'Message'],
      },
      nodeTables: {
        [st.from.id]: {
          title: `${st.from.label} State`,
          rows: [
            { key: 'Interface IP', value: srcIp },
            { key: 'Last Sent', value: `${proto.protocol} (${bytes} B)`, highlight: true },
          ],
        },
        [st.to.id]: {
          title: `${st.to.label} State`,
          rows: [
            { key: 'Interface IP', value: dstIp },
            { key: 'Last Recv', value: st.msg.slice(0, 28), highlight: true },
          ],
        },
      },
      payload: st.msg,
      nodeStates: {
        [st.from.id]: `TX:${proto.protocol}`,
        [st.to.id]: `RX:${proto.protocol}`,
      },
      latencyMs: 5 + ((idx * 7) % 18),
      status: /error|fail|deny|block|drop/i.test(st.rawLine)
        ? 'error'
        : /ack|ok|200|201|commit|valid|established|hit|return/i.test(st.rawLine)
          ? 'success'
          : 'info',
    };
  });

  return {
    title,
    summary: `Parsed ${laidOutNodes.length} network entities and ${steps.length} animated protocol steps from your input.`,
    sourceKind: 'doc-parser',
    nodes: laidOutNodes,
    edges: Array.from(edgeMap.values()),
    steps,
  };
}

export type ChaosScenario = 'normal' | 'packet-loss' | 'timeout' | 'tls-error';

export function applyChaosScenario(diagram: NetDiagram, scenario: ChaosScenario): NetDiagram {
  if (scenario === 'normal' || diagram.steps.length === 0) return diagram;

  const targetIdx = Math.min(1, diagram.steps.length - 1);
  const refStep = diagram.steps[targetIdx];
  const nextSteps: NetStep[] = [];

  diagram.steps.forEach((st, i) => {
    if (i !== targetIdx) {
      nextSteps.push({ ...st, index: nextSteps.length });
      return;
    }

    if (scenario === 'packet-loss') {
      nextSteps.push({
        ...st,
        index: nextSteps.length,
        title: `${st.title} [PACKET DROPPED]`,
        description: `Simulated packet loss on link ${st.fromId} → ${st.toId}. Timeout waiting for ACK.`,
        packetLabel: `✕ DROPPED (${st.packetLabel})`,
        nodeStates: { ...(st.nodeStates || {}), [st.fromId]: 'RTO_TIMEOUT', [st.toId]: 'NO_PACKET' },
        latencyMs: 250,
        status: 'error',
      });
      nextSteps.push({
        ...st,
        index: nextSteps.length,
        title: `${st.title} [RETRANSMIT]`,
        description: `Sender triggers retransmission after RTO backoff and successfully delivers packet.`,
        packetLabel: `↻ RETRY: ${st.packetLabel}`,
        nodeStates: { ...(st.nodeStates || {}), [st.fromId]: 'RETRANSMIT', [st.toId]: 'ACK_RECOVERED' },
        latencyMs: (st.latencyMs ?? 12) + 45,
        status: 'warning',
      });
    } else if (scenario === 'timeout') {
      nextSteps.push({
        ...st,
        index: nextSteps.length,
        title: `${st.title} [504 TIMEOUT]`,
        description: `Upstream node ${st.toId} timed out after 3000ms. Circuit breaker opens and returns fallback.`,
        packetLabel: '504 Gateway Timeout',
        nodeStates: { ...(st.nodeStates || {}), [st.toId]: 'CIRCUIT_OPEN' },
        latencyMs: 3000,
        status: 'error',
      });
      nextSteps.push({
        index: nextSteps.length,
        title: `${refStep.toId} -> ${refStep.fromId} (Fallback)`,
        description: `Edge returns degraded cached response while circuit breaker cools down.`,
        fromId: refStep.toId,
        toId: refStep.fromId,
        protocol: 'HTTP',
        osiLayer: 'L7 Resilience',
        packetLabel: '200 OK (Stale Fallback)',
        nodeStates: { [refStep.fromId]: 'DEGRADED_OK', [refStep.toId]: 'CIRCUIT_OPEN' },
        latencyMs: 8,
        status: 'warning',
      });
    } else if (scenario === 'tls-error') {
      nextSteps.push({
        ...st,
        index: nextSteps.length,
        title: `${st.title} [TLS CERT ALERT]`,
        description: `Handshake aborted: peer presented expired or untrusted X.509 certificate.`,
        protocol: 'TLS Alert',
        osiLayer: 'L6 Security',
        packetLabel: 'TLS Alert: bad_certificate (42)',
        nodeStates: { ...(st.nodeStates || {}), [st.fromId]: 'ABORTED', [st.toId]: 'CERT_EXPIRED' },
        latencyMs: 6,
        status: 'error',
      });
    }
  });

  return {
    ...diagram,
    title: `${diagram.title} (${scenario.toUpperCase()})`,
    steps: nextSteps,
  };
}

export interface OsiLayerItem {
  layer: string;
  name: string;
  detail: string;
  active: boolean;
}

export function getOsiEncapsulationStack(step: NetStep | undefined): OsiLayerItem[] {
  const proto = (step?.protocol || 'HTTP').toUpperCase();
  const osi = (step?.osiLayer || '').toUpperCase();
  const isL2 = osi.includes('L2') || proto === 'ARP';
  const isL3 = osi.includes('L3') || proto.includes('IP');
  const isL4 = osi.includes('L4') || proto === 'TCP' || proto === 'UDP';
  const isL6 = osi.includes('L6') || proto.includes('TLS') || proto.includes('HTTPS') || proto === 'X.509';
  const isL7 = !isL2 && !isL3 && !isL4;

  return [
    {
      layer: 'L7',
      name: 'Application',
      detail: isL7 ? `${proto}: ${step?.packetLabel || 'Payload'}` : '(Encapsulated / Control)',
      active: isL7,
    },
    {
      layer: 'L6',
      name: 'Presentation / TLS',
      detail: isL6 ? 'TLS 1.3 AES-256-GCM Record' : 'Plaintext / Passthrough',
      active: isL6,
    },
    {
      layer: 'L4',
      name: 'Transport',
      detail: proto === 'DNS' || proto === 'UDP' ? 'UDP Datagram (Src/Dst Port)' : 'TCP Segment (Seq / Ack / Flags)',
      active: isL4 || isL6 || isL7,
    },
    {
      layer: 'L3',
      name: 'Network',
      detail: `IPv4 Packet (TTL=64, ${step?.fromId || 'src'} → ${step?.toId || 'dst'})`,
      active: isL3 || isL4 || isL6 || isL7,
    },
    {
      layer: 'L2',
      name: 'Data Link',
      detail: isL2 ? 'Ethernet / ARP Broadcast Frame' : 'Ethernet II Frame (MAC → MAC)',
      active: true,
    },
  ];
}

export function diagramToMermaid(diagram: NetDiagram): string {
  const lines = ['sequenceDiagram'];
  for (const n of diagram.nodes) {
    lines.push(`    participant ${n.id} as ${n.label}`);
  }
  for (const st of diagram.steps) {
    lines.push(`    ${st.fromId}->>${st.toId}: [${st.protocol}] ${st.packetLabel}`);
  }
  return lines.join('\n');
}
