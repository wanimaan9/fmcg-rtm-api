// Runs when no route matched the request.
function notFoundHandler(req, res) {
  res.status(404).json({
    error: { message: `Route ${req.method} ${req.originalUrl} not found` },
  });
}

// Central error handler. Express recognises it as an error handler
// because it takes four arguments (err, req, res, next).
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Malformed JSON in the request body (thrown by express.json()).
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: { message: "Request body is not valid JSON" } });
  }

  // Errors we throw on purpose carry their own status code (e.g. 404, 422).
  const statusCode = err.statusCode || 500;

  if (statusCode >= 500 && statusCode !== 501) {
    // Log unexpected errors on the server, but never send internals to the client.
    console.error(err);
  }

  // Only errors we created on purpose (AppError) may show their message;
  // anything else that reaches here as a 5xx is an unexpected bug.
  const isExpected = Boolean(err.statusCode);
  const body = {
    error: {
      message: isExpected ? err.message : "Internal server error",
    },
  };
  if (isExpected && err.details) {
    body.error.details = err.details;
  }

  res.status(statusCode).json(body);
}

module.exports = { notFoundHandler, errorHandler };
