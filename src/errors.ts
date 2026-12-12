export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = code,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class UnauthorizedError extends ApiError {
  constructor() {
    super(401, "unauthorized");
  }
}

export class ForbiddenError extends ApiError {
  constructor(code = "forbidden") {
    super(403, code);
  }
}

export class NotFoundError extends ApiError {
  constructor(code = "not_found") {
    super(404, code);
  }
}

export class ConflictError extends ApiError {
  constructor(readonly current: unknown) {
    super(409, "revision_conflict");
  }
}

export class RateLimitError extends ApiError {
  constructor(readonly retryAfterSeconds: number) {
    super(429, "rate_limited");
  }
}

export class ValidationError extends ApiError {
  constructor(message: string) {
    super(400, "invalid_request", message);
  }
}
