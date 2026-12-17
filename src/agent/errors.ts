// Kept apart from providers.ts so code that only runs the harness does not pull in the SDK.

export class ModelError extends Error {
  constructor(
    message: string,
    readonly kind: "refusal" | "truncated" | "http" | "parse",
  ) {
    super(message);
  }
}
