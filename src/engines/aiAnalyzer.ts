import type {
  AiProviderConfig,
  CodeAnalysisReport,
  CodeDiagnostic,
  CodeLanguage,
  NetDiagram,
} from '../types';

const NETWORK_SYSTEM_PROMPT = `You are a senior network & systems protocol architect creating deep, Wireshark-grade interactive visualizations.
Given a user document, protocol spec, or networking concept, return ONLY valid JSON matching this TypeScript type:
{
  "title": string,
  "summary": string,
  "nodes": [{ "id": string, "label": string, "role": "client"|"dns"|"firewall"|"loadbalancer"|"gateway"|"server"|"auth"|"cache"|"database"|"router"|"queue"|"cloud", "x": number (80..920), "y": number (80..480), "subtitle": string (e.g. IP/subnet), "initialState": string }],
  "edges": [{ "id": string, "from": string, "to": string, "protocol": string, "bidirectional": boolean }],
  "steps": [{
    "index": number,
    "title": string,
    "description": string,
    "technicalDetail": string (deep protocol mechanics: seq/ack math, TTL changes, cache lookups, crypto/routing table decisions),
    "fromId": string,
    "toId": string,
    "protocol": string,
    "osiLayer": string,
    "packetLabel": string,
    "wireFrame": {
      "l2": Record<string,string> (SrcMAC, DstMAC, EtherType),
      "l3": Record<string,string> (SrcIP, DstIP, TTL, Proto),
      "l4": Record<string,string> (SrcPort, DstPort, Seq, Ack, Flags, Window),
      "l7": Record<string,string> (decoded application/DNS/TLS/HTTP/SQL fields),
      "changedFields": string[] (which header keys mutated at this hop)
    },
    "nodeTables": Record<string, { "title": string, "rows": [{ "key": string, "value": string, "highlight": boolean }] }>,
    "payload": string,
    "nodeStates": Record<string,string>,
    "latencyMs": number,
    "status": "info"|"success"|"warning"|"error"
  }]
}
Include concrete IPs, ports, TTL decrements, sequence numbers, and live node routing/NAT/cache tables. Keep coordinates inside x: 90..910, y: 90..460, max 8 nodes, 5..10 detailed steps. Output ONLY raw JSON without markdown fences.`;

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : text).trim();
}

export async function checkServerAiStatus(): Promise<{ hasServerGeminiKey: boolean; defaultModel: string }> {
  try {
    const resp = await fetch('/api/ai-status');
    if (resp.ok) {
      return (await resp.json()) as { hasServerGeminiKey: boolean; defaultModel: string };
    }
  } catch {
    // static build fallback
  }
  return { hasServerGeminiKey: false, defaultModel: 'gemini-flash-latest' };
}

async function callGemini(
  prompt: string,
  config: AiProviderConfig,
  hasServerKey: boolean,
  responseMimeType?: string
): Promise<string> {
  const model = config.model || 'gemini-flash-latest';

  // Prefer local Vite proxy when server key exists or no client key was supplied
  if (hasServerKey || !config.apiKey.trim()) {
    const proxyResp = await fetch('/api/gemini-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        model,
        apiKey: config.apiKey.trim() || undefined,
        responseMimeType,
      }),
    });
    if (!proxyResp.ok) {
      const errBody = await proxyResp.text();
      throw new Error(`Gemini API error (${proxyResp.status}): ${errBody.slice(0, 180)}`);
    }
    const json = (await proxyResp.json()) as any;
    return json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  }

  const candidateModels = Array.from(
    new Set([model, 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemma-4-26b-a4b-it'])
  );
  let lastStatus = 500;
  let lastBody = '';
  for (const candidate of candidateModels) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          ...(responseMimeType && !candidate.startsWith('gemma-') ? { responseMimeType } : {}),
        },
      }),
    });
    lastStatus = resp.status;
    lastBody = await resp.text();
    if (resp.ok) {
      const json = JSON.parse(lastBody) as any;
      return json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    }
    if (resp.status !== 429 && resp.status !== 404) break;
  }
  throw new Error(`Gemini API error (${lastStatus}): ${lastBody.slice(0, 180)}`);
}

export async function analyzeDocWithAi(
  docText: string,
  config: AiProviderConfig,
  hasServerKey = false
): Promise<NetDiagram> {
  if (!hasServerKey && !config.apiKey.trim()) {
    throw new Error('No API key configured. Add a Gemini or OpenAI key in Settings.');
  }

  let rawText = '';
  if (config.provider === 'gemini') {
    rawText = await callGemini(
      `${NETWORK_SYSTEM_PROMPT}\n\nDOCUMENT / CONCEPT:\n${docText}`,
      config,
      hasServerKey,
      'application/json'
    );
  } else {
    const base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    const resp = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model || 'gpt-4o-mini',
        temperature: 0.2,
        messages: [
          { role: 'system', content: NETWORK_SYSTEM_PROMPT },
          { role: 'user', content: docText },
        ],
      }),
    });
    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`OpenAI API error (${resp.status}): ${errBody.slice(0, 180)}`);
    }
    const json = (await resp.json()) as any;
    rawText = json?.choices?.[0]?.message?.content ?? '';
  }

  const parsed = JSON.parse(extractJson(rawText)) as Omit<NetDiagram, 'sourceKind'>;
  if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.steps) || parsed.nodes.length === 0) {
    throw new Error('AI response did not contain valid nodes and steps.');
  }

  return {
    ...parsed,
    sourceKind: 'ai',
  };
}

export async function explainCodeStepWithAi(
  language: string,
  code: string,
  line: number,
  stepDescription: string,
  config: AiProviderConfig,
  hasServerKey = false
): Promise<string> {
  if (!hasServerKey && !config.apiKey.trim()) {
    throw new Error('No API key configured.');
  }
  const prompt = `You are a concise coding tutor.
Language: ${language}
Currently executing line ${line}: ${stepDescription}

Code:
${code}

Explain in 2-3 crisp sentences what just happened on line ${line}, how the data elements changed, and what happens next.`;

  if (config.provider === 'gemini') {
    return (await callGemini(prompt, config, hasServerKey)).trim();
  }

  const base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const resp = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: config.model || 'gpt-4o-mini',
      temperature: 0.2,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!resp.ok) throw new Error(`OpenAI API error (${resp.status})`);
  const json = (await resp.json()) as any;
  return (json?.choices?.[0]?.message?.content ?? '').trim();
}

async function requestCodeJsonFromAi(
  prompt: string,
  fallbackLanguage: CodeLanguage,
  config: AiProviderConfig,
  hasServerKey: boolean
): Promise<{ language: CodeLanguage; code: string; title: string }> {
  if (!hasServerKey && !config.apiKey.trim()) {
    throw new Error('No API key configured. Add a Gemini or OpenAI key in AI Settings.');
  }

  let rawText = '';
  if (config.provider === 'gemini') {
    rawText = await callGemini(prompt, config, hasServerKey, 'application/json');
  } else {
    const base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    const resp = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model || 'gpt-4o-mini',
        temperature: 0.2,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!resp.ok) throw new Error(`OpenAI API error (${resp.status})`);
    const json = (await resp.json()) as any;
    rawText = json?.choices?.[0]?.message?.content ?? '';
  }

  try {
    const parsed = JSON.parse(extractJson(rawText)) as {
      language?: string;
      title?: string;
      code?: string;
    };
    const lang = (
      parsed.language === 'python' || parsed.language === 'javascript' || parsed.language === 'java'
        ? parsed.language
        : fallbackLanguage
    ) as CodeLanguage;
    if (parsed.code && parsed.code.trim()) {
      return {
        language: lang,
        title: parsed.title || 'AI Generated Flow',
        code: parsed.code.trim(),
      };
    }
  } catch {
    const fence = rawText.match(/```(python|py|javascript|js|java)?\s*([\s\S]*?)```/i);
    if (fence && fence[2]?.trim()) {
      const rawLang = (fence[1] || '').toLowerCase();
      const detectedLang: CodeLanguage =
        rawLang === 'java'
          ? 'java'
          : rawLang === 'javascript' || rawLang === 'js'
            ? 'javascript'
            : rawLang === 'python' || rawLang === 'py'
              ? 'python'
              : fallbackLanguage;
      return {
        language: detectedLang,
        title: 'AI Generated Flow',
        code: fence[2].trim(),
      };
    }
  }

  throw new Error('Could not parse runnable code from AI response.');
}

const CODE_RULES = `- Keep the code concise (10-32 lines) and completely self-contained (no external libraries, no input() prompts).
- Include sample test data and print/console.log/System.out.println the final result.
- For Java, put everything inside a single \`public class Main\` with \`public static void main(String[] args)\` (avoid \`import\` statements; \`ArrayList\`, \`HashMap\`, \`HashSet\`, \`Stack\`, \`Arrays\`, \`Math\` are built-in).
- Return ONLY valid JSON with this shape:
{ "language": "python" | "javascript" | "java", "title": string, "code": string }`;

export async function generateCodeFromPrompt(
  userPrompt: string,
  preferredLanguage: CodeLanguage,
  config: AiProviderConfig,
  hasServerKey = false
): Promise<{ language: CodeLanguage; code: string; title: string }> {
  const prompt = `You are a coding teacher creating concise, runnable educational code for step-by-step execution visualization.
User request: "${userPrompt}"
Default language (unless the user explicitly asked for Python, JavaScript, or Java): ${preferredLanguage}

Rules:
${CODE_RULES}`;
  return requestCodeJsonFromAi(prompt, preferredLanguage, config, hasServerKey);
}

export async function modifyOrConvertCodeWithAi(
  existingCode: string,
  currentLanguage: CodeLanguage,
  instruction: string,
  config: AiProviderConfig,
  hasServerKey = false
): Promise<{ language: CodeLanguage; code: string; title: string }> {
  const prompt = `You are modifying or converting existing runnable code for step-by-step execution visualization.
Current language: ${currentLanguage}
User instruction: "${instruction}"

Current code:
${existingCode}

Rules:
${CODE_RULES}`;
  return requestCodeJsonFromAi(prompt, currentLanguage, config, hasServerKey);
}

export async function generateEdgeCaseForCode(
  existingCode: string,
  currentLanguage: CodeLanguage,
  config: AiProviderConfig,
  hasServerKey = false
): Promise<{ language: CodeLanguage; code: string; title: string }> {
  const prompt = `Keep the exact algorithm/function in this ${currentLanguage} code, but update its sample test inputs at the call site to test a tricky edge case (e.g., reverse-sorted, duplicates, boundary target, empty/single item, or worst-case input).
Current code:
${existingCode}

Rules:
${CODE_RULES}`;
  return requestCodeJsonFromAi(prompt, currentLanguage, config, hasServerKey);
}

export async function analyzeAndFixCodeWithAi(
  code: string,
  language: CodeLanguage,
  localDiagnostics: CodeDiagnostic[],
  userPrompt: string,
  config: AiProviderConfig,
  hasServerKey = false
): Promise<CodeAnalysisReport> {
  if (!hasServerKey && !config.apiKey.trim()) {
    throw new Error('No API key configured. Add a Gemini or OpenAI key in AI Settings.');
  }

  const numberedCode = code
    .split(/\r?\n/)
    .map((l, i) => `${i + 1}: ${l}`)
    .join('\n');

  const diagSummary =
    localDiagnostics.length > 0
      ? localDiagnostics.map((d) => `- Line ${d.line} [${d.severity}/${d.source}]: ${d.message}`).join('\n')
      : '(None detected locally)';

  const prompt = `You are a senior static-analysis & debugging assistant inspecting live ${language} code inside an educational IDE.
User request: "${userPrompt || 'Analyze this code, find any syntax, runtime, or logic bugs, and provide a clean fix if needed.'}"

Live IDE Code (with 1-based line numbers):
${numberedCode}

Local Diagnostics Already Detected:
${diagSummary}

Return ONLY valid JSON matching this schema:
{
  "summary": string (1-2 crisp sentences summarizing code health or the exact bug found),
  "issues": [
    {
      "line": number (1-based line number),
      "severity": "error" | "warning" | "info",
      "message": string (clear explanation of the bug or improvement),
      "suggestion": string (how to fix it)
    }
  ],
  "fixedCode": string | null (full corrected runnable ${language} code without line numbers if any bug/improvement applies, or null if code is already bug-free)
}`;

  let rawText = '';
  if (config.provider === 'gemini') {
    rawText = await callGemini(prompt, config, hasServerKey, 'application/json');
  } else {
    const base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    const resp = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model || 'gpt-4o-mini',
        temperature: 0.2,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!resp.ok) throw new Error(`OpenAI API error (${resp.status})`);
    const json = (await resp.json()) as any;
    rawText = json?.choices?.[0]?.message?.content ?? '';
  }

  const parsed = JSON.parse(extractJson(rawText)) as {
    summary?: string;
    issues?: Array<{ line?: number; severity?: string; message?: string; suggestion?: string }>;
    fixedCode?: string | null;
  };

  const issues: CodeDiagnostic[] = (parsed.issues || []).map((it, idx) => ({
    id: `ai_${idx}_${it.line ?? 1}`,
    line: Math.max(1, Number(it.line) || 1),
    severity: it.severity === 'error' || it.severity === 'warning' ? it.severity : 'info',
    source: 'ai',
    message: it.message || 'Code review finding',
    suggestion: it.suggestion,
  }));

  return {
    summary: parsed.summary || (issues.length ? `Found ${issues.length} issue(s).` : 'No bugs found.'),
    issues,
    fixedCode: parsed.fixedCode && parsed.fixedCode.trim() ? parsed.fixedCode.trim() : undefined,
  };
}
