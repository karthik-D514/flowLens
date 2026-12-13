import { parse } from 'acorn';
import type { CodeDiagnostic, CodeLanguage, TraceResult } from '../types';

function checkBalancedDelimiters(code: string, lang: CodeLanguage): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closing: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  const lines = code.split(/\r?\n/);
  for (let lIdx = 0; lIdx < lines.length; lIdx++) {
    const lineStr = lines[lIdx];
    const lineNo = lIdx + 1;
    let inQuote: string | null = null;

    for (let i = 0; i < lineStr.length; i++) {
      const ch = lineStr[i];
      if (inQuote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === inQuote) inQuote = null;
        continue;
      }
      if (lang === 'python' && ch === '#') break;
      if (lang !== 'python' && ch === '/' && lineStr[i + 1] === '/') break;
      if (ch === '"' || ch === "'") {
        inQuote = ch;
        continue;
      }
      if (pairs[ch]) {
        stack.push({ ch, line: lineNo });
      } else if (closing[ch]) {
        const top = stack[stack.length - 1];
        if (!top || top.ch !== closing[ch]) {
          diagnostics.push({
            id: `delim_unmatched_${lineNo}_${i}`,
            line: lineNo,
            severity: 'error',
            source: 'syntax',
            message: `Unmatched closing '${ch}'`,
            suggestion: `Check opening bracket or remove extra '${ch}'.`,
          });
        } else {
          stack.pop();
        }
      }
    }

    if (inQuote) {
      diagnostics.push({
        id: `unclosed_str_${lineNo}`,
        line: lineNo,
        severity: 'error',
        source: 'syntax',
        message: `Unclosed string literal (${inQuote})`,
        suggestion: `Add closing ${inQuote} at the end of the string.`,
      });
    }
  }

  for (const leftover of stack) {
    diagnostics.push({
      id: `delim_open_${leftover.line}_${leftover.ch}`,
      line: leftover.line,
      severity: 'error',
      source: 'syntax',
      message: `Unclosed '${leftover.ch}' opened on line ${leftover.line}`,
      suggestion: `Add matching '${pairs[leftover.ch]}'.`,
    });
  }

  return diagnostics;
}

function analyzeJavaScriptStatic(code: string): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  try {
    parse(code, { ecmaVersion: 'latest', locations: true });
  } catch (err: any) {
    const line = err?.loc?.line ?? 1;
    diags.push({
      id: `js_syntax_${line}`,
      line,
      severity: 'error',
      source: 'syntax',
      message: `SyntaxError: ${err?.message || 'Invalid JavaScript syntax'}`,
    });
  }

  const lines = code.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const lineNo = i + 1;
    if (/^if\s*\([^=<>!]+[^=!<>]=[^=][^)]*\)/.test(trimmed)) {
      diags.push({
        id: `js_assign_cond_${lineNo}`,
        line: lineNo,
        severity: 'warning',
        source: 'static',
        message: 'Assignment (=) inside if-condition; did you mean === ?',
        suggestion: 'Use === for comparison instead of =.',
      });
    }
    if (/^while\s*\(\s*true\s*\)/.test(trimmed) && !code.includes('break') && !code.includes('return')) {
      diags.push({
        id: `js_inf_loop_${lineNo}`,
        line: lineNo,
        severity: 'warning',
        source: 'static',
        message: 'Potential infinite while (true) loop without break or return.',
        suggestion: 'Add a break or return exit condition.',
      });
    }
  }
  return diags;
}

function analyzePythonStatic(code: string): CodeDiagnostic[] {
  const diags = checkBalancedDelimiters(code, 'python');
  const lines = code.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const lineNo = i + 1;
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Missing colon on block headers
    if (
      /^(def|class|if|elif|else|for|while|try|except|finally|with)\b/.test(trimmed) &&
      !trimmed.endsWith(':') &&
      !trimmed.includes('#')
    ) {
      // Check balanced parens on this line first (ignore multiline signatures)
      const openP = (trimmed.match(/\(/g) || []).length;
      const closeP = (trimmed.match(/\)/g) || []).length;
      if (openP === closeP) {
        diags.push({
          id: `py_colon_${lineNo}`,
          line: lineNo,
          severity: 'error',
          source: 'syntax',
          message: `Expected ':' at the end of '${trimmed.split(/\s+/)[0]}' statement.`,
          suggestion: 'Add a colon (:) at the end of the line.',
        });
      }
    }

    // Assignment inside if/elif/while
    if (/^(if|elif|while)\s+[^=:<>!]+(?<![!<>=])=(?!=)/.test(trimmed)) {
      diags.push({
        id: `py_assign_${lineNo}`,
        line: lineNo,
        severity: 'error',
        source: 'syntax',
        message: 'Invalid assignment (=) inside condition; use == for comparison.',
        suggestion: 'Replace = with ==.',
      });
    }

    // Mutable default arg warning
    if (/^def\s+\w+\([^)]*=\s*(\[\]|\{\})/.test(trimmed)) {
      diags.push({
        id: `py_mut_def_${lineNo}`,
        line: lineNo,
        severity: 'warning',
        source: 'static',
        message: 'Mutable default argument ([] or {}) is shared across calls.',
        suggestion: 'Use None as default and initialize inside the function.',
      });
    }

    // Unreachable statement right after return at same indent
    if (/^return\b/.test(trimmed) && i + 1 < lines.length) {
      const nextRaw = lines[i + 1];
      const nextTrimmed = nextRaw.trim();
      if (nextTrimmed && !nextTrimmed.startsWith('#') && !/^(elif|else|except|finally)\b/.test(nextTrimmed)) {
        const currIndent = raw.search(/\S/);
        const nextIndent = nextRaw.search(/\S/);
        if (nextIndent === currIndent) {
          diags.push({
            id: `py_unreach_${lineNo + 1}`,
            line: lineNo + 1,
            severity: 'warning',
            source: 'static',
            message: 'Unreachable code after return statement.',
          });
        }
      }
    }
  }
  return diags;
}

function analyzeJavaStatic(code: string): CodeDiagnostic[] {
  const diags = checkBalancedDelimiters(code, 'java');
  const lines = code.split(/\r?\n/);

  if (!/\bmain\s*\(\s*String\s*(\[\s*\]|\.\.\.)\s*\w+\s*\)/.test(code)) {
    diags.push({
      id: 'java_no_main',
      line: 1,
      severity: 'warning',
      source: 'static',
      message: 'No public static void main(String[] args) entry point detected.',
      suggestion: 'Add a main(String[] args) method to execute Java code.',
    });
  }

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const lineNo = i + 1;
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue;

    // Missing semicolon check on simple statements
    if (
      !/[;{}\)]$/.test(trimmed) &&
      !/^(public|private|protected|static|class|if|else|for|while|try|catch|finally|@)/.test(trimmed)
    ) {
      diags.push({
        id: `java_semi_${lineNo}`,
        line: lineNo,
        severity: 'error',
        source: 'syntax',
        message: 'Statement appears to be missing a trailing semicolon (;).',
        suggestion: 'Add ; at the end of the line.',
      });
    } else if (
      trimmed.endsWith(')') &&
      !/^(public|private|protected|static|if|else\s+if|for|while|switch|catch)\b/.test(trimmed) &&
      !/^\w+\s*\([^)]*\)\s*$/.test(trimmed) &&
      (trimmed.includes('=') || trimmed.includes('System.out.') || trimmed.includes('.add(') || trimmed.includes('return '))
    ) {
      diags.push({
        id: `java_semi_call_${lineNo}`,
        line: lineNo,
        severity: 'error',
        source: 'syntax',
        message: 'Missing semicolon (;) after statement.',
        suggestion: 'Add ; at the end of the statement.',
      });
    }

    // String == comparison warning
    if (/\w+\s*==\s*"[^"]*"/.test(trimmed) || /"[^"]*"\s*==\s*\w+/.test(trimmed)) {
      diags.push({
        id: `java_str_eq_${lineNo}`,
        line: lineNo,
        severity: 'warning',
        source: 'static',
        message: 'Comparing String with == checks reference equality, not content.',
        suggestion: 'Use .equals(...) instead of == for Strings.',
      });
    }
  }
  return diags;
}

export function analyzeCodeLocally(
  code: string,
  language: CodeLanguage,
  traceResult?: TraceResult | null
): CodeDiagnostic[] {
  let diags: CodeDiagnostic[] = [];
  if (language === 'javascript') diags = analyzeJavaScriptStatic(code);
  else if (language === 'python') diags = analyzePythonStatic(code);
  else diags = analyzeJavaStatic(code);

  // Merge runtime error from traceResult if present
  if (traceResult?.error) {
    const errStep =
      [...(traceResult.steps || [])].reverse().find((s) => s.event === 'exception') ||
      traceResult.steps[traceResult.steps.length - 1];
    const errLineMatch = traceResult.error.match(/line\s+(\d+)/i);
    const errLine = errLineMatch ? Number(errLineMatch[1]) : errStep?.line ?? 1;
    const alreadyHasSameLine = diags.some((d) => d.line === errLine && d.severity === 'error');
    if (!alreadyHasSameLine) {
      diags.unshift({
        id: `runtime_${errLine}`,
        line: errLine,
        severity: 'error',
        source: 'runtime',
        message: traceResult.error,
      });
    }
  }

  return diags;
}
