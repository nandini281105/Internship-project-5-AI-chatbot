export function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  const message = status >= 500 && !err.status ? "Something went wrong. Try again." : err.message;
  return res.status(status).json({
    error: message || "Request failed.",
    ...(err.payload || {}),
  });
}
