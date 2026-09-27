// Booklet domain errors carry a stable code so that callers (CLI, MCP tools) can report them without parsing messages.
export class BookletError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'BookletError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}
