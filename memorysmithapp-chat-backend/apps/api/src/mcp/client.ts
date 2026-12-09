/**
 * The chat as a client of the MemorySmith MCP server of its environment, with
 * the person's own token (ADR-009). The tools are read from the server at the
 * start of every run and never kept, so a tool the server adds reaches the
 * next run with no change to the chat (RN-MCP-001).
 */

export interface McpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  /** What the server declares in `annotations.readOnlyHint`: a tool not declared read-only writes. */
  readonly readOnly: boolean;
}

export interface ToolOutcome {
  readonly text: string;
  readonly isError: boolean;
}

export interface McpSession {
  /** What the server tells every client in its answer to `initialize`. */
  readonly instructions: string;
  readonly tools: readonly McpTool[];
  call(name: string, args: unknown, signal?: AbortSignal): Promise<ToolOutcome>;
}

export interface Mcp {
  open(accessToken: string): Promise<McpSession>;
}

export class McpError extends Error {}

/** The most characters of a tool result the model reads; the rest is cut, saying so. */
export const RESULT_LIMIT = 100_000;

const PROTOCOL = '2025-06-18';

function resultOf(body: string, contentType: string, id: number): Record<string, unknown> {
  const messages: unknown[] = [];
  if (contentType.includes('text/event-stream')) {
    for (const line of body.split('\n')) {
      if (line.startsWith('data:')) {
        try {
          messages.push(JSON.parse(line.slice(5).trim()));
        } catch {
          // A line of the stream that is not JSON is not an answer.
        }
      }
    }
  } else {
    messages.push(JSON.parse(body));
  }
  const answer = messages.find((m) => (m as { id?: unknown })?.id === id) as Record<string, unknown> | undefined;
  if (!answer) throw new McpError('The MemorySmith MCP server gave no answer.');
  return answer;
}

export function textOf(result: Record<string, unknown>): string {
  const content = Array.isArray(result['content']) ? (result['content'] as Record<string, unknown>[]) : [];
  const text = content
    .map((item) => (item['type'] === 'text' && typeof item['text'] === 'string' ? item['text'] : JSON.stringify(item)))
    .join('\n');
  return text.length > RESULT_LIMIT ? `${text.slice(0, RESULT_LIMIT)}\n\n[The chat cut this result at ${RESULT_LIMIT} characters.]` : text;
}

export function mcpOf(memorysmithMcp: string, fetchImpl: typeof fetch = fetch): Mcp {
  return {
    async open(accessToken) {
      let next = 0;
      const rpc = async (method: string, params: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> => {
        next += 1;
        const id = next;
        const response = await fetchImpl(`${memorysmithMcp}/mcp`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${accessToken}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': PROTOCOL,
          },
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
          signal: signal ?? AbortSignal.timeout(60_000),
        });
        if (response.status === 401) throw new McpError('MemorySmith did not accept the token: sign in again.');
        if (!response.ok) throw new McpError(`The MemorySmith MCP server answered ${response.status}.`);
        return resultOf(await response.text(), response.headers.get('content-type') ?? '', id);
      };

      const init = await rpc('initialize', {
        protocolVersion: PROTOCOL,
        capabilities: {},
        clientInfo: { name: 'memorysmith-chat', version: '1' },
      });
      if (init['error']) throw new McpError('The MemorySmith MCP server refused to start a session.');
      const instructions = String((init['result'] as Record<string, unknown> | undefined)?.['instructions'] ?? '');

      const tools: McpTool[] = [];
      let cursor: string | undefined;
      do {
        const answer = await rpc('tools/list', cursor ? { cursor } : {});
        const result = (answer['result'] ?? {}) as Record<string, unknown>;
        for (const tool of (result['tools'] ?? []) as Record<string, unknown>[]) {
          tools.push({
            name: String(tool['name']),
            description: String(tool['description'] ?? ''),
            inputSchema: (tool['inputSchema'] as Record<string, unknown>) ?? { type: 'object', properties: {} },
            readOnly: (tool['annotations'] as Record<string, unknown> | undefined)?.['readOnlyHint'] === true,
          });
        }
        cursor = typeof result['nextCursor'] === 'string' ? result['nextCursor'] : undefined;
      } while (cursor);

      return {
        instructions,
        tools,
        async call(name, args, signal) {
          try {
            const answer = await rpc('tools/call', { name, arguments: args ?? {} }, signal);
            if (answer['error']) {
              const error = answer['error'] as { message?: string };
              return { text: error.message ?? 'The tool failed.', isError: true };
            }
            const result = (answer['result'] ?? {}) as Record<string, unknown>;
            return { text: textOf(result), isError: result['isError'] === true };
          } catch (error) {
            return { text: error instanceof Error ? error.message : 'The tool failed.', isError: true };
          }
        },
      };
    },
  };
}
