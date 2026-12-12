// Errors that services throw on purpose. Each one carries the HTTP status
// the client should receive, so services can say "not found" without knowing
// anything about Express. The central error handler turns them into responses.

class AppError extends Error {
  constructor(message, statusCode = 500, details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.details = details; // optional extra info, e.g. a list of invalid fields
  }
}

// 400: the request itself is malformed or missing required input.
class ValidationError extends AppError {
  constructor(message, details) {
    super(message, 400, details);
  }
}

// 404: the requested resource does not exist.
class NotFoundError extends AppError {
  constructor(message) {
    super(message, 404);
  }
}

// 422: the request is well-formed but breaks a business rule
// (e.g. outside the geofence, insufficient stock, credit limit exceeded).
class BusinessRuleError extends AppError {
  constructor(message, details) {
    super(message, 422, details);
  }
}

// 502: a service we depend on (e.g. the AI provider) failed or returned
// something unusable. Not the client's fault; the request itself was fine.
// `cause` keeps the original error for the server log; it is never sent to the client.
class UpstreamServiceError extends AppError {
  constructor(message, { cause } = {}) {
    super(message, 502);
    this.cause = cause;
  }
}

// 503: the feature cannot work right now (not configured, or rate-limited
// by the provider). Retrying later may succeed.
class ServiceUnavailableError extends AppError {
  constructor(message, { cause } = {}) {
    super(message, 503);
    this.cause = cause;
  }
}

module.exports = {
  AppError,
  ValidationError,
  NotFoundError,
  BusinessRuleError,
  UpstreamServiceError,
  ServiceUnavailableError,
};
